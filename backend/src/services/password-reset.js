const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { pool } = require('../db/pool');
const { ApiError } = require('../lib/api-error');
const { config } = require('../config');
const { sendVerificationCode } = require('./mailer');
const { recordAudit } = require('./audit');

const SALT_ROUNDS = 10;

/**
 * 生成 6 位数字验证码
 */
function generateCode() {
    // 使用 crypto.randomInt 避免 Math.random 的偏置
    return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

/**
 * 生成 32 字节的重置令牌（hex 编码 64 字符）
 */
function generateToken() {
    return crypto.randomBytes(32).toString('hex');
}

/**
 * 对邮箱/手机号做脱敏处理，用于响应回显，避免账户枚举
 * admin@pharma-sys.local -> a***n@pharma-sys.local
 * 138-0000-0001 -> 138****0001
 */
function maskTarget(target, channel) {
    if (!target) return '';
    if (channel === 'email') {
        const [name, domain = ''] = target.split('@');
        if (!name || !domain) return '***';
        if (name.length <= 2) return `${name[0]}***@${domain}`;
        return `${name[0]}***${name[name.length - 1]}@${domain}`;
    }
    // phone：保留前 3 后 4
    const digits = target.replace(/\D/g, '');
    if (digits.length < 7) return '***';
    return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
}

/**
 * 根据 account（用户名 / 邮箱 / 手机号）查找用户
 * @returns 用户记录或 null
 */
async function findUserByAccount(account) {
    const [rows] = await pool.execute(
        `SELECT id, username, name, phone, email, role, status
         FROM users
         WHERE username = ? OR email = ? OR phone = ?
         LIMIT 1`,
        [account, account, account]
    );
    return rows[0] || null;
}

/**
 * 选择验证码投递渠道：优先邮箱，回退手机号
 */
function pickChannel(user) {
    if (user && user.email) return { channel: 'email', target: user.email };
    if (user && user.phone) return { channel: 'phone', target: user.phone };
    return null;
}

/**
 * 检查发送频率限制
 * - 同账号冷却时间（默认 60s）
 * - 同账号每小时上限（默认 5 次）
 */
async function enforceSendRateLimit(account) {
    const { resendCooldownSeconds, maxRequestsPerHour } = config.passwordReset;

    // 最近一次发送是否在冷却期内
    const [recent] = await pool.execute(
        `SELECT created_at FROM password_resets
         WHERE account = ?
         ORDER BY created_at DESC
         LIMIT 1`,
        [account]
    );
    if (recent[0]) {
        const lastTs = new Date(recent[0].created_at).getTime();
        const elapsed = (Date.now() - lastTs) / 1000;
        if (elapsed < resendCooldownSeconds) {
            const wait = Math.ceil(resendCooldownSeconds - elapsed);
            throw new ApiError(429, `请求过于频繁，请 ${wait} 秒后再试`);
        }
    }

    // 1 小时内发送次数
    const [cnt] = await pool.execute(
        `SELECT COUNT(*) AS c FROM password_resets
         WHERE account = ? AND created_at >= (NOW() - INTERVAL 1 HOUR)`,
        [account]
    );
    if (cnt[0] && cnt[0].c >= maxRequestsPerHour) {
        throw new ApiError(429, '请求次数已达上限，请稍后再试');
    }
}

/**
 * 发起密码重置：生成验证码并发送
 * 安全策略：账号不存在时同样返回成功（防账户枚举），但不发送验证码
 *
 * @returns {Promise<{ account: string, channel: string, targetMasked: string, expiresIn: number, devCode?: string }>}
 */
async function requestPasswordReset(account, ip) {
    if (!account || !account.trim()) {
        throw new ApiError(400, '请输入账号 / 邮箱 / 手机号');
    }
    account = account.trim();

    await enforceSendRateLimit(account);

    const user = await findUserByAccount(account);
    // 防账户枚举：账号不存在时不报错，返回一致的成功响应
    const channelInfo = pickChannel(user) || { channel: 'email', target: '' };

    const code = generateCode();
    const codeHash = await bcrypt.hash(code, SALT_ROUNDS);
    const ttlMinutes = config.passwordReset.codeTtlMinutes;
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
    const targetMasked = user ? maskTarget(channelInfo.target, channelInfo.channel) : '';

    // 持久化（账号不存在时 user_id 为 null，但记录便于频率统计）
    await pool.execute(
        `INSERT INTO password_resets
            (account, user_id, code_hash, channel, target_masked, expires_at, attempts, consumed_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, NULL)`,
        [account, user ? user.id : null, codeHash, channelInfo.channel, targetMasked, expiresAt]
    );

    let devCode;
    if (user) {
        // 仅当用户真实存在时才发送验证码
        const result = await sendVerificationCode({
            to: channelInfo.target,
            channel: channelInfo.channel,
            code,
            ttlMinutes
        });
        // devCode 仅在开发环境（console 邮件模式）下由 mailer 返回
        // 生产环境强制丢弃，避免明文验证码经任何路径泄露给调用方
        if (result.devCode && config.env !== 'production') {
            devCode = result.devCode;
        }

        await recordAudit({
            userId: user.id,
            username: user.username,
            action: 'PASSWORD_RESET_REQUEST',
            resource: 'users',
            resourceId: user.id,
            detail: `发起密码重置，渠道：${channelInfo.channel}`,
            ip
        });
    }

    return {
        account,
        channel: channelInfo.channel,
        targetMasked,
        expiresIn: ttlMinutes * 60,
        devCode
    };
}

/**
 * 取一条未消费且未过期的最新记录
 */
async function getActiveRecord(account) {
    const [rows] = await pool.execute(
        `SELECT id, user_id, code_hash, token_hash, attempts, consumed_at, expires_at
         FROM password_resets
         WHERE account = ?
         ORDER BY created_at DESC
         LIMIT 1`,
        [account]
    );
    return rows[0] || null;
}

/**
 * 校验验证码：成功则签发一次性重置令牌并返回
 * @returns {Promise<{ resetToken: string, expiresIn: number }>}
 */
async function verifyCode(account, code, ip) {
    if (!account || !code) {
        throw new ApiError(400, '账号与验证码均不能为空');
    }
    account = account.trim();
    code = String(code).trim();

    const record = await getActiveRecord(account);
    if (!record) {
        throw new ApiError(400, '请先获取验证码');
    }
    if (record.consumed_at) {
        throw new ApiError(400, '该验证码已失效，请重新获取');
    }
    if (new Date(record.expires_at).getTime() < Date.now()) {
        throw new ApiError(400, '验证码已过期，请重新获取');
    }
    if (record.attempts >= config.passwordReset.maxAttempts) {
        throw new ApiError(400, '尝试次数过多，验证码已失效，请重新获取');
    }

    const matched = await bcrypt.compare(code, record.code_hash);
    if (!matched) {
        // 累加失败次数
        await pool.execute(
            `UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?`,
            [record.id]
        );
        const left = config.passwordReset.maxAttempts - (record.attempts + 1);
        if (left <= 0) {
            throw new ApiError(400, '验证码错误次数过多，已失效，请重新获取');
        }
        throw new ApiError(400, `验证码错误，剩余 ${left} 次尝试机会`);
    }

    // 验证通过：签发重置令牌（哈希存储），原验证码作废
    const resetToken = generateToken();
    const tokenHash = await bcrypt.hash(resetToken, SALT_ROUNDS);
    const tokenExpiresAt = new Date(Date.now() + config.passwordReset.tokenTtlMinutes * 60 * 1000);

    await pool.execute(
        `UPDATE password_resets
         SET token_hash = ?, expires_at = ?, attempts = attempts + 1
         WHERE id = ?`,
        [tokenHash, tokenExpiresAt, record.id]
    );

    if (record.user_id) {
        await recordAudit({
            userId: record.user_id,
            username: account,
            action: 'PASSWORD_RESET_VERIFY',
            resource: 'users',
            resourceId: record.user_id,
            detail: '验证码校验通过，签发重置令牌',
            ip
        });
    }

    return {
        resetToken,
        expiresIn: config.passwordReset.tokenTtlMinutes * 60
    };
}

/**
 * 根据重置令牌取最新一条记录
 */
async function getActiveRecordByToken(account) {
    return getActiveRecord(account);
}

/**
 * 使用重置令牌设置新密码
 * @returns {Promise<{ ok: true }>}
 */
async function resetPassword(account, resetToken, newPassword, ip) {
    if (!account || !resetToken || !newPassword) {
        throw new ApiError(400, '账号、重置令牌与新密码均不能为空');
    }
    account = account.trim();

    const record = await getActiveRecordByToken(account);
    if (!record || !record.token_hash) {
        throw new ApiError(400, '重置令牌无效，请重新发起密码重置');
    }
    if (record.consumed_at) {
        throw new ApiError(400, '该重置令牌已使用，请重新发起密码重置');
    }
    if (new Date(record.expires_at).getTime() < Date.now()) {
        throw new ApiError(400, '重置令牌已过期，请重新发起密码重置');
    }

    const matched = await bcrypt.compare(resetToken, record.token_hash);
    if (!matched) {
        throw new ApiError(400, '重置令牌无效，请重新发起密码重置');
    }

    if (!record.user_id) {
        throw new ApiError(400, '账号不存在，无法重置密码');
    }

    const hashedPassword = await bcrypt.hash(newPassword, SALT_ROUNDS);

    // 更新用户密码
    await pool.execute(
        `UPDATE users SET password = ? WHERE id = ?`,
        [hashedPassword, record.user_id]
    );

    // 标记令牌已消费（单次使用）
    await pool.execute(
        `UPDATE password_resets SET consumed_at = NOW() WHERE id = ?`,
        [record.id]
    );

    // 失效该用户历史所有未消费的重置记录，避免遗留可重用凭据
    await pool.execute(
        `UPDATE password_resets
         SET consumed_at = NOW()
         WHERE user_id = ? AND consumed_at IS NULL`,
        [record.user_id]
    );

    await recordAudit({
        userId: record.user_id,
        username: account,
        action: 'PASSWORD_RESET_SUCCESS',
        resource: 'users',
        resourceId: record.user_id,
        detail: '密码重置成功',
        ip
    });

    return { ok: true };
}

module.exports = {
    requestPasswordReset,
    verifyCode,
    resetPassword,
    // 暴露以下工具函数用于测试
    generateCode,
    generateToken,
    maskTarget,
    findUserByAccount
};

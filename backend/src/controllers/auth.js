const { pool } = require('../db/pool');
const { ApiError } = require('../lib/api-error');
const { getClientIp } = require('../lib/helpers');
const { recordAudit } = require('../services/audit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { config } = require('../config');
const passwordResetService = require('../services/password-reset');
const { checkPasswordStrength } = require('../lib/password-strength');

const SALT_ROUNDS = 10;

async function login(req, res) {
    const { username, password } = req.body;
    const [rows] = await pool.execute(
        'SELECT id, username, name, phone, role, status, password, DATE_FORMAT(created_at, "%Y-%m-%d") AS created FROM users WHERE username = ? LIMIT 1',
        [username]
    );
    const u = rows[0];
    if (!u || !(await bcrypt.compare(password, u.password)) || u.status !== '启用') {
        throw new ApiError(401, '账号或密码错误');
    }
    
    // 生成JWT令牌
    const token = jwt.sign(
        { id: u.id, username: u.username, role: u.role },
        config.jwtSecret,
        { expiresIn: '2h' }
    );
    
    delete u.password;
    res.json({ 
        data: { 
            user: u, 
            token: token,
            tokenType: 'Bearer'
        } 
    });
}

/**
 * 用户注册（公开接口）
 * 新用户默认普通用户角色、启用状态。注册成功后不签发 token，需用户登录。
 */
async function register(req, res) {
    const { username, password, name, email, phone } = req.body;

    // 密码强度校验
    const strength = checkPasswordStrength(password);
    if (!strength.ok) {
        throw new ApiError(400, strength.message, strength.details);
    }

    // 用户名 / 邮箱查重（先做友好提示，ER_DUP_ENTRY 兜底并发）
    const [exists] = await pool.execute(
        'SELECT username, email FROM users WHERE username = ? OR email = ? LIMIT 1',
        [username, email]
    );
    if (exists[0]) {
        if (exists[0].username === username) {
            throw new ApiError(409, '用户名已存在');
        }
        throw new ApiError(409, '邮箱已被注册');
    }

    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
    const createdAt = new Date().toISOString().slice(0, 10);

    try {
        const [r] = await pool.execute(
            `INSERT INTO users (username, name, phone, email, role, status, password, created_at)
             VALUES (?, ?, ?, ?, '普通用户', '启用', ?, ?)`,
            [username, name, phone, email, hashedPassword, createdAt]
        );
        await recordAudit({
            userId: null, username,
            action: '注册', resource: 'users', resourceId: r.insertId,
            detail: `自助注册（${name}）`, ip: getClientIp(req)
        });
        res.status(201).json({
            data: { id: r.insertId, username, name },
            message: '注册成功，请登录'
        });
    } catch (e) {
        if (e && e.code === 'ER_DUP_ENTRY') {
            throw new ApiError(409, '用户名或邮箱已存在');
        }
        throw e;
    }
}

/**
 * 第一步：发起密码重置请求
 * 接收账号（用户名 / 邮箱 / 手机号），生成并发送验证码
 * 安全策略：账号不存在时仍返回成功响应，避免账户枚举
 */
async function forgotPassword(req, res) {
    const { account } = req.body;
    const ip = getClientIp(req);

    const result = await passwordResetService.requestPasswordReset(account, ip);

    // 开发模式（console 邮件模式）下，devCode 包含明文验证码，回传前端便于联调
    // 生产环境严禁回传：兜底判断，即使服务层被改动也不会泄露
    const data = {
        account: result.account,
        channel: result.channel,
        targetMasked: result.targetMasked,
        expiresIn: result.expiresIn
    };
    if (result.devCode && config.env !== 'production') {
        data.devCode = result.devCode;
    }
    res.json({
        data,
        message: result.targetMasked
            ? `验证码已发送至 ${result.targetMasked}`
            : '若该账号存在，验证码将发送至其绑定联系方式'
    });
}

/**
 * 第二步：校验验证码
 * 验证通过后签发一次性重置令牌（resetToken）
 */
async function verifyCode(req, res) {
    const { account, code } = req.body;
    const ip = getClientIp(req);

    const result = await passwordResetService.verifyCode(account, code, ip);
    res.json({
        data: {
            resetToken: result.resetToken,
            expiresIn: result.expiresIn
        },
        message: '验证码校验通过，请设置新密码'
    });
}

/**
 * 第三步：设置新密码
 * 校验重置令牌与密码强度，更新用户密码
 */
async function resetPassword(req, res) {
    const { account, resetToken, newPassword } = req.body;
    const ip = getClientIp(req);

    // 密码强度校验（在更新前）
    const strength = checkPasswordStrength(newPassword);
    if (!strength.ok) {
        throw new ApiError(400, strength.message, strength.details);
    }

    await passwordResetService.resetPassword(account, resetToken, newPassword, ip);
    res.json({
        data: true,
        message: '密码重置成功，请使用新密码登录'
    });
}

module.exports = { login, register, forgotPassword, verifyCode, resetPassword };

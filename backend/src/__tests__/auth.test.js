/**
 * 忘记密码功能单元测试
 *
 * 覆盖范围：
 * - 密码强度校验（lib/password-strength）
 * - 密码重置服务（services/password-reset）：发起、校验、重置、频率限制、过期、尝试次数、单次使用
 * - 控制器层（controllers/auth）：forgotPassword / verifyCode / resetPassword
 */

// 先 mock 掉数据库池
const mockExecute = jest.fn();
jest.mock('../db/pool', () => ({
    pool: { execute: mockExecute }
}));

// mock 邮件服务，避免真实发送
const mockSendVerificationCode = jest.fn();
jest.mock('../services/mailer', () => ({
    sendVerificationCode: mockSendVerificationCode
}));

// mock 审计服务，避免写库
const mockRecordAudit = jest.fn();
jest.mock('../services/audit', () => ({
    recordAudit: mockRecordAudit
}));

const { checkPasswordStrength, strengthLabel } = require('../lib/password-strength');
const passwordResetService = require('../services/password-reset');
const { forgotPassword, verifyCode, resetPassword } = require('../controllers/auth');
const { ApiError } = require('../lib/api-error');

describe('password-strength', () => {
    const origPolicy = require('../config').config.passwordPolicy;

    afterEach(() => {
        // 恢复默认策略
        require('../config').config.passwordPolicy = origPolicy;
    });

    it('拒绝空密码', () => {
        const r = checkPasswordStrength('');
        expect(r.ok).toBe(false);
        expect(r.details[0]).toMatch(/不能为空/);
    });

    it('拒绝过短密码', () => {
        const r = checkPasswordStrength('ab1');
        expect(r.ok).toBe(false);
        expect(r.details.some(d => /至少 8 位/.test(d))).toBe(true);
    });

    it('拒绝缺少字母的密码', () => {
        const r = checkPasswordStrength('12345678');
        expect(r.ok).toBe(false);
        expect(r.details.some(d => /包含字母/.test(d))).toBe(true);
    });

    it('拒绝缺少数字的密码', () => {
        const r = checkPasswordStrength('abcdefgh');
        expect(r.ok).toBe(false);
        expect(r.details.some(d => /包含数字/.test(d))).toBe(true);
    });

    it('通过合法密码并给出评分', () => {
        const r = checkPasswordStrength('GoodPass123');
        expect(r.ok).toBe(true);
        expect(r.score).toBeGreaterThanOrEqual(2);
    });

    it('识别常见弱密码并给出低分与提示', () => {
        // abcd1234 在弱密码黑名单中，应通过策略但被标记为弱
        const r = checkPasswordStrength('Abcd1234');
        expect(r.ok).toBe(true);
        expect(r.score).toBe(1);
        expect(r.details[0]).toMatch(/过于常见/);
    });

    it('强度等级映射正确', () => {
        expect(strengthLabel(1).color).toBe('danger');
        expect(strengthLabel(2).color).toBe('warning');
        expect(strengthLabel(3).color).toBe('primary');
        expect(strengthLabel(4).color).toBe('success');
    });

    it('支持通过环境变量开启特殊字符要求', () => {
        require('../config').config.passwordPolicy = {
            minLength: 8,
            maxLength: 64,
            requireLetter: true,
            requireDigit: true,
            requireSymbol: true
        };
        const r = checkPasswordStrength('Abcd1234');
        expect(r.ok).toBe(false);
        expect(r.details.some(d => /特殊字符/.test(d))).toBe(true);
    });
});

describe('password-reset service', () => {
    let req, res;

    beforeEach(() => {
        jest.clearAllMocks();
        mockSendVerificationCode.mockResolvedValue({ delivered: true, devCode: undefined });
        mockRecordAudit.mockResolvedValue();
        res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
        req = { body: {}, ip: '127.0.0.1', headers: {} };
    });

    describe('maskTarget', () => {
        it('脱敏邮箱', () => {
            expect(passwordResetService.maskTarget('admin@pharma-sys.local', 'email'))
                .toBe('a***n@pharma-sys.local');
        });
        it('脱敏手机号', () => {
            expect(passwordResetService.maskTarget('138-0000-0001', 'phone')).toBe('138****0001');
        });
        it('空值返回空字符串', () => {
            expect(passwordResetService.maskTarget('', 'email')).toBe('');
        });
    });

    describe('generateCode / generateToken', () => {
        it('生成 6 位数字验证码', () => {
            for (let i = 0; i < 20; i++) {
                const c = passwordResetService.generateCode();
                expect(c).toMatch(/^\d{6}$/);
            }
        });
        it('生成 64 字符 hex 令牌', () => {
            const t = passwordResetService.generateToken();
            expect(t).toMatch(/^[0-9a-f]{64}$/);
        });
    });

    describe('requestPasswordReset', () => {
        it('账号存在时发送验证码并写库', async () => {
            // 1) 频率检查：最近无发送 / 1 小时内 0 次
            // 2) 查找用户：命中
            mockExecute
                .mockResolvedValueOnce([[], []])           // 最近一条
                .mockResolvedValueOnce([[{ c: 0 }], []])    // 1 小时计数
                .mockResolvedValueOnce([[{
                    id: 1, username: 'admin', name: '张管理',
                    phone: '138-0000-0001', email: 'admin@pharma-sys.local',
                    role: '超级管理员', status: '启用'
                }], []])
                .mockResolvedValueOnce([]);                  // INSERT

            const result = await passwordResetService.requestPasswordReset('admin', '127.0.0.1');

            expect(result.account).toBe('admin');
            expect(result.channel).toBe('email');
            expect(result.targetMasked).toBe('a***n@pharma-sys.local');
            expect(mockSendVerificationCode).toHaveBeenCalledTimes(1);
            expect(mockRecordAudit).toHaveBeenCalled();
            // INSERT 调用参数应包含哈希后的 code_hash
            const insertArgs = mockExecute.mock.calls.find(
                c => c[0] && c[0].includes && c[0].includes('INSERT INTO password_resets')
            );
            expect(insertArgs).toBeDefined();
        });

        it('账号不存在时仍返回成功但不发送验证码（防枚举）', async () => {
            mockExecute
                .mockResolvedValueOnce([[], []])
                .mockResolvedValueOnce([[{ c: 0 }], []])
                .mockResolvedValueOnce([[], []])              // 用户未命中
                .mockResolvedValueOnce([]);                    // INSERT

            const result = await passwordResetService.requestPasswordReset('nobody', '127.0.0.1');

            expect(result.account).toBe('nobody');
            expect(result.targetMasked).toBe('');
            expect(mockSendVerificationCode).not.toHaveBeenCalled();
        });

        it('冷却期内抛出 429', async () => {
            const justNow = new Date();
            mockExecute
                .mockResolvedValueOnce([[{ created_at: justNow }], []]);

            await expect(
                passwordResetService.requestPasswordReset('admin', '127.0.0.1')
            ).rejects.toMatchObject({ status: 429 });
        });

        it('超过每小时上限抛出 429', async () => {
            mockExecute
                .mockResolvedValueOnce([[], []])
                .mockResolvedValueOnce([[{ c: 5 }], []]);

            await expect(
                passwordResetService.requestPasswordReset('admin', '127.0.0.1')
            ).rejects.toMatchObject({ status: 429 });
        });

        it('空账号抛出 400', async () => {
            await expect(
                passwordResetService.requestPasswordReset('  ', '127.0.0.1')
            ).rejects.toMatchObject({ status: 400 });
        });

        it('生产环境不返回 devCode（即使 mailer 返回了）', async () => {
            const { config } = require('../config');
            const origEnv = config.env;
            config.env = 'production';
            // mailer 返回 devCode（模拟 console 模式被误用于生产）
            mockSendVerificationCode.mockResolvedValueOnce({ delivered: true, devCode: '999999' });

            mockExecute
                .mockResolvedValueOnce([[], []])           // 最近一条
                .mockResolvedValueOnce([[{ c: 0 }], []])    // 1 小时计数
                .mockResolvedValueOnce([[{
                    id: 1, username: 'admin', name: '张管理',
                    phone: '138-0000-0001', email: 'admin@pharma-sys.local',
                    role: '超级管理员', status: '启用'
                }], []])
                .mockResolvedValueOnce([]);                  // INSERT

            try {
                const result = await passwordResetService.requestPasswordReset('admin', '127.0.0.1');
                expect(result.devCode).toBeUndefined();
                expect(result.targetMasked).toBe('a***n@pharma-sys.local');
            } finally {
                config.env = origEnv;
            }
        });
    });

    describe('verifyCode', () => {
        it('验证码正确时签发重置令牌', async () => {
            const bcrypt = require('bcryptjs');
            const codeHash = await bcrypt.hash('123456', 10);
            const future = new Date(Date.now() + 10 * 60 * 1000);
            mockExecute
                .mockResolvedValueOnce([[{
                    id: 7, user_id: 1, code_hash: codeHash, token_hash: null,
                    attempts: 0, consumed_at: null, expires_at: future
                }], []])           // 取最新记录
                .mockResolvedValueOnce([]); // UPDATE token_hash

            const result = await passwordResetService.verifyCode('admin', '123456', '127.0.0.1');

            expect(result.resetToken).toMatch(/^[0-9a-f]{64}$/);
            expect(result.expiresIn).toBeGreaterThan(0);
            expect(mockRecordAudit).toHaveBeenCalled();
        });

        it('验证码错误累加尝试次数并抛 400', async () => {
            const bcrypt = require('bcryptjs');
            const codeHash = await bcrypt.hash('999999', 10);
            const future = new Date(Date.now() + 10 * 60 * 1000);
            mockExecute
                .mockResolvedValueOnce([[{
                    id: 7, user_id: 1, code_hash: codeHash, token_hash: null,
                    attempts: 0, consumed_at: null, expires_at: future
                }], []])
                .mockResolvedValueOnce([]); // UPDATE attempts

            await expect(
                passwordResetService.verifyCode('admin', '000000', '127.0.0.1')
            ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/剩余/) });
        });

        it('验证码过期抛 400', async () => {
            const bcrypt = require('bcryptjs');
            const codeHash = await bcrypt.hash('123456', 10);
            const past = new Date(Date.now() - 1000);
            mockExecute.mockResolvedValueOnce([[{
                id: 7, user_id: 1, code_hash: codeHash, token_hash: null,
                attempts: 0, consumed_at: null, expires_at: past
            }], []]);

            await expect(
                passwordResetService.verifyCode('admin', '123456', '127.0.0.1')
            ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/过期/) });
        });

        it('已消费的验证码抛 400', async () => {
            const bcrypt = require('bcryptjs');
            const codeHash = await bcrypt.hash('123456', 10);
            const future = new Date(Date.now() + 10 * 60 * 1000);
            mockExecute.mockResolvedValueOnce([[{
                id: 7, user_id: 1, code_hash: codeHash, token_hash: null,
                attempts: 0, consumed_at: new Date(), expires_at: future
            }], []]);

            await expect(
                passwordResetService.verifyCode('admin', '123456', '127.0.0.1')
            ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/已失效/) });
        });

        it('尝试次数超限抛 400', async () => {
            const bcrypt = require('bcryptjs');
            const codeHash = await bcrypt.hash('123456', 10);
            const future = new Date(Date.now() + 10 * 60 * 1000);
            mockExecute.mockResolvedValueOnce([[{
                id: 7, user_id: 1, code_hash: codeHash, token_hash: null,
                attempts: 99, consumed_at: null, expires_at: future
            }], []]);

            await expect(
                passwordResetService.verifyCode('admin', '123456', '127.0.0.1')
            ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/尝试次数/) });
        });

        it('未先获取验证码抛 400', async () => {
            mockExecute.mockResolvedValueOnce([[], []]);
            await expect(
                passwordResetService.verifyCode('admin', '123456', '127.0.0.1')
            ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/请先获取/) });
        });
    });

    describe('resetPassword', () => {
        it('令牌正确时更新密码并标记消费', async () => {
            const bcrypt = require('bcryptjs');
            const tokenHash = await bcrypt.hash('abc-token', 10);
            const future = new Date(Date.now() + 15 * 60 * 1000);
            mockExecute
                .mockResolvedValueOnce([[{
                    id: 7, user_id: 1, code_hash: 'x', token_hash: tokenHash,
                    attempts: 1, consumed_at: null, expires_at: future
                }], []])                                       // 取记录
                .mockResolvedValueOnce([])                      // UPDATE users
                .mockResolvedValueOnce([])                      // UPDATE consumed_at
                .mockResolvedValueOnce([]);                     // 失效历史记录

            const result = await passwordResetService.resetPassword('admin', 'abc-token', 'Abcd1234', '127.0.0.1');
            expect(result.ok).toBe(true);
            expect(mockRecordAudit).toHaveBeenCalled();
        });

        it('令牌错误抛 400', async () => {
            const bcrypt = require('bcryptjs');
            const tokenHash = await bcrypt.hash('real-token', 10);
            const future = new Date(Date.now() + 15 * 60 * 1000);
            mockExecute.mockResolvedValueOnce([[{
                id: 7, user_id: 1, code_hash: 'x', token_hash: tokenHash,
                attempts: 1, consumed_at: null, expires_at: future
            }], []]);

            await expect(
                passwordResetService.resetPassword('admin', 'wrong-token', 'Abcd1234', '127.0.0.1')
            ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/无效/) });
        });

        it('令牌已使用抛 400', async () => {
            const bcrypt = require('bcryptjs');
            const tokenHash = await bcrypt.hash('abc-token', 10);
            const future = new Date(Date.now() + 15 * 60 * 1000);
            mockExecute.mockResolvedValueOnce([[{
                id: 7, user_id: 1, code_hash: 'x', token_hash: tokenHash,
                attempts: 1, consumed_at: new Date(), expires_at: future
            }], []]);

            await expect(
                passwordResetService.resetPassword('admin', 'abc-token', 'Abcd1234', '127.0.0.1')
            ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/已使用/) });
        });

        it('令牌过期抛 400', async () => {
            const bcrypt = require('bcryptjs');
            const tokenHash = await bcrypt.hash('abc-token', 10);
            const past = new Date(Date.now() - 1000);
            mockExecute.mockResolvedValueOnce([[{
                id: 7, user_id: 1, code_hash: 'x', token_hash: tokenHash,
                attempts: 1, consumed_at: null, expires_at: past
            }], []]);

            await expect(
                passwordResetService.resetPassword('admin', 'abc-token', 'Abcd1234', '127.0.0.1')
            ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/过期/) });
        });

        it('user_id 为空（账号不存在）抛 400', async () => {
            const bcrypt = require('bcryptjs');
            const tokenHash = await bcrypt.hash('abc-token', 10);
            const future = new Date(Date.now() + 15 * 60 * 1000);
            mockExecute.mockResolvedValueOnce([[{
                id: 7, user_id: null, code_hash: 'x', token_hash: tokenHash,
                attempts: 1, consumed_at: null, expires_at: future
            }], []]);

            await expect(
                passwordResetService.resetPassword('nobody', 'abc-token', 'Abcd1234', '127.0.0.1')
            ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/账号不存在/) });
        });
    });
});

describe('auth controller: forgot password flow', () => {
    let req, res;

    beforeEach(() => {
        jest.clearAllMocks();
        mockSendVerificationCode.mockResolvedValue({ delivered: true, devCode: undefined });
        mockRecordAudit.mockResolvedValue();
        res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
        req = { body: {}, ip: '127.0.0.1', headers: {} };
    });

    it('forgotPassword 返回脱敏目标', async () => {
        jest.spyOn(passwordResetService, 'requestPasswordReset').mockResolvedValue({
            account: 'admin',
            channel: 'email',
            targetMasked: 'a***n@pharma-sys.local',
            expiresIn: 600
        });

        req.body = { account: 'admin' };
        await forgotPassword(req, res);

        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ targetMasked: 'a***n@pharma-sys.local' })
            })
        );
        passwordResetService.requestPasswordReset.mockRestore();
    });

    it('forgotPassword 在 dev 模式回传 devCode', async () => {
        jest.spyOn(passwordResetService, 'requestPasswordReset').mockResolvedValue({
            account: 'admin',
            channel: 'email',
            targetMasked: 'a***n@pharma-sys.local',
            expiresIn: 600,
            devCode: '123456'
        });

        req.body = { account: 'admin' };
        await forgotPassword(req, res);

        const payload = res.json.mock.calls[0][0];
        expect(payload.data.devCode).toBe('123456');
        passwordResetService.requestPasswordReset.mockRestore();
    });

    it('forgotPassword 在生产环境不回传 devCode（兜底保护）', async () => {
        const { config } = require('../config');
        const origEnv = config.env;
        config.env = 'production';
        // 即使服务层错误地返回了 devCode，控制器也不应回传
        jest.spyOn(passwordResetService, 'requestPasswordReset').mockResolvedValue({
            account: 'admin',
            channel: 'email',
            targetMasked: 'a***n@pharma-sys.local',
            expiresIn: 600,
            devCode: '123456'
        });

        try {
            req.body = { account: 'admin' };
            await forgotPassword(req, res);

            const payload = res.json.mock.calls[0][0];
            expect(payload.data.devCode).toBeUndefined();
            expect(payload.data.targetMasked).toBe('a***n@pharma-sys.local');
        } finally {
            config.env = origEnv;
            passwordResetService.requestPasswordReset.mockRestore();
        }
    });

    it('verifyCode 返回 resetToken', async () => {
        jest.spyOn(passwordResetService, 'verifyCode').mockResolvedValue({
            resetToken: 'abc'.repeat(22),
            expiresIn: 900
        });

        req.body = { account: 'admin', code: '123456' };
        await verifyCode(req, res);

        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ resetToken: expect.any(String) })
            })
        );
        passwordResetService.verifyCode.mockRestore();
    });

    it('resetPassword 弱密码抛 400', async () => {
        req.body = { account: 'admin', resetToken: 't'.repeat(64), newPassword: '123' };
        await expect(resetPassword(req, res)).rejects.toMatchObject({ status: 400 });
    });

    it('resetPassword 成功返回 true', async () => {
        jest.spyOn(passwordResetService, 'resetPassword').mockResolvedValue({ ok: true });
        req.body = { account: 'admin', resetToken: 't'.repeat(64), newPassword: 'Abcd1234' };
        await resetPassword(req, res);

        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ data: true })
        );
        passwordResetService.resetPassword.mockRestore();
    });
});

/**
 * 用户注册功能单元测试
 *
 * 覆盖范围：
 * - registerBody schema 校验（Joi）
 * - register 控制器：成功注册、重复用户名/邮箱、弱密码、ER_DUP_ENTRY 并发兜底、审计日志
 */

// mock 数据库池
const mockExecute = jest.fn();
jest.mock('../db/pool', () => ({
    pool: { execute: mockExecute }
}));

// mock 审计服务
const mockRecordAudit = jest.fn();
jest.mock('../services/audit', () => ({
    recordAudit: mockRecordAudit
}));

// mock 邮件服务（register 不应调用，但避免真实加载）
jest.mock('../services/mailer', () => ({
    sendVerificationCode: jest.fn()
}));

const { registerBody } = require('../schemas/auth');
const { register } = require('../controllers/auth');
const { ApiError } = require('../lib/api-error');

describe('registerBody schema', () => {
    it('通过合法请求体', () => {
        const { error } = registerBody.validate({
            username: 'alice', password: 'GoodPass123',
            name: 'Alice', email: 'alice@example.com', phone: '13800000001'
        });
        expect(error).toBeUndefined();
    });

    it('用户名过短', () => {
        const { error } = registerBody.validate({
            username: 'ab', password: 'GoodPass123',
            name: 'Alice', email: 'alice@example.com', phone: '13800000001'
        });
        expect(error).toBeDefined();
        expect(error.details[0].message).toMatch(/至少 3 个字符/);
    });

    it('密码过短', () => {
        const { error } = registerBody.validate({
            username: 'alice', password: 'Ab1',
            name: 'Alice', email: 'alice@example.com', phone: '13800000001'
        });
        expect(error).toBeDefined();
        expect(error.details[0].message).toMatch(/至少 8 位/);
    });

    it('邮箱格式不正确', () => {
        const { error } = registerBody.validate({
            username: 'alice', password: 'GoodPass123',
            name: 'Alice', email: 'not-an-email', phone: '13800000001'
        });
        expect(error).toBeDefined();
        expect(error.details[0].message).toMatch(/邮箱格式/);
    });

    it('缺少必填字段', () => {
        const { error } = registerBody.validate({
            username: 'alice', password: 'GoodPass123'
        });
        expect(error).toBeDefined();
    });
});

describe('register controller', () => {
    let req, res;

    beforeEach(() => {
        jest.clearAllMocks();
        mockRecordAudit.mockResolvedValue();
        req = {
            body: {
                username: 'newuser',
                password: 'GoodPass123',
                name: 'New User',
                email: 'new@example.com',
                phone: '13800000099'
            },
            ip: '127.0.0.1',
            headers: { 'x-forwarded-for': '127.0.0.1' }
        };
        res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    });

    it('成功注册：201 + data 含 id/username/name + 审计调用', async () => {
        // 查重返回空
        mockExecute.mockResolvedValueOnce([[], []]);
        // INSERT 返回 insertId
        mockExecute.mockResolvedValueOnce([{ insertId: 42 }]);

        await register(req, res);

        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ id: 42, username: 'newuser', name: 'New User' }),
                message: expect.stringContaining('注册成功')
            })
        );
        // 审计被调用，action='注册'
        expect(mockRecordAudit).toHaveBeenCalledWith(
            expect.objectContaining({ action: '注册', resource: 'users' })
        );
        // INSERT 语句中 role 硬编码为 '普通用户'
        const insertCall = mockExecute.mock.calls.find(
            c => c[0] && typeof c[0] === 'string' && c[0].includes('INSERT INTO users')
        );
        expect(insertCall).toBeDefined();
        // SQL 语句应包含 '普通用户'
        expect(insertCall[0]).toMatch(/普通用户/);
        // 参数中应包含邮箱与姓名（不含 role，因 role 在 SQL 中硬编码）
        expect(insertCall[1]).toContain('new@example.com');
        expect(insertCall[1]).toContain('New User');
    });

    it('重复用户名：409', async () => {
        mockExecute.mockResolvedValueOnce([[{ username: 'newuser', email: 'other@example.com' }], []]);

        await expect(register(req, res)).rejects.toMatchObject({ status: 409, message: '用户名已存在' });
        expect(mockRecordAudit).not.toHaveBeenCalled();
    });

    it('重复邮箱：409', async () => {
        mockExecute.mockResolvedValueOnce([[{ username: 'other', email: 'new@example.com' }], []]);

        await expect(register(req, res)).rejects.toMatchObject({ status: 409, message: '邮箱已被注册' });
    });

    it('弱密码：400', async () => {
        req.body.password = '12345678'; // 无字母

        await expect(register(req, res)).rejects.toMatchObject({ status: 400 });
        // 弱密码应在查重前拦截，不触达数据库
        expect(mockExecute).not.toHaveBeenCalled();
    });

    it('ER_DUP_ENTRY 并发兜底：409', async () => {
        // 查重返回空（并发场景下另一线程先插入）
        mockExecute.mockResolvedValueOnce([[], []]);
        // INSERT 抛 ER_DUP_ENTRY
        const dupErr = new Error('Duplicate entry');
        dupErr.code = 'ER_DUP_ENTRY';
        mockExecute.mockRejectedValueOnce(dupErr);

        await expect(register(req, res)).rejects.toMatchObject({ status: 409 });
    });

    it('成功注册后不签发 token（仅返回基本信息）', async () => {
        mockExecute.mockResolvedValueOnce([[], []]);
        mockExecute.mockResolvedValueOnce([{ insertId: 99 }]);

        await register(req, res);

        const callArgs = res.json.mock.calls[0][0];
        expect(callArgs.data.token).toBeUndefined();
        expect(callArgs.data.tokenType).toBeUndefined();
    });
});

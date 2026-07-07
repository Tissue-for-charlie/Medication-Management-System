/**
 * RBAC 中间件单元测试
 *
 * 覆盖范围：
 * - authenticate 中间件的 token 校验（无 token / 过期 / 无效）
 * - 字符串角色配置的层级鉴权（向后兼容）
 * - 对象 {read, write} 配置的读写分离鉴权
 * - undefined 配置（仅需认证）
 */

// mock jwt 与 config，避免真实签名/校验
jest.mock('jsonwebtoken');
jest.mock('../config', () => ({
    config: { jwtSecret: 'test-secret' }
}));

const jwt = require('jsonwebtoken');
const authenticate = require('../middleware/auth');

function buildReq(method, role) {
    return {
        method,
        headers: role
            ? { authorization: 'Bearer fake-token' }
            : {},
        ip: '127.0.0.1'
    };
}

function buildRes() {
    return { status: jest.fn().mockReturnThis(), json: jest.fn() };
}

describe('authenticate middleware', () => {
    let next, res;

    beforeEach(() => {
        jest.clearAllMocks();
        next = jest.fn();
        res = buildRes();
    });

    describe('token 校验', () => {
        it('无 Authorization 头 → 401 未提供认证令牌', async () => {
            const req = buildReq('GET', null);
            const mw = authenticate();
            await mw(req, res, next);
            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith({ error: '未提供认证令牌' });
            expect(next).not.toHaveBeenCalled();
        });

        it('非 Bearer 前缀 → 401', async () => {
            const req = { method: 'GET', headers: { authorization: 'Basic abc' } };
            const mw = authenticate();
            await mw(req, res, next);
            expect(res.status).toHaveBeenCalledWith(401);
            expect(next).not.toHaveBeenCalled();
        });

        it('过期 token → 401 令牌已过期', async () => {
            const err = new Error('jwt expired');
            err.name = 'TokenExpiredError';
            jwt.verify.mockImplementationOnce(() => { throw err; });
            const req = buildReq('GET', 'has-role');
            const mw = authenticate();
            await mw(req, res, next);
            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith({ error: '令牌已过期' });
        });

        it('无效 token → 401 无效的令牌', async () => {
            jwt.verify.mockImplementationOnce(() => { throw new Error('invalid signature'); });
            const req = buildReq('GET', 'has-role');
            const mw = authenticate();
            await mw(req, res, next);
            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith({ error: '无效的令牌' });
        });
    });

    describe('字符串角色配置（层级 + 向后兼容）', () => {
        it('超级管理员 token + 要求超级管理员 → next()', async () => {
            jwt.verify.mockReturnValueOnce({ id: 1, username: 'admin', role: '超级管理员' });
            const req = buildReq('GET', 'has-role');
            const mw = authenticate('超级管理员');
            await mw(req, res, next);
            expect(next).toHaveBeenCalled();
            expect(req.user.role).toBe('超级管理员');
        });

        it('普通用户 token + 要求超级管理员 → 403 权限不足', async () => {
            jwt.verify.mockReturnValueOnce({ id: 2, username: 'u', role: '普通用户' });
            const req = buildReq('GET', 'has-role');
            const mw = authenticate('超级管理员');
            await mw(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({ error: '权限不足' });
            expect(next).not.toHaveBeenCalled();
        });

        it('管理员 token + 要求管理员 → next()（层级：管理员满足）', async () => {
            jwt.verify.mockReturnValueOnce({ id: 3, username: 'mgr', role: '管理员' });
            const req = buildReq('POST', 'has-role');
            const mw = authenticate('管理员');
            await mw(req, res, next);
            expect(next).toHaveBeenCalled();
        });

        it('超级管理员 token + 要求管理员 → next()（层级：超管包含管理员）', async () => {
            jwt.verify.mockReturnValueOnce({ id: 1, username: 'admin', role: '超级管理员' });
            const req = buildReq('DELETE', 'has-role');
            const mw = authenticate('管理员');
            await mw(req, res, next);
            expect(next).toHaveBeenCalled();
        });

        it('普通用户 token + 要求管理员 → 403', async () => {
            jwt.verify.mockReturnValueOnce({ id: 2, username: 'u', role: '普通用户' });
            const req = buildReq('GET', 'has-role');
            const mw = authenticate('管理员');
            await mw(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
        });
    });

    describe('对象 {read, write} 配置（读写分离）', () => {
        const rwConfig = { read: undefined, write: '管理员' };

        it('普通用户 GET → next()（读无需角色）', async () => {
            jwt.verify.mockReturnValueOnce({ id: 2, username: 'u', role: '普通用户' });
            const req = buildReq('GET', 'has-role');
            const mw = authenticate(rwConfig);
            await mw(req, res, next);
            expect(next).toHaveBeenCalled();
        });

        it('普通用户 POST → 403（写需管理员）', async () => {
            jwt.verify.mockReturnValueOnce({ id: 2, username: 'u', role: '普通用户' });
            const req = buildReq('POST', 'has-role');
            const mw = authenticate(rwConfig);
            await mw(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
            expect(next).not.toHaveBeenCalled();
        });

        it('管理员 POST → next()', async () => {
            jwt.verify.mockReturnValueOnce({ id: 3, username: 'mgr', role: '管理员' });
            const req = buildReq('POST', 'has-role');
            const mw = authenticate(rwConfig);
            await mw(req, res, next);
            expect(next).toHaveBeenCalled();
        });

        it('超级管理员 PUT → next()', async () => {
            jwt.verify.mockReturnValueOnce({ id: 1, username: 'admin', role: '超级管理员' });
            const req = buildReq('PUT', 'has-role');
            const mw = authenticate(rwConfig);
            await mw(req, res, next);
            expect(next).toHaveBeenCalled();
        });

        it('普通用户 DELETE → 403', async () => {
            jwt.verify.mockReturnValueOnce({ id: 2, username: 'u', role: '普通用户' });
            const req = buildReq('DELETE', 'has-role');
            const mw = authenticate(rwConfig);
            await mw(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
        });
    });

    describe('undefined 配置（仅需认证）', () => {
        it('任意已认证用户 → next()', async () => {
            jwt.verify.mockReturnValueOnce({ id: 2, username: 'u', role: '普通用户' });
            const req = buildReq('POST', 'has-role');
            const mw = authenticate();
            await mw(req, res, next);
            expect(next).toHaveBeenCalled();
        });

        it('req.user 被正确挂载', async () => {
            const decoded = { id: 5, username: 'someone', role: '管理员' };
            jwt.verify.mockReturnValueOnce(decoded);
            const req = buildReq('GET', 'has-role');
            const mw = authenticate();
            await mw(req, res, next);
            expect(req.user).toEqual(decoded);
        });
    });
});

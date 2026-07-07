/**
 * 用户角色管理单元测试
 *
 * 覆盖范围：
 * - changeUserRole：自我保护、目标不存在、幂等、降级最后超管保护、正常变更 + 审计
 * - updateUser：role 字段被白名单过滤、禁用最后超管保护
 * - deleteUser：自我保护、删最后超管保护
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

const { changeUserRole, updateUser, deleteUser } = require('../controllers/users');
const { ApiError } = require('../lib/api-error');

function buildReq(body, user, method) {
    return { body, user, params: {}, method: method || 'PUT', ip: '127.0.0.1', headers: {} };
}

function buildRes() {
    return { status: jest.fn().mockReturnThis(), json: jest.fn() };
}

describe('changeUserRole', () => {
    let res;
    beforeEach(() => {
        jest.clearAllMocks();
        mockRecordAudit.mockResolvedValue();
        res = buildRes();
    });

    it('改自己角色 → 403 不能变更自己的角色', async () => {
        const req = buildReq({ role: '管理员' }, { id: 1, username: 'admin' });
        req.params.id = '1';
        await expect(changeUserRole(req, res)).rejects.toMatchObject({
            status: 403, message: '不能变更自己的角色'
        });
        // 不应查库
        expect(mockExecute).not.toHaveBeenCalled();
    });

    it('目标用户不存在 → 404', async () => {
        mockExecute.mockResolvedValueOnce([[], []]); // SELECT 返回空
        const req = buildReq({ role: '管理员' }, { id: 1, username: 'admin' });
        req.params.id = '999';
        await expect(changeUserRole(req, res)).rejects.toMatchObject({ status: 404 });
    });

    it('幂等：角色未变更 → 200 不 UPDATE', async () => {
        mockExecute.mockResolvedValueOnce([[{ id: 2, username: 'u', role: '管理员' }], []]);
        const req = buildReq({ role: '管理员' }, { id: 1, username: 'admin' });
        req.params.id = '2';
        await changeUserRole(req, res);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ message: '角色未变更' })
        );
        // 只有一次 SELECT，没有 UPDATE
        expect(mockExecute).toHaveBeenCalledTimes(1);
        expect(mockRecordAudit).not.toHaveBeenCalled();
    });

    it('降级最后一个启用的超级管理员 → 403', async () => {
        // SELECT 目标用户
        mockExecute.mockResolvedValueOnce([[{ id: 2, username: 'admin2', role: '超级管理员' }], []]);
        // SELECT COUNT 启用超管数
        mockExecute.mockResolvedValueOnce([[{ c: 1 }], []]);
        const req = buildReq({ role: '管理员' }, { id: 1, username: 'admin' });
        req.params.id = '2';
        await expect(changeUserRole(req, res)).rejects.toMatchObject({
            status: 403, message: expect.stringContaining('保留一个启用的超级管理员')
        });
    });

    it('降级非最后一个超管 → 200 + 审计含前后角色', async () => {
        mockExecute.mockResolvedValueOnce([[{ id: 2, username: 'admin2', role: '超级管理员' }], []]);
        mockExecute.mockResolvedValueOnce([[{ c: 2 }], []]); // COUNT=2，非最后
        mockExecute.mockResolvedValueOnce([{ affectedRows: 1 }], []); // UPDATE

        const req = buildReq({ role: '管理员' }, { id: 1, username: 'admin' });
        req.params.id = '2';
        await changeUserRole(req, res);

        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                data: { id: 2, username: 'admin2', role: '管理员' },
                message: expect.stringContaining('超级管理员')
            })
        );
        expect(mockRecordAudit).toHaveBeenCalledWith(
            expect.objectContaining({
                action: '角色变更',
                detail: expect.stringContaining('超级管理员 → 管理员')
            })
        );
    });

    it('升级普通用户为管理员 → 200 + 审计', async () => {
        mockExecute.mockResolvedValueOnce([[{ id: 5, username: 'u5', role: '普通用户' }], []]);
        // 普通用户升级不触发最后超管检查，无需第二次 mock
        mockExecute.mockResolvedValueOnce([{ affectedRows: 1 }], []);

        const req = buildReq({ role: '管理员' }, { id: 1, username: 'admin' });
        req.params.id = '5';
        await changeUserRole(req, res);

        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                data: { id: 5, username: 'u5', role: '管理员' }
            })
        );
        expect(mockRecordAudit).toHaveBeenCalledWith(
            expect.objectContaining({
                detail: expect.stringContaining('普通用户 → 管理员')
            })
        );
    });
});

describe('updateUser - role 字段过滤', () => {
    let res;
    beforeEach(() => {
        jest.clearAllMocks();
        mockRecordAudit.mockResolvedValue();
        res = buildRes();
    });

    it('body 含 role → role 被白名单过滤，不进入 UPDATE 语句', async () => {
        // updateUser 不触发禁用检查（status 不是'禁用'），无额外 SELECT
        mockExecute.mockResolvedValueOnce([{ affectedRows: 1 }], []); // UPDATE
        mockExecute.mockResolvedValueOnce([[{ id: 3, username: 'u', name: 'U', role: '普通用户', status: '启用' }], []]); // SELECT 返回

        const req = buildReq(
            { username: 'u', name: 'U2', role: '超级管理员', status: '启用' },
            { id: 1, username: 'admin' }
        );
        req.params.id = '3';
        await updateUser(req, res);

        const updateCall = mockExecute.mock.calls.find(
            c => c[0] && typeof c[0] === 'string' && c[0].startsWith('UPDATE users')
        );
        expect(updateCall).toBeDefined();
        // UPDATE 语句不应包含 role = ?
        expect(updateCall[0]).not.toMatch(/role\s*=/);
        // 参数也不应包含 '超级管理员'（role 值）
        expect(updateCall[1]).not.toContain('超级管理员');
    });

    it('禁用最后一个启用的超管 → 403', async () => {
        // status='禁用' 触发保护：先 SELECT 目标 role
        mockExecute.mockResolvedValueOnce([[{ role: '超级管理员' }], []]);
        // SELECT COUNT 启用超管数
        mockExecute.mockResolvedValueOnce([[{ c: 1 }], []]);

        const req = buildReq({ status: '禁用' }, { id: 1, username: 'admin' });
        req.params.id = '2';
        await expect(updateUser(req, res)).rejects.toMatchObject({
            status: 403, message: expect.stringContaining('保留一个启用的超级管理员')
        });
    });
});

describe('deleteUser - 保护机制', () => {
    let res;
    beforeEach(() => {
        jest.clearAllMocks();
        mockRecordAudit.mockResolvedValue();
        res = buildRes();
    });

    it('删自己 → 403 不能删除自己', async () => {
        const req = buildReq({}, { id: 1, username: 'admin' });
        req.params.id = '1';
        await expect(deleteUser(req, res)).rejects.toMatchObject({
            status: 403, message: '不能删除自己'
        });
        expect(mockExecute).not.toHaveBeenCalled();
    });

    it('删最后一个启用的超管 → 403', async () => {
        // SELECT 目标
        mockExecute.mockResolvedValueOnce([[{ role: '超级管理员', username: 'admin2' }], []]);
        // SELECT COUNT
        mockExecute.mockResolvedValueOnce([[{ c: 1 }], []]);
        const req = buildReq({}, { id: 1, username: 'admin' });
        req.params.id = '2';
        await expect(deleteUser(req, res)).rejects.toMatchObject({
            status: 403, message: expect.stringContaining('保留一个启用的超级管理员')
        });
    });

    it('删普通用户 → 200 + 审计', async () => {
        mockExecute.mockResolvedValueOnce([[{ role: '普通用户', username: 'u' }], []]);
        mockExecute.mockResolvedValueOnce([{ affectedRows: 1 }], []);
        const req = buildReq({}, { id: 1, username: 'admin' });
        req.params.id = '5';
        await deleteUser(req, res);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: true }));
        expect(mockRecordAudit).toHaveBeenCalledWith(
            expect.objectContaining({ action: '删除用户' })
        );
    });
});

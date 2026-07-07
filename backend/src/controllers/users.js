const { pool } = require('../db/pool');
const { ApiError } = require('../lib/api-error');
const { toPaging, parsePaging } = require('../lib/pagination');
const { getClientIp } = require('../lib/helpers');
const { checkPasswordStrength } = require('../lib/password-strength');
const { recordAudit } = require('../services/audit');
const bcrypt = require('bcryptjs');
const SALT_ROUNDS = 10;

async function listUsers(req, res) {
    const { search, role, status } = req.query;
    const where = [];
    const args = [];
    if (search) {
        where.push('(username LIKE ? OR name LIKE ? OR phone LIKE ?)');
        args.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (role) {
        where.push('role = ?');
        args.push(role);
    }
    if (status) {
        where.push('status = ?');
        args.push(status);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const [[c]] = await pool.execute(`SELECT COUNT(*) AS c FROM users ${whereSql}`, args);
    const { page, pageSize, limit, offset } = parsePaging(req.query);
    const [rows] = await pool.query(
        `SELECT id, username, name, phone, email, role, status, DATE_FORMAT(created_at, "%Y-%m-%d") AS created FROM users ${whereSql} ORDER BY id ASC LIMIT ? OFFSET ?`,
        [...args, limit, offset]
    );
    res.json({ data: rows, pagination: toPaging({ page, pageSize }, c.c) });
}

async function getUser(req, res) {
    const [rows] = await pool.execute(
        'SELECT id, username, name, phone, email, role, status, DATE_FORMAT(created_at, "%Y-%m-%d") AS created FROM users WHERE id = ?',
        [req.params.id]
    );
    if (!rows[0]) throw new ApiError(404, '用户不存在');
    res.json({ data: rows[0] });
}

async function createUser(req, res) {
    const { username, name, phone, email, role, status, password, created } = req.body;

    // 密码强度校验（超管创建用户也需合规密码）
    const strength = checkPasswordStrength(password);
    if (!strength.ok) throw new ApiError(400, strength.message, strength.details);

    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
    const createdAt = created || new Date().toISOString().slice(0, 10);
    try {
        const [r] = await pool.execute(
            'INSERT INTO users (username, name, phone, email, role, status, password, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [username, name, phone, email || null, role, status, hashedPassword, createdAt]
        );
        const id = r.insertId;
        const [rows] = await pool.execute(
            'SELECT id, username, name, phone, email, role, status, DATE_FORMAT(created_at, "%Y-%m-%d") AS created FROM users WHERE id = ?',
            [id]
        );
        await recordAudit({
            userId: req.user.id, username: req.user.username,
            action: '创建用户', resource: 'users', resourceId: id,
            detail: `创建用户 ${username}（角色：${role}）`, ip: getClientIp(req)
        });
        res.status(201).json({ data: rows[0] });
    } catch (e) {
        if (e && e.code === 'ER_DUP_ENTRY') throw new ApiError(409, '用户名或邮箱已存在');
        throw e;
    }
}

async function updateUser(req, res) {
    const id = req.params.id;
    const fields = [];
    const args = [];
    for (const [k, v] of Object.entries(req.body)) {
        if (k === 'created') continue;
        if (k === 'password') {
            const strength = checkPasswordStrength(v);
            if (!strength.ok) throw new ApiError(400, strength.message, strength.details);
            const hashedPassword = await bcrypt.hash(v, SALT_ROUNDS);
            fields.push('password = ?');
            args.push(hashedPassword);
            continue;
        }
        // role 已从白名单移除，强制走专用接口
        if (['username', 'name', 'phone', 'email', 'status'].includes(k)) {
            fields.push(`${k} = ?`);
            args.push(v);
        }
    }
    if (!fields.length) throw new ApiError(400, '无可更新字段');

    // 禁止禁用最后一个启用的超级管理员（防系统锁死）
    if (req.body.status === '禁用') {
        const [[target]] = await pool.execute('SELECT role FROM users WHERE id = ?', [id]);
        if (target && target.role === '超级管理员') {
            const [[cnt]] = await pool.execute(
                "SELECT COUNT(*) AS c FROM users WHERE role = '超级管理员' AND status = '启用'"
            );
            if (cnt.c <= 1) throw new ApiError(403, '系统至少需要保留一个启用的超级管理员');
        }
    }

    try {
        const [r] = await pool.execute(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, [...args, id]);
        if (r.affectedRows === 0) throw new ApiError(404, '用户不存在');
        const [rows] = await pool.execute(
            'SELECT id, username, name, phone, email, role, status, DATE_FORMAT(created_at, "%Y-%m-%d") AS created FROM users WHERE id = ?',
            [id]
        );
        await recordAudit({
            userId: req.user.id, username: req.user.username,
            action: '更新用户', resource: 'users', resourceId: Number(id),
            detail: `更新字段：${fields.map(f => f.split(' =')[0]).join('、')}`, ip: getClientIp(req)
        });
        res.json({ data: rows[0] });
    } catch (e) {
        if (e && e.code === 'ER_DUP_ENTRY') throw new ApiError(409, '用户名或邮箱已存在');
        throw e;
    }
}

async function deleteUser(req, res) {
    const id = Number(req.params.id);

    // 自我保护
    if (req.user.id === id) {
        throw new ApiError(403, '不能删除自己');
    }

    // 禁止删除最后一个启用的超级管理员
    const [[target]] = await pool.execute('SELECT role, username FROM users WHERE id = ?', [id]);
    if (!target) throw new ApiError(404, '用户不存在');
    if (target.role === '超级管理员') {
        const [[cnt]] = await pool.execute(
            "SELECT COUNT(*) AS c FROM users WHERE role = '超级管理员' AND status = '启用'"
        );
        if (cnt.c <= 1) throw new ApiError(403, '系统至少需要保留一个启用的超级管理员');
    }

    const [r] = await pool.execute('DELETE FROM users WHERE id = ?', [id]);
    if (r.affectedRows === 0) throw new ApiError(404, '用户不存在');

    await recordAudit({
        userId: req.user.id, username: req.user.username,
        action: '删除用户', resource: 'users', resourceId: id,
        detail: `删除用户 ${target.username}`, ip: getClientIp(req)
    });
    res.json({ data: true });
}

/**
 * 角色变更（仅超级管理员，路由层已鉴权）
 * 两道保护：禁止改自己角色、禁止降级最后一个启用的超级管理员
 */
async function changeUserRole(req, res) {
    const id = Number(req.params.id);
    const newRole = req.body.role;
    const actorId = req.user.id;

    // 保护 1：禁止变更自己的角色
    if (actorId === id) {
        throw new ApiError(403, '不能变更自己的角色');
    }

    const [[target]] = await pool.execute(
        'SELECT id, username, role FROM users WHERE id = ?',
        [id]
    );
    if (!target) throw new ApiError(404, '用户不存在');

    const oldRole = target.role;

    // 幂等：角色未变更
    if (oldRole === newRole) {
        return res.json({ data: { id, username: target.username, role: newRole }, message: '角色未变更' });
    }

    // 保护 2：禁止降级最后一个启用的超级管理员
    if (oldRole === '超级管理员' && newRole !== '超级管理员') {
        const [[cnt]] = await pool.execute(
            "SELECT COUNT(*) AS c FROM users WHERE role = '超级管理员' AND status = '启用'"
        );
        if (cnt.c <= 1) {
            throw new ApiError(403, '系统至少需要保留一个启用的超级管理员');
        }
    }

    await pool.execute('UPDATE users SET role = ? WHERE id = ?', [newRole, id]);

    await recordAudit({
        userId: actorId, username: req.user.username,
        action: '角色变更', resource: 'users', resourceId: id,
        detail: `${oldRole} → ${newRole}（用户：${target.username}）`, ip: getClientIp(req)
    });

    res.json({
        data: { id, username: target.username, role: newRole },
        message: `角色已从【${oldRole}】变更为【${newRole}】`
    });
}

module.exports = { listUsers, getUser, createUser, updateUser, deleteUser, changeUserRole };

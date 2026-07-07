const jwt = require('jsonwebtoken');
const { config } = require('../config');
const { hasMinRole, isWriteMethod } = require('../lib/roles');

/**
 * JWT 认证 + 角色层级鉴权中间件
 *
 * @param {undefined|string|{read?:string,write?:string}} requiredRole
 *   - undefined：任何已认证用户可访问
 *   - 字符串（如 '超级管理员'）：读写都需要该级别及以上
 *   - 对象 { read, write }：按 HTTP method 区分
 *       · 写操作（POST/PUT/PATCH/DELETE）要求达到 write 级别
 *       · 读操作（GET 等）要求达到 read 级别
 *       · read/write 为 undefined 表示该类操作任何已认证即可
 *
 * 层级模型见 lib/roles.js。字符串调用与历史精确匹配语义等价（向后兼容）。
 */
module.exports = (requiredRole) => async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: '未提供认证令牌' });
        }

        const token = authHeader.split(' ')[1];
        const decoded = jwt.verify(token, config.jwtSecret);
        req.user = decoded;

        // 解析本次请求所需的最小角色
        let neededRole;
        if (requiredRole && typeof requiredRole === 'object') {
            neededRole = isWriteMethod(req.method) ? requiredRole.write : requiredRole.read;
        } else {
            neededRole = requiredRole;
        }

        // neededRole 为空 = 仅需认证，不检查角色
        if (neededRole && !hasMinRole(decoded.role, neededRole)) {
            return res.status(403).json({ error: '权限不足' });
        }

        next();
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ error: '令牌已过期' });
        }
        return res.status(401).json({ error: '无效的令牌' });
    }
};

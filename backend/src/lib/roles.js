/**
 * 角色层级定义
 *
 * 层级模型：普通用户(1) < 管理员(2) < 超级管理员(3)
 * 高角色包含低角色全部权限。
 *
 * 注意：前端 pharmacy-management.html 内有同名 ROLE_LEVELS 常量，
 *       改动此处需同步前端，反之亦然。
 */

const ROLE_LEVELS = {
    '普通用户': 1,
    '管理员': 2,
    '超级管理员': 3
};

/** 角色名按级别升序，便于遍历渲染 */
const ROLE_NAMES = ['普通用户', '管理员', '超级管理员'];

/** 取角色级别；未知角色返回 0（无任何权限） */
function getLevel(role) {
    return ROLE_LEVELS[role] || 0;
}

/** userRole 是否达到 requiredRole 级别及以上 */
function hasMinRole(userRole, requiredRole) {
    if (!requiredRole) return true; // 未指定要求 = 任何已认证即可
    return getLevel(userRole) >= getLevel(requiredRole);
}

/** 判断 HTTP method 是否为写操作 */
function isWriteMethod(method) {
    return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(method).toUpperCase());
}

module.exports = { ROLE_LEVELS, ROLE_NAMES, getLevel, hasMinRole, isWriteMethod };

const Joi = require('joi');
const { pagingQuery } = require('./common');

const usersListQuery = pagingQuery.keys({
    role: Joi.string().allow('').optional(),
    status: Joi.string().allow('').optional()
});

const userCreateBody = Joi.object({
    username: Joi.string().trim().min(1).max(64).required(),
    name: Joi.string().trim().min(1).max(64).required(),
    phone: Joi.string().trim().min(6).max(32).required(),
    email: Joi.string().trim().email().max(128).allow(null).optional(),
    role: Joi.string().valid('超级管理员', '管理员', '普通用户').required(),
    status: Joi.string().valid('启用', '禁用').required(),
    password: Joi.string().min(8).max(64).required(),
    created: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).optional()
});

// 通用更新接口：已移除 role 字段，角色变更请走 PUT /:id/role 专用接口
const userUpdateBody = Joi.object({
    username: Joi.string().trim().min(1).max(64).optional(),
    name: Joi.string().trim().min(1).max(64).optional(),
    phone: Joi.string().trim().min(6).max(32).optional(),
    email: Joi.string().trim().email().max(128).allow(null).optional(),
    status: Joi.string().valid('启用', '禁用').optional(),
    password: Joi.string().min(8).max(64).optional()
}).min(1);

// 角色变更专用 schema
const roleChangeBody = Joi.object({
    role: Joi.string().valid('超级管理员', '管理员', '普通用户').required()
        .messages({ 'any.only': '角色无效' })
});

module.exports = { usersListQuery, userCreateBody, userUpdateBody, roleChangeBody };

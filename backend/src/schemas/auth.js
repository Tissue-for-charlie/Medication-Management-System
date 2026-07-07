const Joi = require('joi');

const loginBody = Joi.object({
    username: Joi.string().trim().min(1).max(64).required(),
    password: Joi.string().min(1).max(255).required()
});

// 注册：新用户默认普通用户、启用状态
const registerBody = Joi.object({
    username: Joi.string().trim().min(3).max(64).required()
        .messages({ 'string.min': '用户名至少 3 个字符' }),
    password: Joi.string().min(8).max(64).required()
        .messages({ 'string.min': '密码至少 8 位' }),
    name: Joi.string().trim().min(1).max(64).required(),
    email: Joi.string().trim().email().max(128).required()
        .messages({ 'string.email': '邮箱格式不正确' }),
    phone: Joi.string().trim().min(6).max(32).required()
});

// 忘记密码：账号支持用户名 / 邮箱 / 手机号
const forgotPasswordBody = Joi.object({
    account: Joi.string().trim().min(1).max(128).required()
        .messages({ 'any.required': '请输入账号 / 邮箱 / 手机号', 'string.empty': '请输入账号 / 邮箱 / 手机号' })
});

// 校验验证码
const verifyCodeBody = Joi.object({
    account: Joi.string().trim().min(1).max(128).required(),
    code: Joi.string().trim().length(6).pattern(/^\d{6}$/).required()
        .messages({ 'string.pattern.base': '验证码为 6 位数字', 'string.length': '验证码为 6 位数字' })
});

// 重置密码
const resetPasswordBody = Joi.object({
    account: Joi.string().trim().min(1).max(128).required(),
    resetToken: Joi.string().trim().min(16).max(128).required()
        .messages({ 'any.required': '重置令牌缺失' }),
    newPassword: Joi.string().min(1).max(64).required()
});

module.exports = { loginBody, registerBody, forgotPasswordBody, verifyCodeBody, resetPasswordBody };

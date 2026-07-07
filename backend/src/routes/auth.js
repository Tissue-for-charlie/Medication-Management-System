const express = require('express');
const rateLimit = require('express-rate-limit');
const { validate } = require('../middleware/validate');
const { asyncHandler } = require('../middleware/async-handler');
const {
    loginBody,
    registerBody,
    forgotPasswordBody,
    verifyCodeBody,
    resetPasswordBody
} = require('../schemas/auth');
const { login, register, forgotPassword, verifyCode, resetPassword } = require('../controllers/auth');

const router = express.Router();

// 登录频率限制：每分钟 5 次
const loginLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 5,
    message: { error: { message: '登录请求过于频繁，请稍后再试' } },
    standardHeaders: true,
    legacyHeaders: false,
});

// 注册频率限制：每小时 10 次/IP（防恶意注册）
const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: { error: { message: '注册请求过于频繁，请稍后再试' } },
    standardHeaders: true,
    legacyHeaders: false,
});

// 忘记密码频率限制：每小时 10 次/IP（业务层另有按账号的冷却与上限）
const forgotPasswordLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: { error: { message: '请求过于频繁，请稍后再试' } },
    standardHeaders: true,
    legacyHeaders: false,
});

// 验证码校验频率限制：每分钟 10 次/IP
const verifyCodeLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    message: { error: { message: '校验请求过于频繁，请稍后再试' } },
    standardHeaders: true,
    legacyHeaders: false,
});

// 密码重置频率限制：每小时 10 次/IP
const resetPasswordLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    message: { error: { message: '重置请求过于频繁，请稍后再试' } },
    standardHeaders: true,
    legacyHeaders: false,
});

router.post('/login', loginLimiter, validate({ body: loginBody }), asyncHandler(login));
router.post('/register', registerLimiter, validate({ body: registerBody }), asyncHandler(register));

// 忘记密码三步流程
router.post(
    '/forgot-password',
    forgotPasswordLimiter,
    validate({ body: forgotPasswordBody }),
    asyncHandler(forgotPassword)
);
router.post(
    '/verify-code',
    verifyCodeLimiter,
    validate({ body: verifyCodeBody }),
    asyncHandler(verifyCode)
);
router.post(
    '/reset-password',
    resetPasswordLimiter,
    validate({ body: resetPasswordBody }),
    asyncHandler(resetPassword)
);

module.exports = { router };

const { config } = require('../config');

/**
 * 密码强度校验
 * @param {string} password 待校验密码
 * @returns {{ ok: boolean, score: number, message: string, details: string[] }}
 *          score: 0-4 强度评分；message: 失败时错误信息；details: 失败项列表
 */
function checkPasswordStrength(password) {
    const details = [];
    const policy = config.passwordPolicy;

    if (typeof password !== 'string' || password.length === 0) {
        return { ok: false, score: 0, message: '密码不能为空', details: ['密码不能为空'] };
    }

    if (password.length < policy.minLength) {
        details.push(`密码长度至少 ${policy.minLength} 位`);
    }
    if (password.length > policy.maxLength) {
        details.push(`密码长度不能超过 ${policy.maxLength} 位`);
    }
    if (policy.requireLetter && !/[a-zA-Z]/.test(password)) {
        details.push('密码必须包含字母');
    }
    if (policy.requireDigit && !/\d/.test(password)) {
        details.push('密码必须包含数字');
    }
    if (policy.requireSymbol && !/[^a-zA-Z0-9]/.test(password)) {
        details.push('密码必须包含特殊字符');
    }

    if (details.length > 0) {
        return { ok: false, score: 0, message: details[0], details };
    }

    // 计算强度评分（0-4）
    let score = 0;
    if (password.length >= 8) score++;
    if (password.length >= 12) score++;
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
    if (/\d/.test(password) && /[^a-zA-Z0-9]/.test(password)) score++;

    // 常见弱密码黑名单
    const weakPasswords = ['12345678', 'password', '123456789', '11111111', '00000000', 'abcd1234', 'qwerty12'];
    if (weakPasswords.includes(password.toLowerCase())) {
        return {
            ok: true,
            score: 1,
            message: '',
            details: ['该密码过于常见，建议更换为更复杂的组合']
        };
    }

    return { ok: true, score, message: '', details: [] };
}

/**
 * 将强度评分转为前端可读等级
 */
function strengthLabel(score) {
    if (score <= 1) return { label: '弱', color: 'danger' };
    if (score === 2) return { label: '中', color: 'warning' };
    if (score === 3) return { label: '强', color: 'primary' };
    return { label: '极强', color: 'success' };
}

module.exports = { checkPasswordStrength, strengthLabel };

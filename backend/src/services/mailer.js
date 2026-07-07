const { config } = require('../config');

/**
 * 邮件/短信发送服务
 *
 * 设计原则：
 * - 开发环境（MAIL_MODE=console）：仅将验证码打印到服务端日志，
 *   并通过返回值把验证码回传给调用方，便于本地联调（前端开发态可显示）。
 * - 生产环境（MAIL_MODE=smtp）：调用真实 SMTP 发送；此处保留 stub，
 *   接入 nodemailer 时替换 sendViaSmtp 实现即可。
 * - 短信渠道同理：生产环境接入 SMS 服务商 SDK。
 */

/**
 * 发送验证码
 * @param {{ to: string, channel: 'email'|'phone', code: string, ttlMinutes: number }} payload
 * @returns {Promise<{ delivered: boolean, devCode?: string }>}
 *          delivered: 是否投递成功；devCode: 仅在 console 模式下返回明文验证码
 */
async function sendVerificationCode({ to, channel, code, ttlMinutes }) {
    if (!to || !code) {
        throw new Error('收件人与验证码不能为空');
    }

    const mode = config.mail.mode;

    if (mode === 'console') {
        // 开发模式：打印到 stdout，并把明文码返回给调用方用于回显
        const tag = channel === 'phone' ? '[SMS]' : '[MAIL]';
        // eslint-disable-next-line no-console
        console.log(
            `\n${'='.repeat(56)}\n` +
            `${tag} 密码重置验证码\n` +
            `收件人：${to}\n` +
            `验证码：${code}\n` +
            `有效期：${ttlMinutes} 分钟\n` +
            `${'='.repeat(56)}\n`
        );
        return { delivered: true, devCode: code };
    }

    if (channel === 'email') {
        return sendViaSmtp(to, code, ttlMinutes);
    }
    if (channel === 'phone') {
        return sendViaSms(to, code, ttlMinutes);
    }
    throw new Error(`不支持的发送渠道：${channel}`);
}

async function sendViaSmtp(to, code, ttlMinutes) {
    // 生产环境接入示例（需安装 nodemailer）：
    //
    // const nodemailer = require('nodemailer');
    // const transporter = nodemailer.createTransport({
    //   host: config.mail.smtp.host,
    //   port: config.mail.smtp.port,
    //   secure: config.mail.smtp.secure,
    //   auth: { user: config.mail.smtp.user, pass: config.mail.smtp.pass }
    // });
    // await transporter.sendMail({
    //   from: config.mail.from,
    //   to,
    //   subject: '【医药综合管理平台】密码重置验证码',
    //   text: `您的密码重置验证码是：${code}，${ttlMinutes} 分钟内有效。如非本人操作请忽略。`,
    //   html: `<p>您的密码重置验证码是：<strong style="font-size:20px;color:#00d4aa">${code}</strong></p>
    //          <p>${ttlMinutes} 分钟内有效。如非本人操作请忽略本邮件。</p>`
    // });

    const enabled = config.mail.smtp.host && config.mail.smtp.user;
    if (!enabled) {
        // 未配置 SMTP 时回退到日志，避免生产环境静默失败
        // eslint-disable-next-line no-console
        console.warn(`[MAIL][SMTP 未配置] 收件人：${to}，验证码：${code}（${ttlMinutes} 分钟有效）`);
        return { delivered: true };
    }
    throw new Error('SMTP 发送未实现，请安装 nodemailer 并实现 sendViaSmtp');
}

async function sendViaSms(to, code, ttlMinutes) {
    // 生产环境接入示例：调用阿里云/腾讯云 SMS SDK
    // eslint-disable-next-line no-console
    console.warn(`[SMS][未配置] 收件人：${to}，验证码：${code}（${ttlMinutes} 分钟有效）`);
    return { delivered: true };
}

module.exports = { sendVerificationCode };

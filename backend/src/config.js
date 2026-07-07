const dotenv = require('dotenv');

dotenv.config();

function mustGet(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable: ${name}`);
  return v;
}

const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3001),
  corsOrigin: process.env.CORS_ORIGIN || '*',
  jwtSecret: process.env.NODE_ENV === 'production' ? mustGet('JWT_SECRET') : (process.env.JWT_SECRET || 'dev_jwt_secret_key'),
  db: {
    host: mustGet('DB_HOST'),
    port: Number(process.env.DB_PORT || 3306),
    user: mustGet('DB_USER'),
    password: mustGet('DB_PASSWORD'),
    database: mustGet('DB_NAME'),
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10)
  },
  // 密码重置安全策略
  passwordReset: {
    // 验证码有效期（分钟）
    codeTtlMinutes: Number(process.env.RESET_CODE_TTL_MINUTES || 10),
    // 单个验证码最大尝试次数
    maxAttempts: Number(process.env.RESET_CODE_MAX_ATTEMPTS || 5),
    // 同账号两次发送验证码的最小间隔（秒）
    resendCooldownSeconds: Number(process.env.RESET_RESEND_COOLDOWN_SECONDS || 60),
    // 同账号每小时最多发送次数
    maxRequestsPerHour: Number(process.env.RESET_MAX_REQUESTS_PER_HOUR || 5),
    // 重置令牌有效期（分钟），验证码通过后签发
    tokenTtlMinutes: Number(process.env.RESET_TOKEN_TTL_MINUTES || 15)
  },
  // 密码强度策略
  passwordPolicy: {
    minLength: Number(process.env.PASSWORD_MIN_LENGTH || 8),
    maxLength: Number(process.env.PASSWORD_MAX_LENGTH || 64),
    requireLetter: process.env.PASSWORD_REQUIRE_LETTER !== 'false', // 默认开启
    requireDigit: process.env.PASSWORD_REQUIRE_DIGIT !== 'false',
    requireSymbol: process.env.PASSWORD_REQUIRE_SYMBOL === 'true' // 默认关闭
  },
  // 邮件发送配置（开发模式默认走控制台打印）
  mail: {
    mode: process.env.MAIL_MODE || 'console', // console | smtp
    from: process.env.MAIL_FROM || '医药综合管理平台 <no-reply@pharma-sys.local>',
    smtp: {
      host: process.env.SMTP_HOST || '',
      port: Number(process.env.SMTP_PORT || 465),
      secure: process.env.SMTP_SECURE !== 'false',
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || ''
    }
  }
};

module.exports = { config };

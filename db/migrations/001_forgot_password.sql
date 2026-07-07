-- ============================================================
-- 迁移：忘记密码功能
-- 为 users 表增加 email 字段；新建 password_resets 表
-- 安全设计：验证码与重置令牌均以哈希存储，不存明文
-- ============================================================

USE pharma_sys;

-- 1. 用户表增加邮箱字段（允许空，唯一约束）
ALTER TABLE users
    ADD COLUMN email VARCHAR(128) NULL
        COMMENT '用户邮箱（用于密码找回'
    AFTER phone;

ALTER TABLE users
    ADD UNIQUE KEY uk_users_email (email);

-- 为已有用户回填示例邮箱（仅种子环境，生产请由管理员维护）
UPDATE users SET email = 'admin@pharma-sys.local'   WHERE username = 'admin'  AND email IS NULL;
UPDATE users SET email = 'user1@pharma-sys.local'   WHERE username = 'user1'  AND email IS NULL;
UPDATE users SET email = 'user2@pharma-sys.local'   WHERE username = 'user2'  AND email IS NULL;
UPDATE users SET email = 'user3@pharma-sys.local'   WHERE username = 'user3'  AND email IS NULL;
UPDATE users SET email = 'user4@pharma-sys.local'   WHERE username = 'user4'  AND email IS NULL;

-- 2. 密码重置记录表
CREATE TABLE IF NOT EXISTS password_resets (
    id            INT PRIMARY KEY AUTO_INCREMENT,
    -- 用户输入的账号标识（用户名 / 邮箱 / 手机号原值），便于审计与频率统计
    account       VARCHAR(128) NOT NULL,
    -- 命中的用户 ID（可能为空：账号不存在时仍返回成功以防账户枚举）
    user_id       INT NULL,
    -- 验证码的 bcrypt 哈希；不存明文
    code_hash     VARCHAR(255) NOT NULL,
    -- 重置令牌的 bcrypt 哈希；验证码通过后签发，用于最终重置
    token_hash    VARCHAR(255) NULL,
    -- 接收渠道：email / phone
    channel       VARCHAR(16) NOT NULL DEFAULT 'email',
    -- 接收目标脱敏后的值（如 a***n@pharma-sys.local），用于响应回显
    target_masked VARCHAR(128) NOT NULL DEFAULT '',
    -- 验证码 / 令牌过期时间
    expires_at    DATETIME NOT NULL,
    -- 已尝试次数（验证码错误累加，超过上限即失效）
    attempts      INT NOT NULL DEFAULT 0,
    -- 消费时间：重置成功或废弃后写入，确保令牌单次使用
    consumed_at   DATETIME NULL,
    created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_presets_account (account),
    KEY idx_presets_user (user_id),
    KEY idx_presets_expires (expires_at),
    KEY idx_presets_created (created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4
  COMMENT = '密码重置请求记录';

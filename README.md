# 医药综合管理平台 v1.0

医药进销存综合管理系统，采用前后端分离架构，支持药品管理、采购管理、销售管理、供应商管理、分类管理、用户权限管理及数据统计分析等核心业务功能。

---

## 技术栈

| 层级 | 技术 | 版本 |
|------|------|------|
| 前端 | 原生 JavaScript（单页应用） | — |
| 后端 | Node.js + Express | ^4.21 |
| 数据库 | MySQL | 8.0+ |
| 认证 | JWT（JSON Web Token） | ^9.0 |
| 密码加密 | bcryptjs | ^3.0 |
| 请求校验 | Joi | ^17.13 |
| 速率限制 | express-rate-limit | ^8.5 |
| 代码规范 | ESLint + Prettier | ^10 / ^3 |
| 测试 | Jest | latest |

---

## 功能模块

- **仪表盘** — 药品总数、月度采购/销售总额、库存预警统计、近 7 天销售趋势图
- **药品管理** — 药品信息 CRUD、分类及库存状态筛选、库存预警自动计算
- **采购管理** — 采购单创建、审核与入库，审核时自动更新库存（事务保证）
- **销售管理** — 销售单创建、确认，确认时自动扣减库存并校验库存不足
- **供应商管理** — 供应商信息维护、评级管理、合作状态跟踪
- **分类管理** — 药品分类维护、分类下药品计数
- **用户管理** — 系统用户 CRUD、角色分配（超级管理员 / 管理员 / 普通用户）、角色变更
- **认证授权** — JWT 令牌认证、基于角色层级（普通用户 < 管理员 < 超级管理员）的接口权限控制
- **用户注册** — 公开注册接口，新用户默认普通用户角色，含密码强度校验与防恶意注册限流
- **忘记密码** — 三步密码重置流程（发起请求 → 校验验证码 → 设置新密码），含验证码/令牌哈希存储、冷却限流、防账户枚举等安全机制
- **审计日志** — 关键业务操作（采购审核、销售确认、用户注册）自动记录审计轨迹
- **数据缓存** — 统计接口 1 分钟内存缓存，减少数据库压力

---

## 项目结构

```
医药综合管理平台 v1.0/
├── pharmacy-management.html     # 前端单页应用
├── backend/                     # 后端服务
│   ├── src/
│   │   ├── server.js            # 服务入口
│   │   ├── app.js               # Express 应用及中间件配置
│   │   ├── config.js            # 环境变量配置
│   │   ├── controllers/         # 控制器层（业务逻辑）
│   │   │   ├── auth.js          # 登录 / 注册 / 忘记密码三步流程
│   │   │   ├── users.js         # 用户管理（含角色变更）
│   │   │   ├── medicines.js     # 药品管理
│   │   │   ├── categories.js    # 分类管理
│   │   │   ├── suppliers.js     # 供应商管理
│   │   │   ├── procurement.js   # 采购管理
│   │   │   ├── sales.js         # 销售管理
│   │   │   └── stats.js         # 数据统计（含缓存）
│   │   ├── routes/              # 路由定义（含权限矩阵）
│   │   ├── schemas/             # Joi 请求验证模式
│   │   ├── middleware/          # 中间件（认证、验证、错误处理）
│   │   ├── services/            # 业务服务层
│   │   │   ├── lookup.js        # 名称→ID 查找
│   │   │   ├── audit.js         # 审计日志服务
│   │   │   ├── mailer.js        # 邮件发送（console / smtp 双模式）
│   │   │   └── password-reset.js# 密码重置核心流程
│   │   ├── lib/                 # 公共工具库
│   │   │   ├── api-error.js     # 自定义错误类
│   │   │   ├── pagination.js    # 分页工具
│   │   │   ├── helpers.js       # 通用工具函数
│   │   │   ├── password-strength.js # 密码强度校验
│   │   │   └── roles.js         # 角色层级定义
│   │   ├── db/pool.js           # MySQL 连接池
│   │   └── __tests__/           # 单元测试
│   │       ├── auth.test.js
│   │       ├── register.test.js
│   │       ├── rbac.test.js
│   │       ├── users-role.test.js
│   │       ├── medicines.test.js
│   │       ├── procurement.test.js
│   │       └── sales.test.js
│   ├── scripts/
│   │   ├── seed.js              # 数据库初始化脚本
│   │   ├── smoke-test.js        # 基础冒烟测试脚本
│   │   ├── smoke-rbac.js        # 注册+角色权限矩阵端到端测试
│   │   ├── smoke-forgot-password.js # 忘记密码三步流程端到端测试
│   │   └── verify-seed.js       # 种子数据校验脚本
│   ├── api.md                   # API 接口文档
│   ├── .env.example             # 环境变量模板
│   ├── .eslintrc.json           # ESLint 配置
│   └── .prettierrc              # Prettier 配置
└── db/
    ├── init.sql                 # 建库建表 DDL（含 audit_log、password_resets 表）
    ├── seed.sql                 # 演示种子数据
    └── migrations/
        └── 001_forgot_password.sql # 忘记密码功能增量迁移脚本
```

---

## 数据库设计

系统数据库 `pharma_sys`，包含 7 张业务表 + 1 张审计日志表，均采用 InnoDB 引擎，字符集 `utf8mb4`。

| 表名 | 说明 | 关键字段 |
|------|------|----------|
| `users` | 系统用户 | username, email, password(bcrypt), role, status |
| `categories` | 药品分类 | name, code, sort, status |
| `medicines` | 药品信息 | code, name, category_id, spec, price, stock, expire_date, maker, status |
| `suppliers` | 供应商 | name, contact, phone, address, rating |
| `procurement_orders` | 采购订单 | code, medicine_id, supplier_id, qty, price, total, status |
| `sales_orders` | 销售订单 | code, medicine_id, qty, price, total, customer, status |
| `password_resets` | 密码重置记录 | account, user_id, code_hash, token_hash, channel, expires_at, attempts, consumed_at |
| `audit_log` | 审计日志 | user_id, username, action, resource, resource_id, detail, ip |

库存状态自动计算规则：`stock < 20` → 预警，`stock < 50` → 不足，其余 → 充足。

---

## 快速开始

### 环境要求

- **Node.js** 18+
- **MySQL** 8.0+
- **npm** 9+

验证环境：

```bash
node -v
npm -v
mysql --version
```

### 1. 克隆项目

```bash
git clone https://github.com/Tissue-for-charlie/Medication-Management-System.git
cd Medication-Management-System
```

### 2. 安装后端依赖

```bash
cd backend
npm install
```

### 3. 配置环境变量

```bash
# Windows
copy .env.example .env

# macOS / Linux
cp .env.example .env
```

编辑 `backend/.env`，根据本机 MySQL 配置修改（完整模板见 `.env.example`）：

```env
PORT=3001
NODE_ENV=development

# JWT 密钥（生产环境必须修改为强随机字符串）
JWT_SECRET=pharma_jwt_secret_2026

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=你的MySQL密码
DB_NAME=pharma_sys

DB_CONNECTION_LIMIT=10
CORS_ORIGIN=http://localhost:3001

# ===== 忘记密码安全策略 =====
RESET_CODE_TTL_MINUTES=10           # 验证码有效期（分钟）
RESET_CODE_MAX_ATTEMPTS=5           # 单个验证码最大尝试次数
RESET_RESEND_COOLDOWN_SECONDS=60    # 同账号两次发送验证码的最小间隔（秒）
RESET_MAX_REQUESTS_PER_HOUR=5       # 同账号每小时最多发送次数
RESET_TOKEN_TTL_MINUTES=15          # 重置令牌有效期（分钟）

# ===== 密码强度策略 =====
PASSWORD_MIN_LENGTH=8
PASSWORD_MAX_LENGTH=64
PASSWORD_REQUIRE_LETTER=true
PASSWORD_REQUIRE_DIGIT=true
PASSWORD_REQUIRE_SYMBOL=false

# ===== 邮件发送 =====
MAIL_MODE=console                   # console=控制台打印（开发）/ smtp=真实邮件（生产）
MAIL_FROM=医药综合管理平台 <no-reply@pharma-sys.local>
SMTP_HOST=
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=
SMTP_PASS=
```

> **安全提示**：生产环境中 `JWT_SECRET` 必须设置为强随机字符串，否则服务将拒绝启动；`MAIL_MODE` 应切换为 `smtp` 并配置真实 SMTP 凭证。

### 4. 初始化数据库

```bash
npm run seed
```

该命令将自动执行建库、建表并导入演示数据。

### 5. 启动服务

```bash
# 开发模式（热重载）
npm run dev

# 生产模式
npm start
```

终端输出 `API listening on http://localhost:3001` 即启动成功。

### 6. 访问系统

浏览器打开：**http://localhost:3001/pharmacy-management.html**

### 演示账号

| 用户名 | 密码 | 角色 |
|--------|------|------|
| `admin` | `123456` | 超级管理员 |
| `user1` | `123456` | 管理员 |
| `user2` | `123456` | 普通用户 |

---

## API 概览

所有 API 基于 `/api/v1` 路径前缀，统一 JSON 响应格式。完整文档见 [backend/api.md](backend/api.md)。

### 公开接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/v1/health` | 服务健康检查 |
| GET | `/api/v1/db/ping` | 数据库连通性检查 |
| POST | `/api/v1/auth/login` | 用户登录（频率限制：60秒最多5次） |
| POST | `/api/v1/auth/register` | 用户注册（频率限制：每小时10次/IP） |
| POST | `/api/v1/auth/forgot-password` | 忘记密码·发起重置请求（频率限制：每小时10次/IP） |
| POST | `/api/v1/auth/verify-code` | 忘记密码·校验验证码（频率限制：每分钟10次/IP） |
| POST | `/api/v1/auth/reset-password` | 忘记密码·设置新密码（频率限制：每小时10次/IP） |

### 需认证接口

> 权限按角色层级递进：普通用户 < 管理员 < 超级管理员。标注"管理员及以上"表示管理员和超级管理员均可访问。

| 资源 | 端点 | 权限 |
|------|------|------|
| 用户管理 | `/api/v1/users` | 超级管理员 |
| 药品管理 | `/api/v1/medicines` | 读：所有登录用户；写：管理员及以上 |
| 分类管理 | `/api/v1/categories` | 管理员及以上 |
| 供应商管理 | `/api/v1/suppliers` | 管理员及以上 |
| 采购管理 | `/api/v1/procurement` | 管理员及以上 |
| 销售管理 | `/api/v1/sales` | 所有登录用户 |
| 数据统计 | `/api/v1/stats` | 所有登录用户 |

### 统一响应格式

```json
// 成功
{ "data": { ... }, "pagination": { "page": 1, "pageSize": 8, "total": 50, "totalPages": 7 } }

// 失败
{ "error": { "message": "错误描述", "details": ["详细原因"] } }
```

---

## 自检验证

启动服务后，可运行冒烟测试验证核心功能：

```bash
cd backend
npm run smoke            # 基础冒烟测试（API 可用性、数据库连通性、登录）
npm run smoke:rbac       # 注册 + 角色权限矩阵端到端测试
npm run smoke:forgot     # 忘记密码三步流程端到端测试
```

运行单元测试：

```bash
cd backend
npm test
```

代码格式检查：

```bash
npm run lint
npm run format
```

测试内容：API 可用性、数据库连通性、基础列表接口、登录接口、注册/角色权限/忘记密码 Controller 单元测试与端到端流程。

---

## 安全说明

- `.env` 文件包含数据库密码等敏感信息，已通过 `.gitignore` 排除，**切勿提交至版本控制**
- 所有密码使用 bcrypt（10 轮 salt）哈希存储；忘记密码的验证码与重置令牌同样以 bcrypt 哈希存储，明文不落库
- 所有 SQL 操作使用参数化查询（包括 LIMIT/OFFSET），防止 SQL 注入
- API 通过 JWT 令牌进行身份认证，令牌有效期 2 小时
- 生产环境 `JWT_SECRET` 强制配置，无默认回退值
- 登录接口含速率限制（60 秒最多 5 次），防止暴力破解
- 注册、忘记密码三步流程均配置独立速率限制，防恶意注册与滥用
- 忘记密码多重防护：验证码有效期 10 分钟、单码最多 5 次尝试、同账号发送冷却 60 秒、重置令牌单次使用、防账户枚举（账号不存在时仍返回成功响应）
- 生产环境强制不回传 `devCode`（服务层与控制器层双重判断），即使误配为 `console` 邮件模式也不会泄露验证码
- 关键业务操作（采购审核、销售确认、用户注册）使用数据库事务和行级锁保证数据一致性
- 前端已添加 XSS 防护（`escapeHtml`），所有用户数据在渲染前进行 HTML 转义
- 关键业务操作自动写入 `audit_log` 审计日志表

---

## License

本项目仅供学习与内部使用。

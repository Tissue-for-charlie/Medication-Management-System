# API 文档（v1.0）

Base URL：`/api/v1`

## 统一响应格式

- 成功：`{ "data": ... , "pagination": ...? }`
- 失败：`{ "error": { "message": "xxx", "details": ["..."]? } }`

## HTTP 状态码说明

| 状态码 | 含义 | 触发场景 |
|--------|------|----------|
| 200 | 成功 | 查询、更新、删除操作成功 |
| 201 | 已创建 | 创建新资源成功 |
| 400 | 请求错误 | 参数校验失败、业务状态不匹配、库存不足等 |
| 401 | 未认证 | 未提供令牌、令牌过期或无效、账号密码错误 |
| 403 | 无权限 | 角色权限不足、CORS 拦截 |
| 404 | 未找到 | 资源不存在、路由不存在 |
| 409 | 冲突 | 唯一约束冲突（编码/用户名重复）、外键引用阻止删除 |
| 429 | 请求过多 | 登录频率超限（每分钟最多 5 次） |
| 500 | 服务器错误 | 数据库连接失败、未预期的运行时错误 |

## 认证说明

- 登录成功后返回 JWT 令牌，有效期 2 小时
- 请求受保护接口时需在 Header 中携带：`Authorization: Bearer <token>`
- 令牌过期需重新登录获取

---

## 健康检查

- GET `/health` — 服务健康检查
- GET `/db/ping` — 数据库连通性检查

---

## 登录

- POST `/auth/login`（公开接口，含频率限制：60秒内最多5次）

Request body：

```json
{ "username": "admin", "password": "123456" }
```

Response：

```json
{
  "data": {
    "user": {
      "id": 1,
      "username": "admin",
      "name": "张管理",
      "phone": "138-0000-0001",
      "role": "超级管理员",
      "status": "启用",
      "created": "2024-01-10"
    },
    "token": "eyJhbGciOi...",
    "tokenType": "Bearer"
  }
}
```

可能的错误：`401` 账号或密码错误 / 账号已禁用，`429` 登录过于频繁

---

## 注册

- POST `/auth/register`（公开接口，频率限制：每小时 10 次/IP，防恶意注册）

新用户默认 `普通用户` 角色、`启用` 状态。注册成功不签发 token，需用户另行登录。注册行为会写入 `audit_log`。

Request body：

```json
{
  "username": "user9",
  "password": "NewPass123",
  "name": "测试用户",
  "email": "user9@pharma-sys.local",
  "phone": "138-0000-9999"
}
```

字段约束：`username` 3-64 字符；`password` 8-64 位且须通过密码强度校验（默认至少含字母和数字）；`email` 须为合法邮箱格式；`phone` 6-32 字符。

Response（`201`）：

```json
{
  "data": { "id": 12, "username": "user9", "name": "测试用户" },
  "message": "注册成功，请登录"
}
```

可能的错误：`400` 参数校验失败 / 密码不符合强度要求（`details` 含具体原因），`409` 用户名已存在 / 邮箱已被注册

---

## 忘记密码

公开接口（无需认证），分三步完成密码重置。整个流程包含多重安全机制：
验证码与重置令牌均以 bcrypt 哈希存储、验证码有效期 10 分钟、单码最多 5 次尝试、
同账号发送冷却 60 秒、每小时最多 5 次请求、重置令牌单次使用、密码强度校验、
防账户枚举（账号不存在时仍返回成功响应）。

### 第一步：发起重置请求

- POST `/auth/forgot-password`（频率限制：每小时 10 次/IP，业务层另按账号限流）

Request body：

```json
{ "account": "admin" }
```

`account` 支持用户名、邮箱、手机号三者之一。系统自动选择绑定的邮箱或手机号作为投递渠道。

Response：

```json
{
  "data": {
    "account": "admin",
    "channel": "email",
    "targetMasked": "a***n@pharma-sys.local",
    "expiresIn": 600
  },
  "message": "验证码已发送至 a***n@pharma-sys.local"
}
```

> 开发模式（`MAIL_MODE=console` 且 `NODE_ENV !== production`）下，`data` 中会额外返回 `devCode` 字段，包含明文验证码，便于本地联调。生产环境强制不返回该字段（服务层与控制器层双重判断），即使误配为 `console` 模式也不会泄露验证码。

可能的错误：`400` 账号为空，`429` 请求过于频繁（冷却期内 / 超过每小时上限）

### 第二步：校验验证码

- POST `/auth/verify-code`（频率限制：每分钟 10 次/IP）

Request body：

```json
{ "account": "admin", "code": "123456" }
```

Response：

```json
{
  "data": { "resetToken": "6dcb5ed1...", "expiresIn": 900 },
  "message": "验证码校验通过，请设置新密码"
}
```

校验通过后签发一次性重置令牌（15 分钟有效），原验证码作废。

可能的错误：`400` 请先获取验证码 / 验证码已过期 / 验证码错误（含剩余次数） / 尝试次数过多 / 已失效，`429` 校验请求过于频繁

### 第三步：设置新密码

- POST `/auth/reset-password`（频率限制：每小时 10 次/IP）

Request body：

```json
{ "account": "admin", "resetToken": "6dcb5ed1...", "newPassword": "NewPass123!" }
```

Response：

```json
{ "data": true, "message": "密码重置成功，请使用新密码登录" }
```

密码强度策略（可通过环境变量配置）：默认至少 8 位，必须包含字母和数字。重置成功后该令牌立即失效，且该用户所有历史重置记录一并作废。

可能的错误：`400` 重置令牌无效/已使用/已过期 / 账号不存在 / 密码不符合强度要求（`details` 含具体原因），`429` 重置请求过于频繁

---

## 用户 users

权限：超级管理员（读 / 写均要求超级管理员）

- GET `/users?page=1&pageSize=100&search=&role=&status=` — 用户列表
- POST `/users` — 创建用户（`400` 参数校验失败，`409` 用户名已存在）
- GET `/users/:id` — 用户详情（`404` 用户不存在）
- PUT `/users/:id` — 更新用户（`400` 无可更新字段，`404` 用户不存在，`409` 用户名冲突）
- DELETE `/users/:id` — 删除用户（`404` 用户不存在）

创建（POST）示例：

```json
{
  "username": "user9",
  "name": "测试用户",
  "phone": "138-0000-9999",
  "role": "普通用户",
  "status": "启用",
  "password": "123456"
}
```

---

## 分类 categories

权限：管理员及以上（读 / 写均要求管理员及以上）

- GET `/categories?page=1&pageSize=100&search=` — 分类列表
- POST `/categories` — 创建分类（`409` 分类编码已存在）
- GET `/categories/:id` — 分类详情（`404` 分类不存在）
- PUT `/categories/:id` — 更新分类（`409` 分类编码已存在）
- DELETE `/categories/:id` — 删除分类（`409` 该分类下仍有关联药品，`404` 分类不存在）

返回字段包含 `count`（该分类下药品数量）与 `desc`（描述）。

---

## 药品 medicines

权限：读操作（GET）所有登录用户；写操作（POST/PUT/DELETE）管理员及以上

- GET `/medicines?page=1&pageSize=100&search=&category=&status=` — 药品列表
- POST `/medicines` — 创建药品（`400` 分类不存在，`409` 药品编码已存在）
- GET `/medicines/:id` — 药品详情（`404` 药品不存在）
- PUT `/medicines/:id` — 更新药品（`400` 分类不存在，`409` 药品编码已存在）
- DELETE `/medicines/:id` — 删除药品（`409` 该药品已产生订单记录，`404` 药品不存在）

创建（POST）示例：

```json
{
  "code": "YP999",
  "name": "测试药品",
  "category": "维生素类",
  "spec": "10mg×10片",
  "price": 9.9,
  "stock": 100,
  "expire": "2027-01-01",
  "maker": "测试厂家"
}
```

---

## 供应商 suppliers

权限：管理员及以上（读 / 写均要求管理员及以上）

- GET `/suppliers?page=1&pageSize=100&search=` — 供应商列表
- POST `/suppliers` — 创建供应商（`409` 供应商名称已存在）
- GET `/suppliers/:id` — 供应商详情（`404` 供应商不存在）
- PUT `/suppliers/:id` — 更新供应商（`409` 供应商名称已存在）
- DELETE `/suppliers/:id` — 删除供应商（`409` 该供应商已产生采购单记录，`404` 供应商不存在）

---

## 采购 procurement

权限：管理员及以上（读 / 写均要求管理员及以上）

- GET `/procurement?page=1&pageSize=100&search=&status=` — 采购单列表
- POST `/procurement` — 创建采购单（`400` 药品/供应商不存在，`409` 采购单号已存在）
- GET `/procurement/:id` — 采购单详情（`404` 采购单不存在）
- PUT `/procurement/:id` — 更新采购单
- POST `/procurement/:id/approve` — 审核采购单（`400` 只有待审核状态可审核，使用事务+行级锁保证数据一致性）
- DELETE `/procurement/:id` — 删除采购单（`404` 采购单不存在）

创建（POST）示例：

```json
{
  "code": "PO20249999",
  "medicine": "阿莫西林胶囊",
  "supplier": "华北制药总厂",
  "qty": 100,
  "price": 9.5,
  "date": "2026-03-27",
  "operator": "张管理",
  "status": "待审核",
  "note": ""
}
```

---

## 销售 sales

权限：所有登录用户

- GET `/sales?page=1&pageSize=100&search=&status=` — 销售单列表
- POST `/sales` — 创建销售单（`400` 药品不存在，`409` 销售单号已存在）
- GET `/sales/:id` — 销售单详情（`404` 销售单不存在）
- PUT `/sales/:id` — 更新销售单
- POST `/sales/:id/approve` — 确认销售单（`400` 只有待确认状态可确认 / 库存不足无法完成销售，使用事务+行级锁保证数据一致性）
- DELETE `/sales/:id` — 删除销售单（`404` 销售单不存在）

---

## 统计 stats

权限：所有登录用户

- GET `/stats`

返回：

| 字段 | 说明 |
|------|------|
| medicinesTotal | 药品总数 |
| procurementMonthTotal | 本月采购总额 |
| procurementLastMonth | 上月采购总额 |
| salesMonthTotal | 本月销售总额 |
| salesLastMonth | 上月销售总额 |
| stockWarningTotal | 库存预警数量（预警状态药品数） |
| alerts | 预警/不足药品列表（最多 50 条） |
| recentSales | 最近 10 条销售记录 |
| dailySales | 近 7 天每日销售额 |

注意：`/stats` 接口结果有 1 分钟内存缓存，重复请求不会重复查询数据库。

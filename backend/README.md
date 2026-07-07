# Pharma Sys 后端服务

Node.js / Express 后端，为前端 [pharmacy-management.html](file:///d:/下载/医药综合管理平台%20v1.0/pharmacy-management.html) 提供 RESTful API。

## 目录结构

- [src](file:///d:/下载/医药综合管理平台%20v1.0/backend/src)：源码（controllers / routes / schemas / middleware / services / lib / db / __tests__）
- [scripts](file:///d:/下载/医药综合管理平台%20v1.0/backend/scripts)：seed.js、smoke-test.js、smoke-rbac.js、smoke-forgot-password.js、verify-seed.js
- [api.md](file:///d:/下载/医药综合管理平台%20v1.0/backend/api.md)：API 接口文档
- [.env.example](file:///d:/下载/医药综合管理平台%20v1.0/backend/.env.example)：环境变量模板
- 数据库脚本位于项目根目录 [db/](file:///d:/下载/医药综合管理平台%20v1.0/db)（init.sql、seed.sql、migrations/）

## 环境要求

- Node.js 18+（内置 fetch，便于运行验收脚本）
- MySQL 8.0+

## 本地启动

1) 安装后端依赖

```bash
cd backend
npm install
```

2) 配置环境变量

```bash
cd backend
copy .env.example .env
```

编辑 `.env`，填入 MySQL 连接信息（DB_HOST/DB_USER/DB_PASSWORD/DB_NAME 等），以及忘记密码 / 密码强度 / 邮件发送相关变量（详见 `.env.example` 注释）。

3) 初始化数据库

```bash
cd backend
npm run seed
```

4) 启动后端

```bash
cd backend
npm run dev
```

5) 打开页面

- http://localhost:3001/pharmacy-management.html

登录演示账号（密码均为 `123456`）：

- admin / 123456（超级管理员）
- user1 / 123456（管理员）
- user2 / 123456（普通用户）

## 主要功能

- JWT 认证、基于角色层级（普通用户 < 管理员 < 超级管理员）的访问控制
- 用户注册（`POST /auth/register`，公开接口）
- 忘记密码三步流程（`/auth/forgot-password` → `/auth/verify-code` → `/auth/reset-password`）
- 药品 / 采购 / 销售 / 供应商 / 分类 进销存 CRUD
- 数据统计（含 1 分钟内存缓存）、审计日志

## 自检脚本

```bash
npm test                 # Jest 单元测试
npm run smoke            # 基础冒烟测试
npm run smoke:rbac       # 注册 + 角色权限矩阵端到端测试
npm run smoke:forgot     # 忘记密码三步流程端到端测试
```

## 接口文档

见 [api.md](file:///d:/下载/医药综合管理平台%20v1.0/backend/api.md)

## 常见问题

- 连接失败：确认 MySQL 服务已启动、账号密码正确、端口未被占用。
- 数据为空：确认已执行 `npm run seed`，且 `.env` 的 DB_NAME 与脚本里创建的库名一致（默认 `pharma_sys`）。
- 忘记密码收不到验证码：默认 `MAIL_MODE=console`，验证码会打印在后端控制台（生产环境不会回传前端）。

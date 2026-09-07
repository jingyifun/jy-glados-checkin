# GLaDOS Checkin

[English](./README.en.md) | 简体中文

GLaDOS Checkin 是一个自托管的多用户 GLaDOS 自动签到平台。用户注册后可以添加多个 GLaDOS 账号 Cookie，系统会按北京时间每天自动签到，并提供账号状态、积分、会员天数、签到记录、邮件提醒和后台管理能力。

> 本项目与 GLaDOS 官方无隶属关系。请仅在遵守目标网站服务条款和当地法律法规的前提下使用。GLaDOS Cookie 属于敏感凭证，请只部署在可信服务器上。

## 功能特性

- 多用户注册登录，支持邮箱验证码注册和找回密码。
- 单个用户可管理多个 GLaDOS 账号。
- GLaDOS Cookie 服务端 AES-256-GCM 加密保存。
- 自动签到、手动签到、签到前状态判断、今日已签到防重复。
- 自动获取官方邮箱、Plan、会员天数、积分、邮箱类型。
- 签到记录分页、查询、排序、详情查看。
- 账号列表分页、查询、排序、启停、编辑、备注、删除确认。
- 账号礼品码和邀请码查询，支持单独复制和一键复制全部。
- BullMQ + Redis 队列，支持全局限速和失败重试。
- 邮件提醒：失败提醒、每日摘要。
- 管理员接口：用户列表、禁用用户、签到统计。
- React + Next.js 前端，Tailwind CSS v4 + shadcn/ui 风格组件。
- 支持源码部署和 Docker Compose 部署。

## 技术栈

- Runtime: Bun
- Backend: Fastify, TypeScript
- Frontend: Next.js, React, Tailwind CSS v4, shadcn/ui
- Queue: BullMQ, Redis
- Database: PostgreSQL
- Email: Nodemailer SMTP

## 运行要求

源码部署：

- Bun 1.3+
- Node.js 20+，用于部分工具链兼容
- PostgreSQL 14+
- Redis 6+
- SMTP 账号，生产环境注册验证码和提醒邮件需要

Docker 部署：

- Docker 24+
- Docker Compose v2+

## 快速开始

```bash
git clone <your-repo-url>
cd jy-glados-checkin
cp .env.example .env
```

编辑 `.env`，至少修改以下配置：

```bash
DATABASE_URL=postgres://user:pass@host:5432/glados_checkin
REDIS_URL=redis://host:6379
JWT_SECRET=<至少 32 位随机字符串>
COOKIE_ENCRYPTION_KEY=<至少 32 位随机字符串>
ADMIN_EMAILS=admin@example.com
APP_BASE_URL=http://localhost:3000
WEB_BASE_URL=http://localhost:3001
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-user
SMTP_PASS=your-smtp-password
SMTP_FROM="GLaDOS Checkin <no-reply@example.com>"
```

生成密钥示例：

```bash
openssl rand -base64 32
```

第一个注册用户会自动成为管理员。`ADMIN_EMAILS` 中配置的邮箱注册后也会成为管理员。

## 源码部署

### 1. 准备数据库和 Redis

创建 PostgreSQL 数据库：

```sql
CREATE DATABASE glados_checkin;
```

确保 `.env` 中的 `DATABASE_URL` 和 `REDIS_URL` 能访问对应服务。

### 2. 安装依赖

```bash
bun install --frozen-lockfile
```

### 3. 初始化数据库

```bash
bun run migrate
```

### 4. 构建项目

```bash
bun run build
```

### 5. 启动服务

生产环境需要同时运行 4 个进程：

```bash
bun run start:api
bun run start:worker
bun run start:scheduler
bun run start:web
```

默认地址：

- API: `http://localhost:3000`
- Web: `http://localhost:3001`

建议使用 systemd、supervisord、pm2 或其他进程管理器托管这些进程。

### 6. 开发模式

```bash
bun run dev:api
bun run dev:worker
bun run dev:scheduler
bun run dev:web
```

开发环境下如果 `SMTP_HOST` 为空，邮件内容会输出到 API 控制台；生产环境必须配置 SMTP。

## Docker Compose 部署

Docker Compose 会启动以下服务：

- `postgres`
- `redis`
- `migrate`
- `api`
- `worker`
- `scheduler`
- `web`

### 1. 准备配置

```bash
cp .env.example .env
```

编辑 `.env`，建议至少修改：

```bash
JWT_SECRET=<至少 32 位随机字符串>
COOKIE_ENCRYPTION_KEY=<至少 32 位随机字符串>
ADMIN_EMAILS=admin@example.com
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000
APP_BASE_URL=http://localhost:3000
WEB_BASE_URL=http://localhost:3001
CORS_ORIGIN=http://localhost:3001
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-user
SMTP_PASS=your-smtp-password
SMTP_FROM="GLaDOS Checkin <no-reply@example.com>"
```

Docker Compose 会覆盖容器内的 `DATABASE_URL` 和 `REDIS_URL`，默认使用 Compose 内部的 `postgres` 和 `redis` 服务。

如果部署在公网域名下，需要在构建前设置：

```bash
NEXT_PUBLIC_API_BASE_URL=https://api.example.com
APP_BASE_URL=https://api.example.com
WEB_BASE_URL=https://checkin.example.com
CORS_ORIGIN=https://checkin.example.com
```

`NEXT_PUBLIC_API_BASE_URL` 会被写入前端构建产物，修改后需要重新构建镜像。

### 2. 启动

```bash
docker compose up -d --build
```

查看状态：

```bash
docker compose ps
docker compose logs -f api worker scheduler web
```

访问：

- API: `http://localhost:3000`
- Web: `http://localhost:3001`

### 3. 停止

```bash
docker compose down
```

保留数据库和 Redis 数据卷。若要同时删除数据：

```bash
docker compose down -v
```

### 4. 更新

```bash
git pull
docker compose up -d --build
```

`migrate` 服务会在应用服务启动前自动执行迁移。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `NODE_ENV` | `development` | 运行环境。生产环境建议 `production`。 |
| `PORT` | `3000` | API 监听端口。 |
| `APP_BASE_URL` | `http://localhost:3000` | API 对外地址，用于邮件链接等场景。 |
| `WEB_BASE_URL` | `http://localhost:3001` | Web 对外地址。 |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:3000` | 前端访问 API 的地址，构建时生效。 |
| `CORS_ORIGIN` | `*` | API 允许的前端 Origin，生产环境建议配置为 Web 域名。 |
| `DATABASE_URL` | - | PostgreSQL 连接串。 |
| `REDIS_URL` | - | Redis 连接串。 |
| `JWT_SECRET` | - | JWT 签名密钥，生产环境至少 32 位。 |
| `COOKIE_ENCRYPTION_KEY` | - | Cookie 加密密钥，生产环境至少 32 位。 |
| `ADMIN_EMAILS` | - | 逗号分隔的管理员邮箱。 |
| `REQUIRE_EMAIL_VERIFICATION` | `true` | 登录时是否要求邮箱已验证。 |
| `MAX_ACCOUNTS_PER_USER` | `500` | 单用户最大 GLaDOS 账号数。 |
| `GLADOS_TIMEOUT_MS` | `15000` | 请求 GLaDOS 官方接口超时时间。 |
| `GLADOS_VIP_PLAN_MAP` | `31=Pro` | 官方 `vip` 到 Plan 名称的映射。 |
| `CHECKIN_START_TIME` | `00:05` | 每日自动签到开始时间，北京时间。 |
| `CHECKIN_SPREAD_MINUTES` | `0` | 入队随机延迟窗口，单位分钟。 |
| `CHECKIN_ENQUEUE_BULK_SIZE` | `1000` | Scheduler 批量入队大小。 |
| `WORKER_CONCURRENCY` | `30` | Worker 并发数。 |
| `CHECKIN_RATE_LIMIT_MAX` | `10` | 限速窗口内最多执行多少个签到任务。 |
| `CHECKIN_RATE_LIMIT_DURATION_MS` | `1000` | 限速窗口，单位毫秒。 |
| `CHECKIN_ATTEMPTS` | `3` | 签到失败重试次数。 |
| `CHECKIN_RETRY_BACKOFF_MS` | `300000` | 重试退避基准时间。 |
| `SUMMARY_SEND_TIME` | `09:00` | 每日摘要发送开始时间，北京时间。 |
| `SMTP_HOST` | - | SMTP 主机。生产环境注册验证码需要。 |
| `SMTP_PORT` | `587` | SMTP 端口。 |
| `SMTP_SECURE` | `false` | 是否使用 SMTPS。 |
| `SMTP_USER` | - | SMTP 用户名。 |
| `SMTP_PASS` | - | SMTP 密码。 |
| `SMTP_FROM` | `GLaDOS Checkin <no-reply@example.com>` | 邮件发件人。 |

## 使用说明

1. 注册平台账号并登录。
2. 登录 GLaDOS 官网。
3. 在浏览器开发者工具中找到访问 `glados.cloud` 的请求，复制 Cookie。
4. 在平台中添加 GLaDOS 账号。显示名称会自动使用官方邮箱。
5. 系统每天按北京时间自动签到，也可以在账号列表中手动签到或刷新状态。

## 定时和队列策略

默认从北京时间 `00:05` 开始扫描当天未签到账号，并通过 Redis/BullMQ 入队。

默认队列配置面向大规模账号：

- Worker 并发：`30`
- 全局限速：`10` 个签到任务 / 秒
- 入队批次：`1000`
- 自动防重复：同一个账号同一天只会被 Scheduler 入队一次；如果今天已有成功签到记录，不会自动重复签到。

按单账号请求耗时 2-3 秒估算，1 万个账号通常可在约 17-30 分钟内完成，实际时间取决于官方接口响应、网络和重试情况。

## API 概览

- `POST /auth/register-code`
- `POST /auth/register`
- `POST /auth/login`
- `POST /auth/password-reset-code`
- `POST /auth/reset-password`
- `GET /auth/me`
- `PATCH /auth/me`
- `PATCH /auth/password`
- `GET /glados-accounts`
- `POST /glados-accounts`
- `PATCH /glados-accounts/:id`
- `DELETE /glados-accounts/:id`
- `GET /glados-accounts/:id/codes`
- `POST /glados-accounts/:id/status`
- `POST /glados-accounts/:id/checkin`
- `GET /checkin-results`
- `GET /notification-settings`
- `PATCH /notification-settings`
- `GET /admin/overview`
- `GET /admin/users`
- `PATCH /admin/users/:id`
- `GET /admin/checkin-stats`

## 测试

```bash
bun run test
```

## 发布到 GitHub 和 Gitee

初始化仓库后可以同时添加两个远程地址：

```bash
git remote add github git@github.com:<owner>/<repo>.git
git remote add gitee git@gitee.com:<owner>/<repo>.git
git push -u github main
git push -u gitee main
```

如果你的默认分支不是 `main`，请替换为实际分支名。

## 安全建议

- 不要提交 `.env`、Cookie、数据库备份或日志中的敏感信息。
- `JWT_SECRET` 和 `COOKIE_ENCRYPTION_KEY` 上线后不要随意更换；更换 `COOKIE_ENCRYPTION_KEY` 会导致已保存 Cookie 无法解密。
- 建议只通过 HTTPS 暴露 Web 和 API。
- 建议将 PostgreSQL、Redis 仅暴露在内网。
- SMTP 账号建议使用专用账号或应用密码。

## 免责声明

本项目仅提供自托管自动化工具能力。使用者应自行承担使用本项目带来的风险，并确保自己的使用方式符合相关网站服务条款、账号规则和当地法律法规。

## 许可证

本项目基于 [MIT License](./LICENSE) 开源。

# GLaDOS Checkin

English | [简体中文](./README.md)

GLaDOS Checkin is a self-hosted, multi-tenant GLaDOS auto check-in platform. Users can register, add multiple GLaDOS account cookies, and let the system check in automatically every day using Beijing time. The platform also provides account status, points, remaining membership days, check-in history, email notifications, and admin APIs.

> This project is not affiliated with the official GLaDOS service. Use it only when you comply with the target site's terms of service and applicable laws. GLaDOS cookies are sensitive credentials. Deploy this project only on trusted servers.

## Features

- Multi-user registration and login with email verification codes and password reset.
- Manage multiple GLaDOS accounts per platform user.
- Server-side AES-256-GCM encryption for stored GLaDOS cookies.
- Scheduled check-in, manual check-in, pre-check status detection, and same-day duplicate prevention.
- Automatically fetch official email, Plan, remaining membership days, points, and email provider type.
- Paginated, searchable, sortable check-in history with detail view.
- Paginated, searchable, sortable account list with enable/disable, edit, remark, and delete confirmation.
- BullMQ + Redis queue with global rate limiting and retry policy.
- Email notifications for failures and daily summaries.
- Admin APIs for users, disabled users, and check-in statistics.
- React + Next.js frontend with Tailwind CSS v4 and shadcn/ui-style components.
- Source deployment and Docker Compose deployment.

## Stack

- Runtime: Bun
- Backend: Fastify, TypeScript
- Frontend: Next.js, React, Tailwind CSS v4, shadcn/ui
- Queue: BullMQ, Redis
- Database: PostgreSQL
- Email: Nodemailer SMTP

## Requirements

Source deployment:

- Bun 1.3+
- Node.js 20+, required by parts of the toolchain
- PostgreSQL 14+
- Redis 6+
- SMTP account, required for production registration codes and notifications

Docker deployment:

- Docker 24+
- Docker Compose v2+

## Quick Start

```bash
git clone <your-repo-url>
cd jy-glados-checkin
cp .env.example .env
```

Edit `.env` and at least set:

```bash
DATABASE_URL=postgres://user:pass@host:5432/glados_checkin
REDIS_URL=redis://host:6379
JWT_SECRET=<a random string with at least 32 characters>
COOKIE_ENCRYPTION_KEY=<another random string with at least 32 characters>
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

Generate secrets:

```bash
openssl rand -base64 32
```

The first registered user becomes an administrator automatically. Emails listed in `ADMIN_EMAILS` also become administrators after registration.

## Source Deployment

### 1. Prepare PostgreSQL and Redis

Create the PostgreSQL database:

```sql
CREATE DATABASE glados_checkin;
```

Make sure `DATABASE_URL` and `REDIS_URL` in `.env` point to reachable services.

### 2. Install Dependencies

```bash
bun install --frozen-lockfile
```

### 3. Initialize the Database

```bash
bun run migrate
```

### 4. Build

```bash
bun run build
```

### 5. Start Services

Production requires four long-running processes:

```bash
bun run start:api
bun run start:worker
bun run start:scheduler
bun run start:web
```

Default URLs:

- API: `http://localhost:3000`
- Web: `http://localhost:3001`

Use systemd, supervisord, pm2, or another process manager in production.

### 6. Development Mode

```bash
bun run dev:api
bun run dev:worker
bun run dev:scheduler
bun run dev:web
```

In development, if `SMTP_HOST` is empty, emails are printed to the API console. In production, SMTP must be configured.

## Docker Compose Deployment

Docker Compose starts:

- `postgres`
- `redis`
- `migrate`
- `api`
- `worker`
- `scheduler`
- `web`

### 1. Prepare Configuration

```bash
cp .env.example .env
```

Edit `.env`. At minimum, change:

```bash
JWT_SECRET=<a random string with at least 32 characters>
COOKIE_ENCRYPTION_KEY=<another random string with at least 32 characters>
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

Docker Compose overrides `DATABASE_URL` and `REDIS_URL` inside containers and uses the bundled `postgres` and `redis` services by default.

If you deploy with public domains, set these values before building:

```bash
NEXT_PUBLIC_API_BASE_URL=https://api.example.com
APP_BASE_URL=https://api.example.com
WEB_BASE_URL=https://checkin.example.com
CORS_ORIGIN=https://checkin.example.com
```

`NEXT_PUBLIC_API_BASE_URL` is baked into the frontend build. Rebuild the image after changing it.

### 2. Start

```bash
docker compose up -d --build
```

Check services:

```bash
docker compose ps
docker compose logs -f api worker scheduler web
```

Open:

- API: `http://localhost:3000`
- Web: `http://localhost:3001`

### 3. Stop

```bash
docker compose down
```

This keeps PostgreSQL and Redis volumes. To remove data as well:

```bash
docker compose down -v
```

### 4. Update

```bash
git pull
docker compose up -d --build
```

The `migrate` service runs database migrations before the app services start.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime environment. Use `production` in production. |
| `PORT` | `3000` | API listen port. |
| `APP_BASE_URL` | `http://localhost:3000` | Public API base URL, used in emails and links. |
| `WEB_BASE_URL` | `http://localhost:3001` | Public Web base URL. |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:3000` | API URL used by the frontend. Effective at build time. |
| `CORS_ORIGIN` | `*` | Allowed frontend origin. Use the Web domain in production. |
| `DATABASE_URL` | - | PostgreSQL connection string. |
| `REDIS_URL` | - | Redis connection string. |
| `JWT_SECRET` | - | JWT signing secret, at least 32 characters in production. |
| `COOKIE_ENCRYPTION_KEY` | - | Cookie encryption secret, at least 32 characters in production. |
| `ADMIN_EMAILS` | - | Comma-separated administrator emails. |
| `REQUIRE_EMAIL_VERIFICATION` | `true` | Whether login requires verified email. |
| `MAX_ACCOUNTS_PER_USER` | `500` | Max GLaDOS accounts per user. |
| `GLADOS_TIMEOUT_MS` | `15000` | Timeout for official GLaDOS API requests. |
| `GLADOS_VIP_PLAN_MAP` | `31=Pro` | Mapping from official `vip` value to Plan name. |
| `CHECKIN_START_TIME` | `00:05` | Daily scheduled check-in start time, Beijing time. |
| `CHECKIN_SPREAD_MINUTES` | `0` | Random enqueue delay window in minutes. |
| `CHECKIN_ENQUEUE_BULK_SIZE` | `1000` | Scheduler bulk enqueue size. |
| `WORKER_CONCURRENCY` | `30` | Worker concurrency. |
| `CHECKIN_RATE_LIMIT_MAX` | `10` | Max check-in jobs per rate-limit window. |
| `CHECKIN_RATE_LIMIT_DURATION_MS` | `1000` | Rate-limit window in milliseconds. |
| `CHECKIN_ATTEMPTS` | `3` | Check-in retry attempts. |
| `CHECKIN_RETRY_BACKOFF_MS` | `300000` | Retry backoff base delay. |
| `SUMMARY_SEND_TIME` | `09:00` | Daily summary start time, Beijing time. |
| `SMTP_HOST` | - | SMTP host. Required for production registration codes. |
| `SMTP_PORT` | `587` | SMTP port. |
| `SMTP_SECURE` | `false` | Whether to use SMTPS. |
| `SMTP_USER` | - | SMTP username. |
| `SMTP_PASS` | - | SMTP password. |
| `SMTP_FROM` | `GLaDOS Checkin <no-reply@example.com>` | Email sender. |

## Usage

1. Register and log in to the platform.
2. Log in to the official GLaDOS website.
3. Open browser developer tools, find a request to `glados.cloud`, and copy the Cookie header.
4. Add a GLaDOS account in the platform. The display name is automatically set to the official email.
5. The system checks in automatically every day. You can also manually check in or refresh status from the account list.

## Scheduling and Queue Strategy

The scheduler starts scanning unchecked accounts at `00:05` Beijing time by default and enqueues jobs with Redis/BullMQ.

Default large-scale settings:

- Worker concurrency: `30`
- Global rate limit: `10` check-in jobs per second
- Bulk enqueue size: `1000`
- Duplicate prevention: the same account is queued only once per day; accounts with a successful check-in record today are not checked in again automatically.

Assuming one account takes 2-3 seconds, 10,000 accounts usually finish in roughly 17-30 minutes. Actual duration depends on official API latency, network, and retries.

## API Overview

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

## Test

```bash
bun run test
```

## Publish to GitHub and Gitee

Add two remotes and push:

```bash
git remote add github git@github.com:<owner>/<repo>.git
git remote add gitee git@gitee.com:<owner>/<repo>.git
git push -u github main
git push -u gitee main
```

Replace `main` with your actual default branch if needed.

## Security Notes

- Never commit `.env`, cookies, database backups, or logs containing sensitive data.
- Do not rotate `JWT_SECRET` and `COOKIE_ENCRYPTION_KEY` casually after production use. Changing `COOKIE_ENCRYPTION_KEY` makes existing encrypted cookies undecryptable.
- Expose Web and API only over HTTPS in production.
- Keep PostgreSQL and Redis private.
- Use a dedicated SMTP account or app password.

## Disclaimer

This project only provides self-hosted automation tooling. Users are responsible for all risks and must ensure their usage complies with relevant website terms, account rules, and local laws.

## License

This project is open-sourced under the [MIT License](./LICENSE).

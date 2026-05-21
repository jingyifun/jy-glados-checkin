import 'dotenv/config';
import { createHash } from 'node:crypto';
import { parseMinuteOfDay } from './lib/chinaTime.js';

const nodeEnv = process.env.NODE_ENV ?? 'development';
const isProduction = nodeEnv === 'production';

function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') return '';
  return value;
}

function requiredSecret(name: string, devFallback: string): string {
  const value = env(name, isProduction ? undefined : devFallback);
  if (!value) {
    throw new Error(`${name} is required in production.`);
  }
  if (isProduction && value.length < 32) {
    throw new Error(`${name} must be at least 32 characters in production.`);
  }
  return value;
}

function intEnv(name: string, fallback: number): number {
  const raw = env(name);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) {
    throw new Error(`${name} must be an integer.`);
  }
  return parsed;
}

function boolEnv(name: string, fallback: boolean): boolean {
  const raw = env(name);
  if (!raw) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

function listEnv(name: string): string[] {
  return env(name)
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function vipPlanMapEnv(name: string, fallback: Record<number, string>): Record<number, string> {
  const raw = env(name);
  if (!raw) return fallback;

  const pairs = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const result: Record<number, string> = {};

  for (const pair of pairs) {
    const separator = pair.includes('=') ? '=' : ':';
    const [vipText, ...planParts] = pair.split(separator);
    const vip = Number.parseInt(vipText.trim(), 10);
    const plan = planParts.join(separator).trim();
    if (!Number.isFinite(vip) || !plan) {
      throw new Error(`${name} must use comma-separated vip=plan pairs, for example 31=Pro,99=企业版.`);
    }
    result[vip] = plan;
  }

  return { ...fallback, ...result };
}

function keyFromSecret(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

const checkinStartTime = env('CHECKIN_START_TIME', '00:05');
const summarySendTime = env('SUMMARY_SEND_TIME', '09:00');

export const config = {
  nodeEnv,
  isProduction,
  port: intEnv('PORT', 3000),
  appBaseUrl: env('APP_BASE_URL', 'http://localhost:3000'),
  webBaseUrl: env('WEB_BASE_URL', 'http://localhost:3001'),
  corsOrigin: env('CORS_ORIGIN', '*'),
  databaseUrl: env('DATABASE_URL', 'postgres://postgres:postgres@127.0.0.1:5432/glados_checkin'),
  redisUrl: env('REDIS_URL', 'redis://127.0.0.1:6379'),
  jwtSecret: requiredSecret('JWT_SECRET', 'dev-insecure-jwt-secret-change-me'),
  cookieEncryptionKey: keyFromSecret(
    requiredSecret('COOKIE_ENCRYPTION_KEY', 'dev-insecure-cookie-key-change-me'),
  ),
  adminEmails: listEnv('ADMIN_EMAILS'),
  auth: {
    requireEmailVerification: boolEnv('REQUIRE_EMAIL_VERIFICATION', true),
    bcryptRounds: intEnv('BCRYPT_ROUNDS', 12),
    jwtExpiresIn: env('JWT_EXPIRES_IN', '7d'),
    authRateLimitMax: intEnv('AUTH_RATE_LIMIT_MAX', 20),
    authRateLimitWindow: env('AUTH_RATE_LIMIT_WINDOW', '1 minute'),
    globalRateLimitMax: intEnv('GLOBAL_RATE_LIMIT_MAX', 300),
    globalRateLimitWindow: env('GLOBAL_RATE_LIMIT_WINDOW', '1 minute'),
  },
  limits: {
    maxAccountsPerUser: intEnv('MAX_ACCOUNTS_PER_USER', 500),
  },
  glados: {
    timeoutMs: intEnv('GLADOS_TIMEOUT_MS', 15_000),
    vipPlanMap: vipPlanMapEnv('GLADOS_VIP_PLAN_MAP', {
      1: 'Pro',
      31: 'Pro',
    }),
  },
  scheduler: {
    checkinStartMinute: parseMinuteOfDay(checkinStartTime),
    summarySendMinute: parseMinuteOfDay(summarySendTime),
    spreadMinutes: intEnv('CHECKIN_SPREAD_MINUTES', 0),
    intervalMs: intEnv('SCHEDULER_INTERVAL_MS', 60_000),
    enqueueBulkSize: intEnv('CHECKIN_ENQUEUE_BULK_SIZE', 1_000),
  },
  jobs: {
    workerConcurrency: intEnv('WORKER_CONCURRENCY', 30),
    checkinRateLimitMax: intEnv('CHECKIN_RATE_LIMIT_MAX', 10),
    checkinRateLimitDurationMs: intEnv('CHECKIN_RATE_LIMIT_DURATION_MS', 1_000),
    checkinAttempts: intEnv('CHECKIN_ATTEMPTS', 3),
    retryBackoffMs: intEnv('CHECKIN_RETRY_BACKOFF_MS', 300_000),
  },
  smtp: {
    host: env('SMTP_HOST'),
    port: intEnv('SMTP_PORT', 587),
    secure: boolEnv('SMTP_SECURE', false),
    user: env('SMTP_USER'),
    pass: env('SMTP_PASS'),
    from: env('SMTP_FROM', 'GLaDOS Checkin <no-reply@example.com>'),
  },
};

import { config } from './config.js';
import { query } from './db.js';
import { createRedisConnection, getCheckinQueue } from './queue.js';
import { chinaDateString, chinaMinuteOfDay } from './lib/chinaTime.js';

interface AccountDueRow {
  id: string;
}

interface SummaryDueRow {
  user_id: string;
}

let schedulerRedis: ReturnType<typeof createRedisConnection> | null = null;

function getSchedulerRedis(): ReturnType<typeof createRedisConnection> {
  schedulerRedis ??= createRedisConnection();
  return schedulerRedis;
}

function chunks<T>(items: T[], size: number): T[][] {
  const safeSize = Math.max(1, size);
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += safeSize) {
    result.push(items.slice(index, index + safeSize));
  }
  return result;
}

function randomDelayMs(): number {
  const maxMs = Math.max(0, config.scheduler.spreadMinutes) * 60 * 1000;
  return Math.floor(Math.random() * maxMs);
}

async function reserveDailyCheckinJobs(today: string, accounts: AccountDueRow[]): Promise<AccountDueRow[]> {
  if (!accounts.length) return [];

  const redis = getSchedulerRedis();
  const key = `glados-checkin:scheduled:${today}`;
  const reserved: AccountDueRow[] = [];

  for (const batch of chunks(accounts, config.scheduler.enqueueBulkSize)) {
    const pipeline = redis.pipeline();
    for (const account of batch) {
      pipeline.sadd(key, account.id);
    }

    const results = await pipeline.exec();
    if (!results) {
      throw new Error('Failed to reserve scheduled checkin jobs.');
    }

    results.forEach(([error, reply], index) => {
      if (error) throw error;
      if (reply === 1) {
        reserved.push(batch[index]);
      }
    });
  }

  if (reserved.length) {
    await redis.expire(key, 3 * 24 * 60 * 60);
  }

  return reserved;
}

export async function scheduleOnce(now = new Date()): Promise<{
  checkinsQueued: number;
  summariesQueued: number;
}> {
  const minuteOfDay = chinaMinuteOfDay(now);
  const today = chinaDateString(now);
  const queue = getCheckinQueue();
  let checkinsQueued = 0;
  let summariesQueued = 0;

  if (minuteOfDay >= config.scheduler.checkinStartMinute) {
    const dueAccounts = await query<AccountDueRow>(
      `
        SELECT a.id
        FROM glados_accounts a
        JOIN users u ON u.id = a.user_id
        WHERE
          a.enabled = true
          AND a.deleted_at IS NULL
          AND u.disabled_at IS NULL
          AND NOT EXISTS (
            SELECT 1
            FROM checkin_results r
            WHERE r.account_id = a.id AND r.checkin_day = $1
          )
      `,
      [today],
    );

    const accountsToQueue = await reserveDailyCheckinJobs(today, dueAccounts.rows);

    for (const batch of chunks(accountsToQueue, config.scheduler.enqueueBulkSize)) {
      await queue.addBulk(
        batch.map((account) => ({
          name: 'checkin',
          data: { accountId: account.id, triggerType: 'scheduled' },
          opts: {
            jobId: `checkin:${account.id}:${today}`,
            delay: randomDelayMs(),
            attempts: config.jobs.checkinAttempts,
            backoff: {
              type: 'exponential',
              delay: config.jobs.retryBackoffMs,
            },
          },
        })),
      );
      checkinsQueued += batch.length;
    }
  }

  if (minuteOfDay >= config.scheduler.summarySendMinute) {
    const dueSummaries = await query<SummaryDueRow>(
      `
        SELECT DISTINCT u.id AS user_id
        FROM users u
        JOIN notification_settings ns ON ns.user_id = u.id
        JOIN glados_accounts a ON a.user_id = u.id
        WHERE
          u.disabled_at IS NULL
          AND ns.email_enabled = true
          AND ns.daily_summary_enabled = true
          AND a.deleted_at IS NULL
          AND NOT EXISTS (
            SELECT 1
            FROM daily_email_summaries s
            WHERE s.user_id = u.id AND s.summary_day = $1
          )
      `,
      [today],
    );

    for (const row of dueSummaries.rows) {
      await queue.add(
        'daily-summary',
        { userId: row.user_id, summaryDay: today },
        {
          jobId: `summary:${row.user_id}:${today}`,
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: config.jobs.retryBackoffMs,
          },
        },
      );
      summariesQueued += 1;
    }
  }

  return { checkinsQueued, summariesQueued };
}

async function loop(): Promise<void> {
  try {
    const result = await scheduleOnce();
    if (result.checkinsQueued || result.summariesQueued) {
      console.log('[scheduler]', result);
    }
  } catch (error) {
    console.error('[scheduler] failed', error);
  } finally {
    setTimeout(loop, config.scheduler.intervalMs).unref();
  }
}

if (process.env.NODE_ENV !== 'test') {
  console.log(`[scheduler] started, interval=${config.scheduler.intervalMs}ms`);
  void loop();
}

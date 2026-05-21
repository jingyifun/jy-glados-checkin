import type { Job } from 'bullmq';
import type pg from 'pg';
import { transaction, query } from '../db.js';
import { checkedTodaySql } from '../lib/checkinStatus.js';
import { chinaDateString } from '../lib/chinaTime.js';
import { inferEmailType } from '../lib/emailType.js';
import { decryptText } from '../security/encryption.js';
import { type CheckinJobData, type DailySummaryJobData } from '../types.js';
import { checkinGlados, normalizeGladosError } from './glados.js';
import { sendDailySummaryEmail, sendFailureEmail } from './email.js';

interface AccountRow {
  id: string;
  user_id: string;
  display_name: string;
  encrypted_cookie: string;
  enabled: boolean;
  deleted_at: Date | null;
  user_disabled_at: Date | null;
  recipient_email: string;
  email_enabled: boolean;
  failure_email_enabled: boolean;
}

interface SummaryUserRow {
  id: string;
  recipient_email: string;
  email_enabled: boolean;
  daily_summary_enabled: boolean;
  disabled_at: Date | null;
}

interface LatestResultRow {
  account_name: string;
  status: string;
  message: string;
  left_days: number | null;
  points: number | null;
  last_checkin_reward: number | null;
}

async function getAccount(accountId: string): Promise<AccountRow | null> {
  const result = await query<AccountRow>(
    `
      SELECT
        a.id,
        a.user_id,
        a.display_name,
        a.encrypted_cookie,
        a.enabled,
        a.deleted_at,
        u.disabled_at AS user_disabled_at,
        ns.recipient_email,
        ns.email_enabled,
        ns.failure_email_enabled
      FROM glados_accounts a
      JOIN users u ON u.id = a.user_id
      JOIN notification_settings ns ON ns.user_id = u.id
      WHERE a.id = $1
    `,
    [accountId],
  );

  return result.rows[0] ?? null;
}

async function hasCheckedToday(accountId: string, checkinDay: string): Promise<boolean> {
  const result = await query<{ id: string }>(
    `
      SELECT id
      FROM checkin_results
      WHERE account_id = $1
        AND checkin_day = $2
        AND ${checkedTodaySql('checkin_results')}
      LIMIT 1
    `,
    [accountId, checkinDay],
  );

  return Boolean(result.rowCount);
}

async function insertResult(
  client: pg.PoolClient,
  input: {
    account: AccountRow;
    triggerType: string;
    status: 'success' | 'failed';
    checkinDay: string;
    message: string;
    leftDays: number | null;
    retryable: boolean;
    startedAt: Date;
    finishedAt: Date;
    points: number | null;
    checkinReward: number | null;
    plan: string | number | null;
    vip: number | null;
    gladosEmail: string | null;
    emailType: string | null;
    gladosUserId: string | null;
  },
): Promise<void> {
  await client.query(
    `
      INSERT INTO checkin_results (
        user_id,
        account_id,
        trigger_type,
        status,
        checkin_day,
        message,
        left_days,
        retryable,
        started_at,
        finished_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `,
    [
      input.account.user_id,
      input.account.id,
      input.triggerType,
      input.status,
      input.checkinDay,
      input.message,
      input.leftDays,
      input.retryable,
      input.startedAt,
      input.finishedAt,
    ],
  );

  await client.query(
    `
      UPDATE glados_accounts
      SET
        last_checkin_at = $1,
        last_status = $2,
        last_message = $3,
        left_days = coalesce($4, left_days),
        points = coalesce($5, points),
        last_checkin_reward = coalesce($6, last_checkin_reward),
        plan = coalesce($7, plan),
        vip = coalesce($8, vip),
        glados_email = coalesce($9, glados_email),
        glados_user_id = coalesce($10, glados_user_id),
        email_type = coalesce($11, email_type),
        last_status_checked_at = $1,
        updated_at = now()
      WHERE id = $12
    `,
    [
      input.finishedAt,
      input.status,
      input.message,
      input.leftDays,
      input.points,
      input.checkinReward,
      input.plan,
      input.vip,
      input.gladosEmail,
      input.gladosUserId,
      input.emailType,
      input.account.id,
    ],
  );
}

export async function handleCheckinJob(job: Job<CheckinJobData>): Promise<Record<string, unknown>> {
  const account = await getAccount(job.data.accountId);
  if (!account || account.deleted_at || !account.enabled || account.user_disabled_at) {
    return { skipped: true };
  }

  const startedAt = new Date();
  const checkinDay = chinaDateString(startedAt);

  if (await hasCheckedToday(account.id, checkinDay)) {
    return {
      skipped: true,
      reason: 'already-checked-today',
      accountId: account.id,
      checkinDay,
    };
  }

  try {
    const cookie = decryptText(account.encrypted_cookie);
    const result = await checkinGlados(cookie, checkinDay);
    const finishedAt = new Date();

    await transaction(async (client) => {
      await insertResult(client, {
        account,
        triggerType: job.data.triggerType,
        status: 'success',
        checkinDay,
        message: result.message,
        leftDays: result.leftDays,
        retryable: false,
        startedAt,
        finishedAt,
        points: result.points,
        checkinReward: result.checkinReward,
        plan: result.status.plan,
        vip: result.status.vip,
        gladosEmail: result.status.email,
        emailType: result.status.email ? inferEmailType(result.status.email) : null,
        gladosUserId: result.status.userId,
      });
    });

    return { status: 'success', accountId: account.id };
  } catch (error) {
    const normalized = normalizeGladosError(error);
    const maxAttempts = Number(job.opts.attempts ?? 1);
    const currentAttempt = job.attemptsMade + 1;

    if (normalized.retryable && currentAttempt < maxAttempts) {
      throw error;
    }

    const finishedAt = new Date();
    await transaction(async (client) => {
      await insertResult(client, {
        account,
        triggerType: job.data.triggerType,
        status: 'failed',
        checkinDay,
        message: normalized.message,
        leftDays: normalized.leftDays,
        retryable: normalized.retryable,
        startedAt,
        finishedAt,
        points: normalized.points,
        checkinReward: normalized.checkinReward,
        plan: normalized.status?.plan ?? null,
        vip: normalized.status?.vip ?? null,
        gladosEmail: normalized.status?.email ?? null,
        emailType: normalized.status?.email ? inferEmailType(normalized.status.email) : null,
        gladosUserId: normalized.status?.userId ?? null,
      });
    });

    if (account.email_enabled && account.failure_email_enabled && account.recipient_email) {
      await sendFailureEmail({
        to: account.recipient_email,
        accountName: account.display_name,
        message: normalized.message,
      });
    }

    return { status: 'failed', accountId: account.id, retryable: normalized.retryable };
  }
}

async function getSummaryUser(userId: string): Promise<SummaryUserRow | null> {
  const result = await query<SummaryUserRow>(
    `
      SELECT
        u.id,
        u.disabled_at,
        ns.recipient_email,
        ns.email_enabled,
        ns.daily_summary_enabled
      FROM users u
      JOIN notification_settings ns ON ns.user_id = u.id
      WHERE u.id = $1
    `,
    [userId],
  );

  return result.rows[0] ?? null;
}

export async function handleDailySummaryJob(
  job: Job<DailySummaryJobData>,
): Promise<Record<string, unknown>> {
  const user = await getSummaryUser(job.data.userId);
  if (!user || user.disabled_at || !user.email_enabled || !user.daily_summary_enabled) {
    return { skipped: true };
  }

  const existing = await query<{ id: string }>(
    'SELECT id FROM daily_email_summaries WHERE user_id = $1 AND summary_day = $2',
    [job.data.userId, job.data.summaryDay],
  );
  if (existing.rowCount) {
    return { skipped: true, reason: 'already-sent' };
  }

  const rowsResult = await query<LatestResultRow>(
    `
      SELECT DISTINCT ON (r.account_id)
        a.display_name AS account_name,
        r.status,
        r.message,
        r.left_days
      FROM checkin_results r
      JOIN glados_accounts a ON a.id = r.account_id
      WHERE r.user_id = $1 AND r.checkin_day = $2
      ORDER BY r.account_id, r.created_at DESC
    `,
    [job.data.userId, job.data.summaryDay],
  );

  if (!rowsResult.rowCount) {
    return { skipped: true, reason: 'no-results' };
  }

  const rows = rowsResult.rows.map((row) => ({
    accountName: row.account_name,
    status: row.status,
    message: row.message,
    leftDays: row.left_days === null ? null : Number(row.left_days),
  }));
  const successCount = rows.filter((row) => row.status === 'success').length;
  const failureCount = rows.filter((row) => row.status === 'failed').length;

  await sendDailySummaryEmail({
    to: user.recipient_email,
    summaryDay: job.data.summaryDay,
    successCount,
    failureCount,
    rows,
  });

  await query(
    `
      INSERT INTO daily_email_summaries (user_id, summary_day, success_count, failure_count)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (user_id, summary_day) DO NOTHING
    `,
    [job.data.userId, job.data.summaryDay, successCount, failureCount],
  );

  return { sent: true, successCount, failureCount };
}

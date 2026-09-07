import type { FastifyPluginAsync } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { config } from '../config.js';
import { query, transaction } from '../db.js';
import { alreadyCheckedMessageSql, checkedTodaySql } from '../lib/checkinStatus.js';
import { chinaDateString } from '../lib/chinaTime.js';
import { inferEmailType } from '../lib/emailType.js';
import { currentUser, requireAuth } from '../http/auth.js';
import { decryptText, encryptText } from '../security/encryption.js';
import { validateGladosCookie } from '../services/cookie.js';
import {
  checkinGlados,
  fetchGladosCodes,
  fetchGladosStatusWithPoints,
  type GladosStatus,
  normalizeGladosError,
} from '../services/glados.js';

const createAccountSchema = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  remark: z.string().trim().max(500).optional(),
  cookie: z.string().trim().min(20).max(8000),
  enabled: z.boolean().optional().default(true),
});

const updateAccountSchema = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  remark: z.string().trim().max(500).nullable().optional(),
  cookie: z.string().trim().min(20).max(8000).optional(),
  enabled: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: '至少需要修改一个字段。',
});

const listAccountsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(10),
  search: z.string().trim().max(200).optional().default(''),
  emailType: z.string().trim().max(80).optional().default('all'),
  enabled: z.enum(['all', 'enabled', 'disabled']).optional().default('all'),
  todayStatus: z.enum(['all', 'checked', 'failed', 'not_checked']).optional().default('all'),
  sort: z.enum([
    'memberDays',
    'points',
    'displayName',
    'enabled',
    'todayStatus',
    'plan',
    'emailType',
    'todayCheckinAt',
    'lastCheckinAt',
    'createdAt',
  ]).optional().default('memberDays'),
  order: z.enum(['asc', 'desc']).optional().default('asc'),
});

interface AccountRow {
  id: string;
  user_id?: string;
  display_name: string;
  remark: string | null;
  encrypted_cookie?: string;
  enabled: boolean;
  last_checkin_at: Date | null;
  last_status: string | null;
  last_message: string | null;
  left_days: string | number | null;
  points: string | number | null;
  last_checkin_reward: string | number | null;
  plan: string | null;
  vip: number | null;
  glados_email: string | null;
  email_type: string | null;
  glados_user_id: string | null;
  last_status_checked_at: Date | null;
  today_status: string | null;
  today_message: string | null;
  today_checked_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface DuplicateAccountRow {
  id: string;
  display_name: string;
  glados_email: string | null;
  glados_user_id: string | null;
}

interface DuplicateLookup {
  sql: string;
  values: unknown[];
}

interface EmailTypeStatRow {
  email_type: string | null;
  total: string;
  enabled_count: string;
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === '23505');
}

function publicPlan(row: AccountRow): string | number | null {
  const vip = row.vip === null ? null : Number(row.vip);
  if (vip !== null && Number.isFinite(vip)) {
    const mapped = config.glados.vipPlanMap[vip];
    if (mapped) return mapped;
    if (vip <= 0) return '基础版';

    const cached = row.plan?.trim();
    if (cached && cached !== `VIP ${vip}` && cached !== String(vip)) {
      return cached;
    }
    return vip;
  }

  if (row.plan === null) return null;
  const numericPlan = Number(row.plan);
  return Number.isFinite(numericPlan) ? numericPlan : row.plan;
}

function publicAccount(row: AccountRow) {
  const todayCheckinStatus = row.today_status === 'success'
    ? 'checked'
    : row.today_status === 'failed'
      ? 'failed'
      : 'not_checked';
  return {
    id: row.id,
    displayName: row.display_name,
    remark: row.remark,
    enabled: row.enabled,
    lastCheckinAt: row.last_checkin_at,
    lastStatus: row.last_status,
    lastMessage: row.last_message,
    leftDays: row.left_days === null ? null : Number(row.left_days),
    memberDays: row.left_days === null ? null : Number(row.left_days),
    plan: publicPlan(row),
    vip: row.vip,
    points: row.points === null ? null : Number(row.points),
    lastCheckinReward: row.last_checkin_reward === null ? null : Number(row.last_checkin_reward),
    gladosEmail: row.glados_email,
    emailType: row.email_type || inferEmailType(row.glados_email || row.display_name),
    gladosUserId: row.glados_user_id,
    lastStatusCheckedAt: row.last_status_checked_at,
    todayCheckinStatus,
    todayCheckinMessage: row.today_message,
    todayCheckinAt: row.today_checked_at,
    canCheckin: row.enabled && todayCheckinStatus !== 'checked',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function publicEmailTypeStat(row: EmailTypeStatRow) {
  return {
    emailType: row.email_type || 'unknown',
    total: Number(row.total),
    enabledCount: Number(row.enabled_count),
  };
}

function accountFrom(today: string): string {
  const checkedToday = checkedTodaySql('r');
  const alreadyChecked = alreadyCheckedMessageSql('r');
  return `
    FROM glados_accounts a
    LEFT JOIN LATERAL (
      SELECT
        CASE
          WHEN count(*) FILTER (WHERE ${checkedToday}) > 0 THEN 'success'
          WHEN count(*) FILTER (WHERE r.status = 'failed') > 0 THEN 'failed'
          ELSE NULL
        END AS status,
        COALESCE(
          (array_agg(r.message ORDER BY r.created_at DESC) FILTER (WHERE r.status = 'success'))[1],
          (array_agg(r.message ORDER BY r.created_at DESC) FILTER (WHERE ${alreadyChecked}))[1],
          (array_agg(r.message ORDER BY r.created_at DESC))[1]
        ) AS message,
        COALESCE(
          max(r.created_at) FILTER (WHERE r.status = 'success'),
          max(r.created_at) FILTER (WHERE ${alreadyChecked}),
          max(r.created_at)
        ) AS created_at
      FROM checkin_results r
      WHERE r.account_id = a.id AND r.checkin_day = '${today}'
    ) today ON true
  `;
}

function accountSelect(today: string): string {
  return `
    SELECT
      a.id,
      a.user_id,
      a.display_name,
      a.remark,
      a.encrypted_cookie,
      a.enabled,
      a.last_checkin_at,
      a.last_status,
      a.last_message,
      a.left_days,
      a.points,
      a.last_checkin_reward,
      a.plan,
      a.vip,
      a.glados_email,
      a.email_type,
      a.glados_user_id,
      a.last_status_checked_at,
      today.status AS today_status,
      today.message AS today_message,
      today.created_at AS today_checked_at,
      a.created_at,
      a.updated_at
    ${accountFrom(today)}
  `;
}

type ListAccountsQuery = z.infer<typeof listAccountsQuerySchema>;

function accountOrderBy(input: ListAccountsQuery): string {
  const direction = input.order === 'desc' ? 'DESC' : 'ASC';
  const sortMap: Record<ListAccountsQuery['sort'], string> = {
    memberDays: `a.left_days ${direction} NULLS LAST`,
    points: `a.points ${direction} NULLS LAST`,
    displayName: `lower(a.display_name) ${direction}`,
    enabled: `a.enabled ${direction}`,
    emailType: `a.email_type ${direction} NULLS LAST`,
    todayStatus: `
      CASE today.status
        WHEN 'success' THEN 1
        WHEN 'failed' THEN 2
        ELSE 3
      END ${direction}
    `,
    plan: `a.plan ${direction} NULLS LAST`,
    todayCheckinAt: `today.created_at ${direction} NULLS LAST`,
    lastCheckinAt: `a.last_checkin_at ${direction} NULLS LAST`,
    createdAt: `a.created_at ${direction}`,
  };

  return `${sortMap[input.sort]}, a.created_at DESC, a.id DESC`;
}

function accountFilters(input: ListAccountsQuery, userId: string) {
  const values: unknown[] = [userId];
  const conditions = ['a.user_id = $1', 'a.deleted_at IS NULL'];

  if (input.search) {
    values.push(`%${input.search}%`);
    conditions.push(`(
      a.display_name ILIKE $${values.length}
      OR a.remark ILIKE $${values.length}
      OR a.glados_email ILIKE $${values.length}
      OR a.email_type ILIKE $${values.length}
      OR a.plan ILIKE $${values.length}
    )`);
  }

  if (input.emailType && input.emailType !== 'all') {
    values.push(input.emailType);
    conditions.push(`coalesce(nullif(a.email_type, ''), 'unknown') = $${values.length}`);
  }

  if (input.enabled === 'enabled') {
    conditions.push('a.enabled = true');
  } else if (input.enabled === 'disabled') {
    conditions.push('a.enabled = false');
  }

  if (input.todayStatus === 'checked') {
    conditions.push("today.status = 'success'");
  } else if (input.todayStatus === 'failed') {
    conditions.push("today.status = 'failed'");
  } else if (input.todayStatus === 'not_checked') {
    conditions.push('today.status IS NULL');
  }

  return { whereSql: conditions.join('\n        AND '), values };
}

async function findOwnAccount(
  accountId: string,
  userId: string,
  today = chinaDateString(),
): Promise<AccountRow | null> {
  const result = await query<AccountRow>(
    `
      ${accountSelect(today)}
      WHERE a.id = $1 AND a.user_id = $2 AND a.deleted_at IS NULL
    `,
    [accountId, userId],
  );

  return result.rows[0] ?? null;
}

async function updateOfficialStatus(accountId: string, cookie: string) {
  const status = await fetchGladosStatusWithPoints(cookie);
  const emailType = status.email ? inferEmailType(status.email) : null;
  await query(
    `
      UPDATE glados_accounts
      SET
        left_days = $1,
        plan = $2,
        vip = $3,
        glados_email = $4,
        glados_user_id = $5,
        email_type = coalesce($6, email_type),
        points = coalesce($7, points),
        last_status_checked_at = now(),
        updated_at = now()
      WHERE id = $8
    `,
    [status.leftDays, status.plan, status.vip, status.email, status.userId, emailType, status.points, accountId],
  );
  return status;
}

async function findDuplicateGladosAccount(
  userId: string,
  status: GladosStatus,
  excludeAccountId?: string,
): Promise<DuplicateAccountRow | null> {
  const lookup = buildDuplicateLookup(userId, status, excludeAccountId);
  if (!lookup) return null;

  const result = await query<DuplicateAccountRow>(lookup.sql, lookup.values);
  return result.rows[0] ?? null;
}

function buildDuplicateLookup(
  userId: string,
  status: GladosStatus,
  excludeAccountId?: string,
): DuplicateLookup | null {
  const conditions: string[] = [];
  const values: unknown[] = [userId];

  if (status.userId) {
    values.push(status.userId);
    conditions.push(`glados_user_id = $${values.length}`);
  }
  if (status.email) {
    values.push(status.email);
    conditions.push(`lower(glados_email) = lower($${values.length})`);
  }
  if (!conditions.length) return null;

  let excludeSql = '';
  if (excludeAccountId) {
    values.push(excludeAccountId);
    excludeSql = `AND id <> $${values.length}`;
  }

  return {
    sql: `
      SELECT id, display_name, glados_email, glados_user_id
      FROM glados_accounts
      WHERE user_id = $1
        AND deleted_at IS NULL
        AND (${conditions.join(' OR ')})
        ${excludeSql}
      LIMIT 1
    `,
    values,
  };
}

async function findDuplicateGladosAccountWithClient(
  client: Pick<pg.PoolClient, 'query'>,
  userId: string,
  status: GladosStatus,
  excludeAccountId?: string,
): Promise<DuplicateAccountRow | null> {
  const lookup = buildDuplicateLookup(userId, status, excludeAccountId);
  if (!lookup) return null;

  const result = await client.query<DuplicateAccountRow>(lookup.sql, lookup.values);
  return result.rows[0] ?? null;
}

function duplicateAccountError(account: DuplicateAccountRow | null): string {
  const name = account?.glados_email || account?.display_name;
  return name ? `该 GLaDOS 账号已添加：${name}` : '该 GLaDOS 账号已添加。';
}

class DuplicateGladosAccountError extends Error {
  account: DuplicateAccountRow | null;

  constructor(account: DuplicateAccountRow | null) {
    super(duplicateAccountError(account));
    this.name = 'DuplicateGladosAccountError';
    this.account = account;
  }
}

async function lockGladosIdentity(
  client: Pick<pg.PoolClient, 'query'>,
  userId: string,
  status: GladosStatus,
): Promise<void> {
  const identity = status.userId
    ? `user-id:${status.userId}`
    : status.email
      ? `email:${status.email.toLowerCase()}`
      : null;
  if (!identity) return;

  await client.query(
    'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
    [`glados-account:${userId}:${identity}`],
  );
}

async function hasCheckedToday(accountId: string, today: string): Promise<boolean> {
  const result = await query<{ id: string }>(
    `
      SELECT id
      FROM checkin_results
      WHERE account_id = $1 AND checkin_day = $2 AND ${checkedTodaySql('checkin_results')}
      LIMIT 1
    `,
    [accountId, today],
  );
  return Boolean(result.rowCount);
}

export const accountRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/glados-accounts', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = listAccountsQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: '查询参数无效。' });
    }

    const user = currentUser(request);
    const today = chinaDateString();
    const { whereSql, values } = accountFilters(parsed.data, user.sub);
    const page = parsed.data.page;
    const pageSize = parsed.data.pageSize;
    const offset = (page - 1) * pageSize;

    const countResult = await query<{ count: string }>(
      `
        SELECT count(*) AS count
        ${accountFrom(today)}
        WHERE ${whereSql}
      `,
      values,
    );

    const listValues = [...values, pageSize, offset];
    const result = await query<AccountRow>(
      `
        ${accountSelect(today)}
        WHERE ${whereSql}
        ORDER BY ${accountOrderBy(parsed.data)}
        LIMIT $${listValues.length - 1} OFFSET $${listValues.length}
      `,
      listValues,
    );
    const emailTypeStats = await query<EmailTypeStatRow>(
      `
        SELECT
          coalesce(nullif(email_type, ''), 'unknown') AS email_type,
          count(*) AS total,
          count(*) FILTER (WHERE enabled = true) AS enabled_count
        FROM glados_accounts
        WHERE user_id = $1 AND deleted_at IS NULL
        GROUP BY 1
        ORDER BY count(*) DESC, email_type ASC
      `,
      [user.sub],
    );

    const total = Number(countResult.rows[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return {
      today,
      accounts: result.rows.map(publicAccount),
      emailTypeStats: emailTypeStats.rows.map(publicEmailTypeStat),
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
        hasPrev: page > 1,
        hasNext: page < totalPages,
      },
      filters: {
        search: parsed.data.search,
        emailType: parsed.data.emailType,
        enabled: parsed.data.enabled,
        todayStatus: parsed.data.todayStatus,
      },
      sorting: {
        sort: parsed.data.sort,
        order: parsed.data.order,
      },
    };
  });

  fastify.post('/glados-accounts', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = createAccountSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const user = currentUser(request);
    const count = await query<{ count: string }>(
      'SELECT count(*) FROM glados_accounts WHERE user_id = $1 AND deleted_at IS NULL',
      [user.sub],
    );
    if (Number(count.rows[0]?.count ?? 0) >= config.limits.maxAccountsPerUser) {
      return reply.code(409).send({ error: '账号数量已达到上限。' });
    }

    const cookie = validateGladosCookie(parsed.data.cookie);
    if (!cookie.ok) {
      return reply.code(400).send({ error: cookie.error, cookieNames: cookie.names });
    }

    let status;
    try {
      status = await fetchGladosStatusWithPoints(cookie.normalized);
    } catch (error) {
      const normalized = normalizeGladosError(error);
      return reply.code(400).send({ error: normalized.message });
    }

    const duplicate = await findDuplicateGladosAccount(user.sub, status);
    if (duplicate) {
      return reply.code(409).send({ error: duplicateAccountError(duplicate) });
    }

    const displayName = status.email || parsed.data.displayName || (status.userId ? `GLaDOS ${status.userId}` : 'GLaDOS 账号');
    const today = chinaDateString();
    let inserted;
    try {
      inserted = await transaction(async (client) => {
        await lockGladosIdentity(client, user.sub, status);
        const lockedDuplicate = await findDuplicateGladosAccountWithClient(client, user.sub, status);
        if (lockedDuplicate) {
          throw new DuplicateGladosAccountError(lockedDuplicate);
        }

        return client.query<{ id: string }>(
          `
          INSERT INTO glados_accounts (
            user_id,
            display_name,
            remark,
            encrypted_cookie,
            enabled,
            left_days,
            points,
              plan,
              vip,
              glados_email,
              email_type,
            glados_user_id,
            last_status_checked_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
          RETURNING id
        `,
        [
          user.sub,
          displayName,
          parsed.data.remark || null,
          encryptText(cookie.normalized),
          parsed.data.enabled,
          status.leftDays,
            status.points,
            status.plan,
            status.vip,
            status.email,
            inferEmailType(status.email || displayName),
            status.userId,
          ],
        );
      });
    } catch (error) {
      if (error instanceof DuplicateGladosAccountError) {
        return reply.code(409).send({ error: error.message });
      }
      if (isUniqueViolation(error)) {
        return reply.code(409).send({ error: duplicateAccountError(null) });
      }
      throw error;
    }

    const account = await findOwnAccount(inserted.rows[0].id, user.sub, today);

    return reply.code(201).send({ account: publicAccount(account!) });
  });

  fastify.patch('/glados-accounts/:id', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    const parsed = updateAccountSchema.safeParse(request.body);
    if (!params.success || !parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const user = currentUser(request);
    const account = await findOwnAccount(params.data.id, user.sub);
    if (!account) {
      return reply.code(404).send({ error: '账号不存在。' });
    }

    const assignments: string[] = [];
    const values: unknown[] = [];
    let validatedStatus: GladosStatus | null = null;
    if (parsed.data.displayName !== undefined) {
      values.push(parsed.data.displayName);
      assignments.push(`display_name = $${values.length}`);
    }
    if (parsed.data.remark !== undefined) {
      values.push(parsed.data.remark || null);
      assignments.push(`remark = $${values.length}`);
    }
    if (parsed.data.cookie !== undefined) {
      const cookie = validateGladosCookie(parsed.data.cookie);
      if (!cookie.ok) {
        return reply.code(400).send({ error: cookie.error, cookieNames: cookie.names });
      }
      try {
        validatedStatus = await fetchGladosStatusWithPoints(cookie.normalized);
      } catch (error) {
        const normalized = normalizeGladosError(error);
        return reply.code(400).send({ error: normalized.message });
      }
      const duplicate = await findDuplicateGladosAccount(user.sub, validatedStatus, params.data.id);
      if (duplicate) {
        return reply.code(409).send({ error: duplicateAccountError(duplicate) });
      }

      values.push(encryptText(cookie.normalized));
      assignments.push(`encrypted_cookie = $${values.length}`);
      values.push(validatedStatus.leftDays);
      assignments.push(`left_days = $${values.length}`);
      values.push(validatedStatus.points);
      assignments.push(`points = coalesce($${values.length}, points)`);
      values.push(validatedStatus.plan);
      assignments.push(`plan = $${values.length}`);
      values.push(validatedStatus.vip);
      assignments.push(`vip = $${values.length}`);
      values.push(validatedStatus.email);
      assignments.push(`glados_email = $${values.length}`);
      values.push(validatedStatus.email ? inferEmailType(validatedStatus.email) : null);
      assignments.push(`email_type = coalesce($${values.length}, email_type)`);
      values.push(validatedStatus.userId);
      assignments.push(`glados_user_id = $${values.length}`);
      assignments.push('last_status_checked_at = now()');
    }
    if (parsed.data.enabled !== undefined) {
      values.push(parsed.data.enabled);
      assignments.push(`enabled = $${values.length}`);
    }

    values.push(params.data.id, user.sub);
    let result;
    try {
      const updateSql = `
        UPDATE glados_accounts
        SET ${assignments.join(', ')}, updated_at = now()
        WHERE id = $${values.length - 1} AND user_id = $${values.length} AND deleted_at IS NULL
        RETURNING id
      `;
      if (validatedStatus) {
        result = await transaction(async (client) => {
          await lockGladosIdentity(client, user.sub, validatedStatus);
          const lockedDuplicate = await findDuplicateGladosAccountWithClient(
            client,
            user.sub,
            validatedStatus,
            params.data.id,
          );
          if (lockedDuplicate) {
            throw new DuplicateGladosAccountError(lockedDuplicate);
          }

          return client.query<{ id: string }>(updateSql, values);
        });
      } else {
        result = await query<{ id: string }>(updateSql, values);
      }
    } catch (error) {
      if (error instanceof DuplicateGladosAccountError) {
        return reply.code(409).send({ error: error.message });
      }
      if (isUniqueViolation(error)) {
        return reply.code(409).send({ error: duplicateAccountError(null) });
      }
      throw error;
    }
    if (!result.rowCount) {
      return reply.code(404).send({ error: '账号不存在。' });
    }
    const updated = await findOwnAccount(result.rows[0].id, user.sub);
    if (!updated) {
      return reply.code(404).send({ error: '账号不存在。' });
    }

    const message = parsed.data.enabled === undefined
      ? '账号已更新。'
      : parsed.data.enabled
        ? '账号已启用。'
        : '账号已停用。';

    return { ok: true, message, account: publicAccount(updated) };
  });

  fastify.delete('/glados-accounts/:id', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: '账号 ID 无效。' });
    }

    const user = currentUser(request);
    const result = await query<{ id: string }>(
      `
        UPDATE glados_accounts
        SET deleted_at = now(), enabled = false, updated_at = now()
        WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
        RETURNING id
      `,
      [params.data.id, user.sub],
    );

    if (!result.rowCount) {
      return reply.code(404).send({ error: '账号不存在。' });
    }

    return reply.code(204).send();
  });

  fastify.get('/glados-accounts/:id/codes', { preHandler: requireAuth }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: '账号 ID 无效。' });
    }

    const account = await findOwnAccount(params.data.id, currentUser(request).sub);
    if (!account) {
      return reply.code(404).send({ error: '账号不存在。' });
    }

    try {
      const codes = await fetchGladosCodes(decryptText(account.encrypted_cookie!));
      return { codes };
    } catch (error) {
      const normalized = normalizeGladosError(error);
      return reply.code(normalized.retryable ? 502 : 400).send({ error: normalized.message });
    }
  });

  fastify.post('/glados-accounts/:id/status', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: '账号 ID 无效。' });
    }

    const user = currentUser(request);
    const account = await findOwnAccount(params.data.id, user.sub);
    if (!account) {
      return reply.code(404).send({ error: '账号不存在。' });
    }

    try {
      const cookie = decryptText(account.encrypted_cookie!);
      await updateOfficialStatus(account.id, cookie);
      const updated = await findOwnAccount(account.id, user.sub);
      return { account: publicAccount(updated!) };
    } catch (error) {
      const normalized = normalizeGladosError(error);
      return reply.code(400).send({ error: normalized.message });
    }
  });

  fastify.post('/glados-accounts/:id/checkin', { preHandler: requireAuth }, async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: '账号 ID 无效。' });
    }

    const user = currentUser(request);
    const today = chinaDateString();
    const account = await findOwnAccount(params.data.id, user.sub, today);
    if (!account) {
      return reply.code(404).send({ error: '账号不存在。' });
    }
    if (!account.enabled) {
      return reply.code(409).send({ error: '账号已停用。' });
    }

    const cookie = decryptText(account.encrypted_cookie!);
    try {
      await updateOfficialStatus(account.id, cookie);
    } catch (error) {
      const normalized = normalizeGladosError(error);
      return reply.code(400).send({ error: normalized.message });
    }

    if (await hasCheckedToday(account.id, today)) {
      const updated = await findOwnAccount(account.id, user.sub, today);
      return reply.send({
        alreadyChecked: true,
        message: '今天已经签到过了。',
        account: publicAccount(updated!),
      });
    }

    const startedAt = new Date();
    try {
      const result = await checkinGlados(cookie, today);
      const finishedAt = new Date();
      await transaction(async (client) => {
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
            VALUES ($1, $2, 'manual', 'success', $3, $4, $5, false, $6, $7)
          `,
          [
            user.sub,
            account.id,
            today,
            result.message,
            result.leftDays,
            startedAt,
            finishedAt,
          ],
        );
        await client.query(
          `
            UPDATE glados_accounts
            SET
              last_checkin_at = $1,
              last_status = 'success',
              last_message = $2,
              left_days = $3,
              points = coalesce($4, points),
              last_checkin_reward = coalesce($5, last_checkin_reward),
              plan = coalesce($6, plan),
              vip = coalesce($7, vip),
              glados_email = coalesce($8, glados_email),
              glados_user_id = coalesce($9, glados_user_id),
              email_type = coalesce($10, email_type),
              last_status_checked_at = $1,
              updated_at = now()
            WHERE id = $11
          `,
          [
            finishedAt,
            result.message,
            result.leftDays,
            result.points,
            result.checkinReward,
            result.status.plan,
            result.status.vip,
            result.status.email,
            result.status.userId,
            result.status.email ? inferEmailType(result.status.email) : null,
            account.id,
          ],
        );
      });
      const updated = await findOwnAccount(account.id, user.sub, today);
      return {
        checked: true,
        alreadyChecked: result.alreadyChecked,
        message: result.alreadyChecked ? '今天已经签到过了。' : '签到成功。',
        account: publicAccount(updated!),
      };
    } catch (error) {
      const normalized = normalizeGladosError(error);
      const finishedAt = new Date();
      await transaction(async (client) => {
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
            VALUES ($1, $2, 'manual', 'failed', $3, $4, NULL, $5, $6, $7)
          `,
          [
            user.sub,
            account.id,
            today,
            normalized.message,
            normalized.retryable,
            startedAt,
            finishedAt,
          ],
        );
        await client.query(
          `
            UPDATE glados_accounts
            SET
              last_checkin_at = $1,
              last_status = 'failed',
              last_message = $2,
              left_days = coalesce($3, left_days),
              points = coalesce($4, points),
              last_checkin_reward = coalesce($5, last_checkin_reward),
              plan = coalesce($6, plan),
              vip = coalesce($7, vip),
              glados_email = coalesce($8, glados_email),
              glados_user_id = coalesce($9, glados_user_id),
              email_type = coalesce($10, email_type),
              last_status_checked_at = $1,
              updated_at = now()
            WHERE id = $11
          `,
          [
            finishedAt,
            normalized.message,
            normalized.leftDays,
            normalized.points,
            normalized.checkinReward,
            normalized.status?.plan ?? null,
            normalized.status?.vip ?? null,
            normalized.status?.email ?? null,
            normalized.status?.userId ?? null,
            normalized.status?.email ? inferEmailType(normalized.status.email) : null,
            account.id,
          ],
        );
      });

      return reply.code(400).send({ error: normalized.message });
    }
  });
};

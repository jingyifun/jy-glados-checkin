import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAdmin } from '../http/auth.js';

interface OverviewRow {
  users: string;
  glados_accounts: string;
  enabled_accounts: string;
  checkins_today: string;
  failures_today: string;
}

interface AdminUserRow {
  id: string;
  email: string;
  role: string;
  email_verified_at: Date | null;
  disabled_at: Date | null;
  account_count: string;
  created_at: Date;
}

const listUsersSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

const updateUserSchema = z.object({
  disabled: z.boolean().optional(),
  role: z.enum(['user', 'admin']).optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: '至少需要修改一个字段。',
});

export const adminRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/admin/overview', { preHandler: requireAdmin }, async () => {
    const result = await query<OverviewRow>(
      `
        SELECT
          (SELECT count(*) FROM users) AS users,
          (SELECT count(*) FROM glados_accounts WHERE deleted_at IS NULL) AS glados_accounts,
          (SELECT count(*) FROM glados_accounts WHERE enabled = true AND deleted_at IS NULL) AS enabled_accounts,
          (SELECT count(*) FROM checkin_results WHERE checkin_day = ((now() AT TIME ZONE 'Asia/Shanghai')::date)) AS checkins_today,
          (SELECT count(*) FROM checkin_results WHERE checkin_day = ((now() AT TIME ZONE 'Asia/Shanghai')::date) AND status = 'failed') AS failures_today
      `,
    );
    const row = result.rows[0];
    return {
      users: Number(row.users),
      gladosAccounts: Number(row.glados_accounts),
      enabledAccounts: Number(row.enabled_accounts),
      checkinsToday: Number(row.checkins_today),
      failuresToday: Number(row.failures_today),
    };
  });

  fastify.get('/admin/users', { preHandler: requireAdmin }, async (request, reply) => {
    const parsed = listUsersSchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: '查询参数无效。' });
    }

    const result = await query<AdminUserRow>(
      `
        SELECT
          u.id,
          u.email,
          u.role,
          u.email_verified_at,
          u.disabled_at,
          u.created_at,
          count(a.id) FILTER (WHERE a.deleted_at IS NULL) AS account_count
        FROM users u
        LEFT JOIN glados_accounts a ON a.user_id = u.id
        GROUP BY u.id
        ORDER BY u.created_at DESC
        LIMIT $1 OFFSET $2
      `,
      [parsed.data.limit, parsed.data.offset],
    );

    return {
      users: result.rows.map((row) => ({
        id: row.id,
        email: row.email,
        role: row.role,
        emailVerified: Boolean(row.email_verified_at),
        disabled: Boolean(row.disabled_at),
        accountCount: Number(row.account_count),
        createdAt: row.created_at,
      })),
    };
  });

  fastify.patch('/admin/users/:id', { preHandler: requireAdmin }, async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    const parsed = updateUserSchema.safeParse(request.body);
    if (!params.success || !parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const assignments: string[] = [];
    const values: unknown[] = [];
    if (parsed.data.disabled !== undefined) {
      assignments.push(`disabled_at = ${parsed.data.disabled ? 'coalesce(disabled_at, now())' : 'NULL'}`);
    }
    if (parsed.data.role !== undefined) {
      values.push(parsed.data.role);
      assignments.push(`role = $${values.length}`);
    }
    values.push(params.data.id);

    const result = await query<{ id: string }>(
      `
        UPDATE users
        SET ${assignments.join(', ')}, updated_at = now()
        WHERE id = $${values.length}
        RETURNING id
      `,
      values,
    );

    if (!result.rowCount) {
      return reply.code(404).send({ error: '用户不存在。' });
    }

    return { ok: true };
  });

  fastify.get('/admin/checkin-stats', { preHandler: requireAdmin }, async () => {
    const result = await query<{
      checkin_day: string;
      status: string;
      count: string;
    }>(
      `
        SELECT checkin_day::text, status, count(*) AS count
        FROM checkin_results
        WHERE checkin_day >= ((now() AT TIME ZONE 'Asia/Shanghai')::date - interval '14 days')
        GROUP BY checkin_day, status
        ORDER BY checkin_day DESC, status
      `,
    );

    return {
      stats: result.rows.map((row) => ({
        day: row.checkin_day,
        status: row.status,
        count: Number(row.count),
      })),
    };
  });
};

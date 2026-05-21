import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { query } from '../db.js';
import { currentUser, requireAuth } from '../http/auth.js';

interface ResultRow {
  id: string;
  account_id: string;
  account_name: string;
  trigger_type: string;
  status: string;
  checkin_day: string;
  message: string;
  left_days: string | number | null;
  retryable: boolean;
  started_at: Date;
  finished_at: Date;
  created_at: Date;
}

function publicResult(row: ResultRow) {
  return {
    id: row.id,
    accountId: row.account_id,
    accountName: row.account_name,
    triggerType: row.trigger_type,
    status: row.status,
    checkinDay: row.checkin_day,
    message: row.message,
    leftDays: row.left_days === null ? null : Number(row.left_days),
    retryable: row.retryable,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
  };
}

const listQuerySchema = z.object({
  name: z.string().trim().max(200).optional().default(''),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
  sort: z.enum(['accountName', 'status', 'finishedAt', 'triggerType', 'leftDays', 'checkinDay'])
    .optional()
    .default('finishedAt'),
  order: z.enum(['asc', 'desc']).optional().default('desc'),
});

type ListResultsQuery = z.infer<typeof listQuerySchema>;

function resultOrderBy(input: ListResultsQuery): string {
  const direction = input.order === 'desc' ? 'DESC' : 'ASC';
  const sortMap: Record<ListResultsQuery['sort'], string> = {
    accountName: `lower(a.display_name) ${direction}`,
    status: `r.status ${direction}`,
    finishedAt: `r.finished_at ${direction} NULLS LAST`,
    triggerType: `r.trigger_type ${direction}`,
    leftDays: `r.left_days ${direction} NULLS LAST`,
    checkinDay: `r.checkin_day ${direction}`,
  };

  return `${sortMap[input.sort]}, r.created_at DESC, r.id DESC`;
}

export const resultRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/checkin-results', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: '查询参数无效。' });
    }

    const user = currentUser(request);
    const params: unknown[] = [user.sub];
    const conditions = ['r.user_id = $1'];
    if (parsed.data.name) {
      params.push(`%${parsed.data.name}%`);
      conditions.push(`a.display_name ILIKE $${params.length}`);
    }
    const whereSql = conditions.join('\n          AND ');
    const countResult = await query<{ count: string }>(
      `
        SELECT count(*) AS count
        FROM checkin_results r
        JOIN glados_accounts a ON a.id = r.account_id
        WHERE ${whereSql}
      `,
      params,
    );

    const page = parsed.data.page;
    const pageSize = parsed.data.pageSize;
    const offset = (page - 1) * pageSize;
    const listParams = [...params, pageSize, offset];

    const result = await query<ResultRow>(
      `
        SELECT
          r.id,
          r.account_id,
          a.display_name AS account_name,
          r.trigger_type,
          r.status,
          r.checkin_day::text,
          r.message,
          r.left_days,
          r.retryable,
          r.started_at,
          r.finished_at,
          r.created_at
        FROM checkin_results r
        JOIN glados_accounts a ON a.id = r.account_id
        WHERE ${whereSql}
        ORDER BY ${resultOrderBy(parsed.data)}
        LIMIT $${listParams.length - 1} OFFSET $${listParams.length}
      `,
      listParams,
    );

    const total = Number(countResult.rows[0]?.count ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return {
      results: result.rows.map(publicResult),
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
        hasPrev: page > 1,
        hasNext: page < totalPages,
      },
      filters: {
        name: parsed.data.name,
      },
      sorting: {
        sort: parsed.data.sort,
        order: parsed.data.order,
      },
    };
  });
};

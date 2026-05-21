import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { query } from '../db.js';
import { currentUser, requireAuth } from '../http/auth.js';

const updateSchema = z.object({
  recipientEmail: z.string().email().max(320).optional(),
  emailEnabled: z.boolean().optional(),
  failureEmailEnabled: z.boolean().optional(),
  dailySummaryEnabled: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: '至少需要修改一个字段。',
});

interface SettingsRow {
  recipient_email: string;
  email_enabled: boolean;
  failure_email_enabled: boolean;
  daily_summary_enabled: boolean;
  updated_at: Date;
}

function publicSettings(row: SettingsRow) {
  return {
    recipientEmail: row.recipient_email,
    emailEnabled: row.email_enabled,
    failureEmailEnabled: row.failure_email_enabled,
    dailySummaryEnabled: row.daily_summary_enabled,
    updatedAt: row.updated_at,
  };
}

export const notificationSettingsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/notification-settings', { preHandler: requireAuth }, async (request) => {
    const user = currentUser(request);
    const result = await query<SettingsRow>(
      `
        SELECT recipient_email, email_enabled, failure_email_enabled, daily_summary_enabled, updated_at
        FROM notification_settings
        WHERE user_id = $1
      `,
      [user.sub],
    );

    return { settings: result.rows[0] ? publicSettings(result.rows[0]) : null };
  });

  fastify.patch('/notification-settings', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = updateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const user = currentUser(request);
    const assignments: string[] = [];
    const values: unknown[] = [];

    if (parsed.data.recipientEmail !== undefined) {
      values.push(parsed.data.recipientEmail);
      assignments.push(`recipient_email = $${values.length}`);
    }
    if (parsed.data.emailEnabled !== undefined) {
      values.push(parsed.data.emailEnabled);
      assignments.push(`email_enabled = $${values.length}`);
    }
    if (parsed.data.failureEmailEnabled !== undefined) {
      values.push(parsed.data.failureEmailEnabled);
      assignments.push(`failure_email_enabled = $${values.length}`);
    }
    if (parsed.data.dailySummaryEnabled !== undefined) {
      values.push(parsed.data.dailySummaryEnabled);
      assignments.push(`daily_summary_enabled = $${values.length}`);
    }

    values.push(user.sub);
    const result = await query<SettingsRow>(
      `
        UPDATE notification_settings
        SET ${assignments.join(', ')}, updated_at = now()
        WHERE user_id = $${values.length}
        RETURNING recipient_email, email_enabled, failure_email_enabled, daily_summary_enabled, updated_at
      `,
      values,
    );

    return { settings: publicSettings(result.rows[0]) };
  });
};

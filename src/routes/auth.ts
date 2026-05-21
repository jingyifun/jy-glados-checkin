import type { FastifyPluginAsync } from 'fastify';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { query, transaction } from '../db.js';
import { requireAuth, currentUser } from '../http/auth.js';
import { hashPassword, verifyPassword } from '../security/password.js';
import { createOpaqueToken, hashToken } from '../security/token.js';
import {
  sendPasswordResetCodeEmail,
  sendRegistrationCodeEmail,
  sendVerificationEmail,
} from '../services/email.js';
import type { UserRole } from '../types.js';

const passwordSchema = z.string().min(6).max(20);

const registerSchema = z.object({
  email: z.string().email().max(320),
  password: passwordSchema,
  code: z.string().regex(/^\d{6}$/, '验证码必须是 6 位数字。'),
});

const loginSchema = z.object({
  email: z.string().email().max(320),
  password: passwordSchema,
});

const registerCodeSchema = z.object({
  email: z.string().email().max(320),
});

const passwordResetCodeSchema = z.object({
  email: z.string().email().max(320),
});

const resetPasswordSchema = z.object({
  email: z.string().email().max(320),
  password: passwordSchema,
  code: z.string().regex(/^\d{6}$/, '验证码必须是 6 位数字。'),
});

const verifyEmailSchema = z.object({
  token: z.string().min(20).max(200),
});

const resendVerificationSchema = z.object({
  email: z.string().email().max(320),
});

const updateProfileSchema = z.object({
  displayName: z.string().trim().max(80).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: '至少需要修改一个字段。',
});

const updatePasswordSchema = z.object({
  currentPassword: passwordSchema,
  newPassword: passwordSchema,
}).refine((value) => value.currentPassword !== value.newPassword, {
  message: '新密码不能和当前密码相同。',
});

interface UserRow {
  id: string;
  email: string;
  email_lower: string;
  display_name: string | null;
  password_hash: string;
  role: UserRole;
  email_verified_at: Date | null;
  disabled_at: Date | null;
  created_at: Date;
}

function publicUser(user: UserRow) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    role: user.role,
    emailVerified: Boolean(user.email_verified_at),
    disabled: Boolean(user.disabled_at),
    createdAt: user.created_at,
  };
}

type EmailCodePurpose = 'register' | 'password_reset';

class EmailCodeError extends Error {
  constructor() {
    super('验证码无效或已过期。');
    this.name = 'EmailCodeError';
  }
}

function createEmailCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

async function createAndSendEmailCode(email: string, purpose: EmailCodePurpose): Promise<string> {
  const emailLower = email.toLowerCase();
  const code = createEmailCode();
  await transaction(async (client) => {
    await client.query(
      `
        UPDATE registration_email_codes
        SET consumed_at = now()
        WHERE email_lower = $1
          AND purpose = $2
          AND consumed_at IS NULL
      `,
      [emailLower, purpose],
    );
    await client.query(
      `
        INSERT INTO registration_email_codes (
          email,
          email_lower,
          code_hash,
          purpose,
          expires_at
        )
        VALUES ($1, $2, $3, $4, now() + interval '10 minutes')
      `,
      [email, emailLower, hashToken(code), purpose],
    );
  });
  return code;
}

async function createAndSendRegistrationCode(email: string): Promise<void> {
  const code = await createAndSendEmailCode(email, 'register');
  await sendRegistrationCodeEmail(email, code);
}

async function createAndSendPasswordResetCode(email: string): Promise<void> {
  const code = await createAndSendEmailCode(email, 'password_reset');
  await sendPasswordResetCodeEmail(email, code);
}

async function consumeEmailCode(
  client: { query: typeof query },
  emailLower: string,
  code: string,
  purpose: EmailCodePurpose,
): Promise<boolean> {
  const result = await client.query<{
    id: string;
    code_hash: string;
    attempt_count: number;
  }>(
    `
      SELECT id, code_hash, attempt_count
      FROM registration_email_codes
      WHERE email_lower = $1
        AND purpose = $2
        AND consumed_at IS NULL
        AND expires_at > now()
      ORDER BY created_at DESC
      LIMIT 1
      FOR UPDATE
    `,
    [emailLower, purpose],
  );
  const row = result.rows[0];
  if (!row || row.attempt_count >= 5) return false;

  if (row.code_hash !== hashToken(code)) {
    await client.query(
      'UPDATE registration_email_codes SET attempt_count = attempt_count + 1 WHERE id = $1',
      [row.id],
    );
    return false;
  }

  await client.query(
    'UPDATE registration_email_codes SET consumed_at = now() WHERE id = $1',
    [row.id],
  );
  return true;
}

async function createVerificationToken(userId: string): Promise<string> {
  const token = createOpaqueToken();
  await query(
    `
      INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
      VALUES ($1, $2, now() + interval '24 hours')
    `,
    [userId, hashToken(token)],
  );
  return token;
}

async function consumeVerificationToken(token: string): Promise<boolean> {
  const tokenHash = hashToken(token);
  return transaction(async (client) => {
    const tokenResult = await client.query<{ id: string; user_id: string }>(
      `
        SELECT id, user_id
        FROM email_verification_tokens
        WHERE token_hash = $1
          AND consumed_at IS NULL
          AND expires_at > now()
      `,
      [tokenHash],
    );
    const tokenRow = tokenResult.rows[0];
    if (!tokenRow) return false;

    await client.query(
      'UPDATE email_verification_tokens SET consumed_at = now() WHERE id = $1',
      [tokenRow.id],
    );
    await client.query(
      'UPDATE users SET email_verified_at = coalesce(email_verified_at, now()), updated_at = now() WHERE id = $1',
      [tokenRow.user_id],
    );
    return true;
  });
}

export const authRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/auth/register-code', {
    config: {
      rateLimit: {
        max: config.auth.authRateLimitMax,
        timeWindow: config.auth.authRateLimitWindow,
      },
    },
  }, async (request, reply) => {
    const parsed = registerCodeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const email = parsed.data.email.trim();
    const emailLower = email.toLowerCase();
    const existing = await query<{ id: string }>(
      'SELECT id FROM users WHERE email_lower = $1 LIMIT 1',
      [emailLower],
    );
    if (!existing.rowCount) {
      await createAndSendRegistrationCode(email);
    }

    return { ok: true, expiresInMinutes: 10 };
  });

  fastify.post('/auth/register', {
    config: {
      rateLimit: {
        max: config.auth.authRateLimitMax,
        timeWindow: config.auth.authRateLimitWindow,
      },
    },
  }, async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const email = parsed.data.email.trim();
    const emailLower = email.toLowerCase();
    const passwordHash = await hashPassword(parsed.data.password);

    let user: UserRow;
    try {
      user = await transaction(async (client) => {
        const codeOk = await consumeEmailCode(client, emailLower, parsed.data.code, 'register');
        if (!codeOk) {
          throw new EmailCodeError();
        }
        const userCount = await client.query<{ count: string }>('SELECT count(*) FROM users');
        const role: UserRole =
          config.adminEmails.includes(emailLower) || Number(userCount.rows[0]?.count ?? 0) === 0
            ? 'admin'
            : 'user';
        const result = await client.query<UserRow>(
          `
            INSERT INTO users (email, email_lower, password_hash, role, email_verified_at)
            VALUES ($1, $2, $3, $4, now())
            RETURNING *
          `,
          [email, emailLower, passwordHash, role],
        );
        const created = result.rows[0];
        await client.query(
          `
            INSERT INTO notification_settings (user_id, recipient_email)
            VALUES ($1, $2)
          `,
          [created.id, created.email],
        );
        return created;
      });
    } catch (error) {
      if (error instanceof EmailCodeError) {
        return reply.code(400).send({ error: error.message });
      }
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('duplicate key')) {
        return reply.code(409).send({ error: '该邮箱已注册。' });
      }
      throw error;
    }

    return reply.code(201).send({
      user: publicUser(user),
      emailVerificationRequired: false,
    });
  });

  fastify.post('/auth/password-reset-code', {
    config: {
      rateLimit: {
        max: config.auth.authRateLimitMax,
        timeWindow: config.auth.authRateLimitWindow,
      },
    },
  }, async (request, reply) => {
    const parsed = passwordResetCodeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const email = parsed.data.email.trim();
    const emailLower = email.toLowerCase();
    const existing = await query<UserRow>(
      'SELECT * FROM users WHERE email_lower = $1 LIMIT 1',
      [emailLower],
    );
    const user = existing.rows[0];
    if (user && !user.disabled_at) {
      await createAndSendPasswordResetCode(user.email);
    }

    return { ok: true, expiresInMinutes: 10 };
  });

  fastify.post('/auth/reset-password', {
    config: {
      rateLimit: {
        max: config.auth.authRateLimitMax,
        timeWindow: config.auth.authRateLimitWindow,
      },
    },
  }, async (request, reply) => {
    const parsed = resetPasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const emailLower = parsed.data.email.trim().toLowerCase();
    const passwordHash = await hashPassword(parsed.data.password);

    try {
      const updated = await transaction(async (client) => {
        const codeOk = await consumeEmailCode(client, emailLower, parsed.data.code, 'password_reset');
        if (!codeOk) {
          throw new EmailCodeError();
        }

        const result = await client.query<UserRow>(
          `
            UPDATE users
            SET password_hash = $1,
                email_verified_at = coalesce(email_verified_at, now()),
                updated_at = now()
            WHERE email_lower = $2
              AND disabled_at IS NULL
            RETURNING *
          `,
          [passwordHash, emailLower],
        );
        return result.rows[0] ?? null;
      });

      if (!updated) {
        return reply.code(400).send({ error: '验证码无效或已过期。' });
      }
    } catch (error) {
      if (error instanceof EmailCodeError) {
        return reply.code(400).send({ error: error.message });
      }
      throw error;
    }

    return { ok: true, message: '密码已重置，请重新登录。' };
  });

  fastify.post('/auth/login', {
    config: {
      rateLimit: {
        max: config.auth.authRateLimitMax,
        timeWindow: config.auth.authRateLimitWindow,
      },
    },
  }, async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const result = await query<UserRow>('SELECT * FROM users WHERE email_lower = $1', [
      parsed.data.email.toLowerCase(),
    ]);
    const user = result.rows[0];
    if (!user || !(await verifyPassword(parsed.data.password, user.password_hash))) {
      return reply.code(401).send({ error: '邮箱或密码错误。' });
    }
    if (user.disabled_at) {
      return reply.code(403).send({ error: '用户已被禁用。' });
    }
    if (config.auth.requireEmailVerification && !user.email_verified_at) {
      return reply.code(403).send({ error: '邮箱尚未验证。' });
    }

    const token = fastify.jwt.sign(
      { role: user.role },
      { sub: user.id, expiresIn: config.auth.jwtExpiresIn },
    );

    return { token, user: publicUser(user) };
  });

  fastify.post('/auth/verify-email', async (request, reply) => {
    const parsed = verifyEmailSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const verified = await consumeVerificationToken(parsed.data.token);

    if (!verified) {
      return reply.code(400).send({ error: '验证链接无效或已过期。' });
    }

    return { verified: true };
  });

  fastify.get('/auth/verify-email', async (request, reply) => {
    const parsed = z.object({ token: z.string().min(20).max(200) }).safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: '验证链接无效。' });
    }
    const verified = await consumeVerificationToken(parsed.data.token);
    if (!verified) {
      return reply.code(400).send({ error: '验证链接无效或已过期。' });
    }
    return { verified: true };
  });

  fastify.post('/auth/resend-verification', {
    config: {
      rateLimit: {
        max: config.auth.authRateLimitMax,
        timeWindow: config.auth.authRateLimitWindow,
      },
    },
  }, async (request, reply) => {
    const parsed = resendVerificationSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const result = await query<UserRow>('SELECT * FROM users WHERE email_lower = $1', [
      parsed.data.email.toLowerCase(),
    ]);
    const user = result.rows[0];
    if (user && !user.email_verified_at && !user.disabled_at) {
      const token = await createVerificationToken(user.id);
      await sendVerificationEmail(user.email, token);
    }

    return { ok: true };
  });

  fastify.get('/auth/me', { preHandler: requireAuth }, async (request) => {
    const user = currentUser(request);
    const result = await query<UserRow>('SELECT * FROM users WHERE id = $1', [user.sub]);
    return { user: result.rows[0] ? publicUser(result.rows[0]) : null };
  });

  fastify.patch('/auth/me', { preHandler: requireAuth }, async (request, reply) => {
    const parsed = updateProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const user = currentUser(request);
    const result = await query<UserRow>(
      `
        UPDATE users
        SET display_name = $1, updated_at = now()
        WHERE id = $2 AND disabled_at IS NULL
        RETURNING *
      `,
      [parsed.data.displayName?.trim() || null, user.sub],
    );
    if (!result.rowCount) {
      return reply.code(404).send({ error: '用户不存在。' });
    }

    return { ok: true, message: '个人资料已保存。', user: publicUser(result.rows[0]) };
  });

  fastify.patch('/auth/password', {
    preHandler: requireAuth,
    config: {
      rateLimit: {
        max: config.auth.authRateLimitMax,
        timeWindow: config.auth.authRateLimitWindow,
      },
    },
  }, async (request, reply) => {
    const parsed = updatePasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请求参数无效。' });
    }

    const authUser = currentUser(request);
    const result = await query<UserRow>('SELECT * FROM users WHERE id = $1', [authUser.sub]);
    const user = result.rows[0];
    if (!user || user.disabled_at) {
      return reply.code(404).send({ error: '用户不存在。' });
    }
    if (!(await verifyPassword(parsed.data.currentPassword, user.password_hash))) {
      return reply.code(400).send({ error: '当前密码不正确。' });
    }

    const passwordHash = await hashPassword(parsed.data.newPassword);
    await query(
      `
        UPDATE users
        SET password_hash = $1, updated_at = now()
        WHERE id = $2 AND disabled_at IS NULL
      `,
      [passwordHash, authUser.sub],
    );

    return { ok: true, message: '密码已修改。' };
  });
};

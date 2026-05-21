import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthUser } from '../types.js';

export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    reply.code(401).send({ error: '请先登录。' });
  }
}

export async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await requireAuth(request, reply);
  if (reply.sent) return;

  const user = request.user as AuthUser;
  if (user.role !== 'admin') {
    reply.code(403).send({ error: '需要管理员权限。' });
  }
}

export function currentUser(request: FastifyRequest): AuthUser {
  return request.user as AuthUser;
}

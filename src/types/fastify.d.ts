import '@fastify/jwt';
import type { AuthUser } from '../types.js';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: {
      role: AuthUser['role'];
    };
    user: AuthUser;
  }
}

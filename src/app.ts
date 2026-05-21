import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import fastify from 'fastify';
import { config } from './config.js';
import { accountRoutes } from './routes/accounts.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { notificationSettingsRoutes } from './routes/notificationSettings.js';
import { resultRoutes } from './routes/results.js';
import { uiRoutes } from './routes/ui.js';

export async function buildApp() {
  const app = fastify({
    logger: config.nodeEnv !== 'test',
  });

  await app.register(helmet);
  await app.register(cors, {
    origin: config.corsOrigin === '*' ? true : config.corsOrigin,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['authorization', 'content-type'],
  });
  await app.register(rateLimit, {
    max: config.auth.globalRateLimitMax,
    timeWindow: config.auth.globalRateLimitWindow,
  });
  await app.register(jwt, {
    secret: config.jwtSecret,
  });

  app.get('/health', async () => ({ ok: true }));

  await app.register(uiRoutes);
  await app.register(authRoutes);
  await app.register(accountRoutes);
  await app.register(resultRoutes);
  await app.register(notificationSettingsRoutes);
  await app.register(adminRoutes);

  return app;
}

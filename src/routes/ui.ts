import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { config } from '../config.js';

const publicDir = path.resolve(process.cwd(), 'public');

async function sendFile(reply: FastifyReply, file: string, type: string) {
  const body = await readFile(path.join(publicDir, file), 'utf8');
  return reply.type(type).send(body);
}

export const uiRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/', async (_request, reply) => reply.redirect(config.webBaseUrl));
  fastify.get('/app.js', async (_request, reply) => sendFile(reply, 'app.js', 'text/javascript; charset=utf-8'));
  fastify.get('/styles.css', async (_request, reply) => sendFile(reply, 'styles.css', 'text/css; charset=utf-8'));
};

import jwt from '@fastify/jwt';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountRoutes } from '../src/routes/accounts.js';
import { encryptText } from '../src/security/encryption.js';

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock('../src/db.js', () => ({ query: queryMock, transaction: vi.fn() }));

const accountId = '11111111-1111-4111-8111-111111111111';
const ownerId = '22222222-2222-4222-8222-222222222222';
const otherUserId = '33333333-3333-4333-8333-333333333333';
const cookie = 'koa:sess=test-account-codes';

describe('account gift codes route', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    queryMock.mockReset();
    app = Fastify();
    await app.register(jwt, { secret: 'account-codes-test-secret' });
    await app.register(accountRoutes);
    await app.ready();
    queryMock.mockImplementation(async (_sql: string, params: string[]) => ({
      rows: params[0] === accountId && params[1] === ownerId
        ? [{ id: accountId, encrypted_cookie: encryptText(cookie), enabled: false }]
        : [],
    }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 0,
      data: { system: [{ code: '0012345678', days: 30, status: 'valid' }], gift: [] },
    }))));
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
  });

  function headers(userId = ownerId) {
    return { authorization: `Bearer ${app.jwt.sign({ sub: userId, role: 'user' })}` };
  }

  it('returns parsed codes for the owner, even when automatic checkin is disabled', async () => {
    const response = await app.inject({ method: 'GET', url: `/glados-accounts/${accountId}/codes`, headers: headers() });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({
      codes: [{ id: null, type: 'system', code: '0012345678', days: 30, status: 'valid', usedTimes: null }],
    });
    expect(response.body).not.toContain(cookie);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('https://glados.cloud/api/user/codes', expect.objectContaining({
      headers: expect.objectContaining({ cookie }),
    }));
    expect(queryMock).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/a\.id = \$1 AND a\.user_id = \$2 AND a\.deleted_at IS NULL/),
      [accountId, ownerId],
    );
  });

  it('requires authentication before looking up an account', async () => {
    const response = await app.inject({ method: 'GET', url: `/glados-accounts/${accountId}/codes` });
    expect(response.statusCode).toBe(401);
    expect(queryMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects malformed account IDs', async () => {
    const response = await app.inject({ method: 'GET', url: '/glados-accounts/invalid/codes', headers: headers() });
    expect(response.statusCode).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not fetch another user’s codes', async () => {
    const response = await app.inject({ method: 'GET', url: `/glados-accounts/${accountId}/codes`, headers: headers(otherUserId) });
    expect(response.statusCode).toBe(404);
    expect(queryMock).toHaveBeenCalledWith(expect.any(String), [accountId, otherUserId]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not fetch codes for deleted or missing accounts', async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });
    const response = await app.inject({ method: 'GET', url: `/glados-accounts/${accountId}/codes`, headers: headers() });
    expect(response.statusCode).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [new Response(JSON.stringify({ code: 1, message: 'Cookie 已失效' })), 400, 'Cookie 已失效'],
    [new Response('Unavailable', { status: 503 }), 502, 'GLaDOS HTTP 503'],
  ])('returns a readable upstream failure', async (upstream, status, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(upstream));
    const response = await app.inject({ method: 'GET', url: `/glados-accounts/${accountId}/codes`, headers: headers() });
    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error: message });
    expect(response.headers['cache-control']).toBe('no-store');
  });
});

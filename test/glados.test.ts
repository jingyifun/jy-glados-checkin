import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkinGlados, fetchGladosCodes, GladosError } from '../src/services/glados.js';

describe('GLaDOS client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls checkin then status', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, data: { leftDays: '11.00' } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, message: 'Checkin OK' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, data: { leftDays: '12.34', email: 'a@example.com', userId: 1, vip: 31 } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, points: '34.0000000000000000' })));
    vi.stubGlobal('fetch', fetchMock);

    const result = await checkinGlados('koa:sess=abc', '2026-05-20');

    expect(result).toMatchObject({
      message: 'Checkin OK',
      leftDays: 12.34,
      points: 34,
      checkinReward: null,
      alreadyChecked: false,
      status: {
        email: 'a@example.com',
        userId: '1',
        plan: 'Pro',
        vip: 31,
        points: 34,
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[0][0]).toBe('https://glados.cloud/api/user/status');
    expect(fetchMock.mock.calls[1][0]).toBe('https://glados.cloud/api/user/checkin');
    expect(fetchMock.mock.calls[2][0]).toBe('https://glados.cloud/api/user/status');
    expect(fetchMock.mock.calls[3][0]).toBe('https://glados.cloud/api/user/points');
  });

  it('marks application errors as not retryable', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, data: { leftDays: '1' } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 1, message: 'bad cookie' })));
    vi.stubGlobal('fetch', fetchMock);

    await expect(checkinGlados('bad-cookie', '2026-05-20')).rejects.toMatchObject({
      name: 'GladosError',
      message: 'bad cookie',
      retryable: false,
    } satisfies Partial<GladosError>);
  });

  it('treats non-zero already checked responses as failures', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, data: { leftDays: '300' } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        code: 1,
        message: "Today's observation logged. Return tomorrow for more points.",
        list: [
          {
            asset: 'points',
            business: 'system:checkin',
            change: '12.00000000',
            balance: '446.0000000000000000',
            detail: '2026-05-20',
          },
        ],
      })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, points: '447.0000000000000000' })));
    vi.stubGlobal('fetch', fetchMock);

    await expect(checkinGlados('koa:sess=abc', '2026-05-20')).rejects.toMatchObject({
      name: 'GladosError',
      message: "Today's observation logged. Return tomorrow for more points.",
      retryable: false,
      leftDays: 300,
      points: 447,
      checkinReward: 12,
      alreadyChecked: true,
    } satisfies Partial<GladosError>);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toBe('https://glados.cloud/api/user/points');
  });

  it('keeps unmapped vip values as numbers', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, data: { leftDays: '8', vip: 37 } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, message: 'Checkin OK' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, data: { leftDays: '9', vip: 37 } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, points: '9' })));
    vi.stubGlobal('fetch', fetchMock);

    const result = await checkinGlados('koa:sess=abc', '2026-05-20');

    expect(result.status.plan).toBe(37);
  });

  it('fetches all official code groups, preserving leading zeros and used codes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 0,
      data: {
        system: [
          { id: 1, code: '0012345678', days: '30', status: 'valid' },
          { id: 2, code: '8765432100', days: 7, status: 'used' },
        ],
        gift: [{ id: '3', code: '1234567890', days: '5', status: 'valid', used_times: '0' }],
      },
    })));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchGladosCodes('koa:sess=test-code-session')).resolves.toEqual([
      { id: '1', type: 'system', code: '0012345678', days: 30, status: 'valid', usedTimes: null },
      { id: '2', type: 'system', code: '8765432100', days: 7, status: 'used', usedTimes: null },
      { id: '3', type: 'gift', code: '1234567890', days: 5, status: 'valid', usedTimes: 0 },
    ]);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('https://glados.cloud/api/user/codes', expect.objectContaining({
      method: 'GET',
      headers: expect.objectContaining({ cookie: 'koa:sess=test-code-session' }),
      signal: expect.any(AbortSignal),
    }));
  });

  it.each([{ system: [], gift: [] }, { system: null }, {}])('accepts empty official code groups: %j', async (data) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 0, data }))));
    await expect(fetchGladosCodes('koa:sess=test')).resolves.toEqual([]);
  });

  it('keeps optional code metadata unknown when missing or blank', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 0,
      data: { system: [{ code: ' 001234 ', days: '', used_times: ' ' }] },
    }))));
    await expect(fetchGladosCodes('koa:sess=test')).resolves.toEqual([
      { id: null, type: 'system', code: '001234', days: null, status: null, usedTimes: null },
    ]);
  });

  it.each([null, [], 'unexpected', { system: {} }, { gift: [null] }, { system: [{ id: 1 }] }])(
    'rejects malformed code data instead of claiming there are no codes: %j',
    async (data) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 0, data }))));
      await expect(fetchGladosCodes('koa:sess=test')).rejects.toMatchObject({
        name: 'GladosError',
        message: 'GLaDOS 礼品码接口返回数据格式不正确。',
        retryable: true,
      });
    },
  );

  it('reports official errors without exposing a code list', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 1, message: 'Cookie 已失效' }))));
    await expect(fetchGladosCodes('koa:sess=test')).rejects.toMatchObject({ message: 'Cookie 已失效', retryable: false });
  });

  it('reports non-JSON and HTTP failures from the codes endpoint', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('<html>Login required</html>'))
      .mockResolvedValueOnce(new Response('Unavailable', { status: 503 })));
    await expect(fetchGladosCodes('koa:sess=test')).rejects.toMatchObject({ message: 'GLaDOS 返回数据格式不正确。' });
    await expect(fetchGladosCodes('koa:sess=test')).rejects.toMatchObject({ message: 'GLaDOS HTTP 503', retryable: true });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkinGlados, GladosError } from '../src/services/glados.js';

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
});

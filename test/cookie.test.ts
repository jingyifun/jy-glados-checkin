import { describe, expect, it } from 'vitest';
import { validateGladosCookie } from '../src/services/cookie.js';

describe('GLaDOS cookie validation', () => {
  it('accepts complete browser Cookie header values', () => {
    const result = validateGladosCookie('Cookie: koa:sess=abc; koa:sess.sig=def; other=value');

    expect(result.ok).toBe(true);
    expect(result.normalized).toBe('koa:sess=abc; koa:sess.sig=def; other=value');
  });

  it('rejects colon-separated cookie storage output', () => {
    const result = validateGladosCookie('koa:sess:abc');

    expect(result.ok).toBe(false);
    expect(result.error).toContain('name=value');
  });

  it('requires both GLaDOS session cookies', () => {
    const result = validateGladosCookie('koa:sess=abc');

    expect(result.ok).toBe(false);
    expect(result.error).toContain('koa:sess.sig');
  });
});

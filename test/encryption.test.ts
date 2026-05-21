import { describe, expect, it } from 'vitest';
import { decryptText, encryptText } from '../src/security/encryption.js';

describe('cookie encryption', () => {
  it('round trips encrypted text without storing plaintext', () => {
    const plainText = 'koa:sess=secret; koa:sess.sig=signature';
    const encrypted = encryptText(plainText);

    expect(encrypted).not.toContain('koa:sess');
    expect(decryptText(encrypted)).toBe(plainText);
  });
});

export interface CookieValidationResult {
  ok: boolean;
  normalized: string;
  error?: string;
  names: string[];
}

export function validateGladosCookie(input: string): CookieValidationResult {
  const normalized = input.trim().replace(/^cookie\s*:\s*/i, '').trim();
  const pairs = normalized
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
  const names = pairs
    .map((part) => {
      const index = part.indexOf('=');
      return index > 0 ? part.slice(0, index).trim() : part.trim();
    })
    .filter(Boolean);

  if (!pairs.length) {
    return {
      ok: false,
      normalized,
      names,
      error: 'Cookie 不能为空。',
    };
  }

  if (pairs.some((part) => !part.includes('='))) {
    return {
      ok: false,
      normalized,
      names,
      error: 'Cookie 格式不正确，请复制浏览器请求头里的 Cookie 字符串，格式应包含 name=value。',
    };
  }

  if (!names.includes('koa:sess') || !names.includes('koa:sess.sig')) {
    return {
      ok: false,
      normalized,
      names,
      error: 'Cookie 缺少 koa:sess 或 koa:sess.sig，请从 GLaDOS 页面请求头中复制完整 Cookie。',
    };
  }

  return {
    ok: true,
    normalized,
    names,
  };
}

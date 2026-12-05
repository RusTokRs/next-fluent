import test from 'node:test';
import assert from 'node:assert/strict';

import { createI18nMiddleware } from '../dist/middleware.js';

function mockRequest(pathname) {
  const url = new URL(pathname, 'http://localhost:3000');
  const headers = { host: 'localhost:3000' };
  return {
    url: url.toString(),
    nextUrl: { pathname: url.pathname, search: url.search },
    cookies: { get: () => undefined },
    headers: {
      get: (name) => headers[name.toLowerCase()] ?? null,
      forEach: (callback) => Object.entries(headers).forEach(([key, value]) => callback(value, key)),
    },
  };
}

test('development warning is emitted once across success and redirect responses', async () => {
  const warnings = [];
  const originalWarn = console.warn;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const middleware = createI18nMiddleware({
      locales: ['en', 'ru'],
      defaultLocale: 'en',
      localePrefix: 'always',
      localeDetection: false,
      alternateLinks: true,
    });
    const success = await middleware(mockRequest('/en/docs'));
    const redirect = await middleware(mockRequest('/docs'));
    assert.equal(success.status, 200);
    assert.equal(redirect.status, 307);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /trustedHosts is not configured/);
  } finally {
    console.warn = originalWarn;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

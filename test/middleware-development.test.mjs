import test from 'node:test';
import assert from 'node:assert/strict';

const previousNodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = 'development';
const { createI18nMiddleware } = await import('../dist/middleware.js?coverage-development');
if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
else process.env.NODE_ENV = previousNodeEnv;

function request(pathname) {
  const url = new URL(pathname, 'https://example.test');
  const headers = new Headers({ host: url.host });
  return {
    url: url.href,
    nextUrl: { pathname: url.pathname, search: url.search },
    headers,
    cookies: { get: () => undefined },
  };
}

test('development warning is emitted once across success and redirect responses', async () => {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const middleware = createI18nMiddleware({
      locales: ['en', 'ru'],
      defaultLocale: 'en',
      localePrefix: 'always',
      localeDetection: false,
      alternateLinks: true,
    });
    const success = await middleware(request('/en/docs'));
    const redirect = await middleware(request('/docs'));
    assert.equal(success.status, 200);
    assert.equal(redirect.status, 307);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /trustedHosts is not configured/);
  } finally {
    console.warn = originalWarn;
  }
});

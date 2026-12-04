import test from 'node:test';
import assert from 'node:assert/strict';

const runProductionTests = process.env.NEXT_FLUENT_COVERAGE_RUN !== '1';
let createI18nMiddleware;
if (runProductionTests) {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  ({ createI18nMiddleware } = await import('../dist/middleware.js'));
  if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnv;
}

function makeRequest(pathname, { origin = 'https://backend.internal:3000', host, headers = {}, cookies = {} } = {}) {
  const url = new URL(pathname, origin);
  const requestHeaders = new Headers();
  requestHeaders.set('host', host ?? url.host);
  for (const [name, value] of Object.entries(headers)) requestHeaders.set(name, value);
  const jar = new Map(Object.entries(cookies));
  return {
    url: url.href,
    nextUrl: { pathname: url.pathname, search: url.search },
    headers: requestHeaders,
    cookies: {
      get(name) {
        const value = jar.get(name);
        return value === undefined ? undefined : { value };
      },
    },
  };
}

const base = {
  locales: ['en', 'ru'],
  defaultLocale: 'en',
  localePrefix: 'always',
  alternateLinks: false,
};

test('production requires an explicit host allow-list unless domains provide it', { skip: !runProductionTests }, () => {
  assert.throws(
    () => createI18nMiddleware(base),
    /trustedHosts.*required in production/
  );
});

test('configured domains are the production host allow-list and cookies are Secure by default', { skip: !runProductionTests }, async () => {
  const middleware = createI18nMiddleware({
    ...base,
    domains: [{
      domain: 'example.com',
      defaultLocale: 'en',
      locales: ['en', 'ru'],
    }],
  });
  const response = await middleware(makeRequest('/ru/docs', { host: 'example.com' }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('location'), null);
  assert.match(response.headers.get('set-cookie') ?? '', /NEXT_LOCALE=ru/);
  assert.match(response.headers.get('set-cookie') ?? '', /; Secure(?:;|$)/i);

  const foreign = await middleware(makeRequest('/ru/docs', { host: 'evil.example' }));
  assert.equal(foreign.status, 421);
});

test('explicit trustedHosts override domain-derived hosts and cookie security is configurable', { skip: !runProductionTests }, async () => {
  const rejected = createI18nMiddleware({
    ...base,
    domains: [{ domain: 'example.com', defaultLocale: 'en', locales: ['en', 'ru'] }],
    trustedHosts: ['other.example'],
  });
  assert.equal((await rejected(makeRequest('/ru/docs', { host: 'example.com' }))).status, 421);

  const insecureOverride = createI18nMiddleware({
    ...base,
    trustedHosts: ['example.com'],
    localeCookie: { secure: false, sameSite: 'strict' },
  });
  const response = await insecureOverride(makeRequest('/ru/docs', { host: 'example.com' }));
  const cookie = response.headers.get('set-cookie') ?? '';
  assert.match(cookie, /NEXT_LOCALE=ru/);
  assert.match(cookie, /SameSite=Strict/i);
  assert.doesNotMatch(cookie, /; Secure(?:;|$)/i);
});

test('localeDetection false does not create a default cookie even in production', { skip: !runProductionTests }, async () => {
  const middleware = createI18nMiddleware({
    ...base,
    trustedHosts: ['example.com'],
    localeDetection: false,
  });
  const response = await middleware(makeRequest('/ru/docs', { host: 'example.com' }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('set-cookie'), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';

import { compileTrustedHosts, hostMatchesTrustedList } from '../dist/utils.js';
import { createI18nMiddleware } from '../dist/middleware.js';
import { findDomain } from '../dist/domain-routing.js';

function request(url, headers = {}) {
  const parsed = new URL(url);
  const values = { host: parsed.host, ...headers };
  return {
    url: parsed.href,
    nextUrl: { pathname: parsed.pathname, search: parsed.search },
    headers: {
      get: (name) => values[name.toLowerCase()] ?? null,
      forEach: (callback) => {
        for (const [key, value] of Object.entries(values)) callback(value, key);
      },
    },
    cookies: { get: () => undefined },
  };
}

test('V29-01 trustedHosts validates host-only entries and rejects malformed or ambiguous values', () => {
  for (const invalid of [
    [], [''], ['https://example.com'], ['example.com/path'], ['user@example.com'],
    ['example.com:'], ['example.com:65536'], ['*.'], ['foo*bar.example.com'],
    ['*.127.0.0.1'], ['example.com', 'EXAMPLE.COM.'],
  ]) {
    assert.throws(() => compileTrustedHosts(invalid), /trustedHosts|Invalid/);
  }

  const sparse = [];
  sparse.length = 1;
  assert.throws(() => compileTrustedHosts(sparse), /trustedHosts/);
  assert.throws(() => compileTrustedHosts(42), /trustedHosts/);
  assert.throws(() => compileTrustedHosts(null), /trustedHosts/);
  assert.equal(compileTrustedHosts(undefined), undefined);
});

test('V29-02 exact, wildcard, IPv6 and explicit-port matching are normalized safely', () => {
  const patterns = compileTrustedHosts([
    'example.com',
    '*.shop.example.com:8443',
    '[::1]:3000',
  ]);
  assert.equal(hostMatchesTrustedList('EXAMPLE.COM.', 'https:', patterns), true);
  assert.equal(hostMatchesTrustedList('example.com:9443', 'https:', patterns), true);
  assert.equal(hostMatchesTrustedList('a.shop.example.com:8443', 'https:', patterns), true);
  assert.equal(hostMatchesTrustedList('a.b.shop.example.com:8443', 'https:', patterns), true);
  assert.equal(hostMatchesTrustedList('a.shop.example.com:9443', 'https:', patterns), false);
  assert.equal(hostMatchesTrustedList('shop.example.com:8443', 'https:', patterns), false);
  assert.equal(hostMatchesTrustedList('example.org', 'https:', patterns), false);
  assert.equal(hostMatchesTrustedList('[::1]:3000', 'http:', patterns), true);
  assert.equal(hostMatchesTrustedList('[::1]:3001', 'http:', patterns), false);

  const defaultHttpsPort = compileTrustedHosts(['example.net:443']);
  assert.equal(hostMatchesTrustedList('example.net', 'https:', defaultHttpsPort), true);
  assert.equal(hostMatchesTrustedList('example.net', 'http:', defaultHttpsPort), false);
});

test('V29-03 configured domains with an explicit default port still match after URL normalization', async () => {
  assert.equal(
    findDomain([{ domain: 'example.com:443', defaultLocale: 'ru' }], 'example.com')?.domain,
    'example.com:443'
  );
  assert.throws(() => createI18nMiddleware({
    locales: ['en', 'ru'],
    defaultLocale: 'en',
    domains: [
      { domain: 'example.com', defaultLocale: 'en' },
      { domain: 'example.com:443', defaultLocale: 'ru' },
    ],
  }), /Duplicate domain/);
  assert.doesNotThrow(() => createI18nMiddleware({
    locales: ['en', 'ru'],
    defaultLocale: 'en',
    domains: [
      { domain: 'example.com:80', defaultLocale: 'en' },
      { domain: 'example.com:443', defaultLocale: 'ru' },
    ],
  }));
  const middleware = createI18nMiddleware({
    locales: ['en', 'ru'],
    defaultLocale: 'en',
    localeDetection: false,
    domains: [{ domain: 'example.com:443', defaultLocale: 'ru', locales: ['ru'] }],
  });
  const response = await middleware(request('https://example.com/docs'));
  assert.equal(response.headers.get('x-next-locale'), 'ru');
});

test('V29-04 a spoofed x-forwarded-host cannot replace an untrusted Host', async () => {
  const middleware = createI18nMiddleware({
    locales: ['en', 'ru'],
    defaultLocale: 'en',
    trustedHosts: ['public.example.com'],
  });
  const response = await middleware(request('https://evil.example.com/en/about', {
    host: 'evil.example.com',
    'x-forwarded-host': 'public.example.com',
  }));
  assert.equal(response.status, 421);
});

test('V29-05 production requires trustedHosts unless domains supply the allow-list', async () => {
  const original = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const { createI18nMiddleware: createProductionMiddleware } =
      await import('../dist/middleware.js?v29-production-policy');

    assert.throws(
      () => createProductionMiddleware({ locales: ['en'], defaultLocale: 'en' }),
      /trustedHosts.*required in production/
    );
    assert.doesNotThrow(() => createProductionMiddleware({
      locales: ['en'], defaultLocale: 'en', trustedHosts: ['example.com'],
    }));

    const fromDomains = createProductionMiddleware({
      locales: ['en', 'ru'],
      defaultLocale: 'en',
      domains: [{ domain: 'example.com', defaultLocale: 'en', locales: ['en', 'ru'] }],
    });
    const allowed = await fromDomains(request('https://example.com/en/about'));
    assert.notEqual(allowed.status, 421);
    const rejected = await fromDomains(request('https://evil.example.com/en/about'));
    assert.equal(rejected.status, 421);
  } finally {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
  }
});

test('V29-06 a proxy that rewrites Host must explicitly trust both sides', async () => {
  const middleware = createI18nMiddleware({
    locales: ['en', 'ru'],
    defaultLocale: 'en',
    domains: [{ domain: 'public.example.com', defaultLocale: 'en', locales: ['en', 'ru'] }],
    trustedHosts: ['backend.internal', 'public.example.com'],
  });
  const accepted = await middleware(request('http://backend.internal:3000/en/about', {
    host: 'backend.internal:3000',
    'x-forwarded-host': 'public.example.com',
  }));
  assert.notEqual(accepted.status, 421);

  const rejected = await middleware(request('http://evil.internal:3000/en/about', {
    host: 'evil.internal:3000',
    'x-forwarded-host': 'public.example.com',
  }));
  assert.equal(rejected.status, 421);
});

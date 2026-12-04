import test from 'node:test';
import assert from 'node:assert/strict';

// Capture the development-only behavior in this isolated test worker.
const previousNodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = 'development';
const { createI18nMiddleware } = await import('../dist/middleware.js');
if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
else process.env.NODE_ENV = previousNodeEnv;

function makeRequest(pathname, options = {}) {
  const origin = options.origin ?? 'https://example.test';
  const url = new URL(pathname, origin);
  const requestHeaders = new Headers();
  const host = Object.hasOwn(options, 'host') ? options.host : url.host;
  if (host !== null) requestHeaders.set('host', host);

  const additionalHeaders = options.headers instanceof Headers
    ? options.headers.entries()
    : Object.entries(options.headers ?? {});
  for (const [name, value] of additionalHeaders) requestHeaders.set(name, value);

  const cookies = new Map(Object.entries(options.cookies ?? {}));
  const nextUrl = { pathname: url.pathname, search: url.search };
  if (options.basePath !== undefined) nextUrl.basePath = options.basePath;

  const headers = { get: (name) => requestHeaders.get(name) };
  if (options.headerMode === 'entries') headers.entries = () => requestHeaders.entries();
  else if (options.headerMode !== 'none') {
    headers.forEach = (callback) => requestHeaders.forEach((value, name) => callback(value, name));
  }

  return {
    url: url.href,
    nextUrl,
    cookies: {
      get(name) {
        const value = cookies.get(name);
        return value === undefined ? undefined : { value };
      },
    },
    headers,
  };
}

const base = {
  locales: ['en', 'ru'],
  defaultLocale: 'en',
  localePrefix: 'always',
  localeDetection: false,
  alternateLinks: false,
};

const pathnames = {
  '/about': { en: '/about-us', ru: '/o-nas' },
};

test('development warning is emitted once across success and redirect responses', async () => {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const middleware = createI18nMiddleware({ ...base, alternateLinks: true });
    const success = await middleware(makeRequest('/en/docs'));
    const redirect = await middleware(makeRequest('/docs'));
    assert.equal(success.status, 200);
    assert.equal(redirect.status, 307);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /trustedHosts is not configured/);
  } finally {
    console.warn = originalWarn;
  }
});

test('localeCookie validates plain objects and supports explicit cookie options', async () => {
  assert.throws(
    () => createI18nMiddleware({ ...base, localeCookie: [] }),
    /plain cookie-options object/
  );
  assert.throws(
    () => createI18nMiddleware({ ...base, localeCookie: new Date() }),
    /plain cookie-options object/
  );
  assert.throws(
    () => createI18nMiddleware({ ...base, localeCookie: { name: 'bad name' } }),
    /valid HTTP cookie name/
  );
  assert.throws(
    () => createI18nMiddleware({ ...base, localeCookie: Object.create({ name: 'LANG' }) }),
    /plain cookie-options object/
  );

  const options = Object.assign(Object.create(null), {
    name: 'LANG',
    path: '/app',
    secure: false,
  });
  const middleware = createI18nMiddleware({ ...base, localeCookie: options });
  const response = await middleware(makeRequest('/en/docs'));
  const cookie = response.headers.get('set-cookie') ?? '';
  assert.match(cookie, /LANG=en/);
  assert.match(cookie, /Path=\/app/);
  assert.doesNotMatch(cookie, /; Secure(?:;|$)/i);
});

test('locale detection varies cache responses and cookie writes respect request type', async () => {
  const detected = createI18nMiddleware({
    ...base,
    localePrefix: 'as-needed',
    localeDetection: true,
  });
  const languageRedirect = await detected(makeRequest('/docs', {
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(languageRedirect.headers.get('location'), 'https://example.test/ru/docs');
  assert.match(languageRedirect.headers.get('vary') ?? '', /Accept-Language, Cookie/);
  assert.equal(languageRedirect.headers.get('set-cookie'), null,
    'the Accept-Language choice does not need to be persisted as a cookie');

  const switched = await detected(makeRequest('/en/docs', {
    cookies: { NEXT_LOCALE: 'ru' },
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(switched.headers.get('location'), 'https://example.test/docs');
  assert.match(switched.headers.get('set-cookie') ?? '', /NEXT_LOCALE=en/,
    'a locale-changing redirect persists the new choice even for a router request');

  const noDetection = createI18nMiddleware({ ...base, localeDetection: false });
  const prefixed = await noDetection(makeRequest('/en/docs'));
  assert.equal(prefixed.headers.get('set-cookie'), null,
    'the default cookie is disabled when locale detection is disabled');
  assert.equal(prefixed.headers.get('vary'), null);

  const routerFetch = await detected(makeRequest('/ru/docs', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(routerFetch.headers.get('set-cookie'), null,
    'successful non-document responses do not set a locale cookie');
});

test('request headers support entries-only adapters and client rewrite signals are stripped', async () => {
  const middleware = createI18nMiddleware(base);
  const response = await middleware(makeRequest('/en/docs', {
    headerMode: 'entries',
    headers: {
      'x-next-fluent-rewrite': '/en/docs',
      'x-next-fluent-rewrite-token': 'attacker-controlled',
    },
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-middleware-rewrite'), null);
  assert.equal(response.request.headers.get('x-next-fluent-rewrite'), null);
  assert.equal(response.request.headers.get('x-next-fluent-rewrite-token'), null);
  assert.equal(response.request.headers.get('x-next-locale'), 'en');
});

test('rewrite tokens make localized rewrites idempotent and reject forged second passes', async () => {
  const middleware = createI18nMiddleware({ ...base, pathnames });
  const first = await middleware(makeRequest('/ru/o-nas'));
  assert.equal(first.headers.get('x-middleware-rewrite'), 'https://example.test/ru/about');
  const signal = first.request.headers;
  assert.equal(signal.get('x-next-fluent-rewrite'), '/ru/about');
  assert.ok(signal.get('x-next-fluent-rewrite-token'));

  const second = await middleware(makeRequest('/ru/about', { headers: signal }));
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('location'), null);
  assert.equal(second.headers.get('x-middleware-rewrite'), null);

  const trustedSecondPass = await middleware(makeRequest('/ru/about-us', {
    headers: {
      'x-next-fluent-rewrite': '/ru/about-us',
      'x-next-fluent-rewrite-token': signal.get('x-next-fluent-rewrite-token'),
    },
  }));
  assert.equal(
    trustedSecondPass.headers.get('x-middleware-rewrite'),
    'https://example.test/ru/about',
    'a trusted internal pass can resolve a slug owned by another locale'
  );

  const forged = await middleware(makeRequest('/ru/about', {
    headers: {
      'x-next-fluent-rewrite': '/ru/about',
      'x-next-fluent-rewrite-token': 'not-the-process-token',
    },
  }));
  assert.equal(forged.headers.get('location'), 'https://example.test/ru/o-nas');
});

test('router fetches recognize internal localized targets while documents canonicalize them', async () => {
  const asNeeded = createI18nMiddleware({
    ...base,
    localePrefix: 'as-needed',
    pathnames,
  });
  const routerDefault = await asNeeded(makeRequest('/en/about', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(routerDefault.status, 200);
  assert.equal(routerDefault.headers.get('location'), null);
  const documentDefault = await asNeeded(makeRequest('/en/about'));
  assert.equal(documentDefault.headers.get('location'), 'https://example.test/about-us');

  const never = createI18nMiddleware({
    ...base,
    localePrefix: 'never',
    pathnames,
  });
  const routerNever = await never(makeRequest('/ru/about', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(routerNever.status, 200);
  assert.equal(routerNever.headers.get('location'), null);
  const documentNever = await never(makeRequest('/ru/about'));
  assert.equal(documentNever.headers.get('location'), 'https://example.test/o-nas');
});

test('unique localized slugs infer locale and foreign locale slugs still rewrite internally', async () => {
  const middleware = createI18nMiddleware({
    ...base,
    localePrefix: 'as-needed',
    localeDetection: true,
    pathnames,
  });
  const slug = await middleware(makeRequest('/o-nas', {
    headers: { 'accept-language': 'en' },
  }));
  assert.equal(slug.headers.get('location'), 'https://example.test/ru/o-nas');
  assert.match(slug.headers.get('vary') ?? '', /Accept-Language, Cookie/);
  assert.match(slug.headers.get('set-cookie') ?? '', /NEXT_LOCALE=ru/);

});

test('forwarded public domains and loopback proxies use only trusted host identities', async () => {
  const domains = createI18nMiddleware({
    ...base,
    domains: [
      { domain: 'en.example.test', defaultLocale: 'en', locales: ['en'] },
      { domain: 'ru.example.test', defaultLocale: 'ru', locales: ['ru'] },
    ],
  });
  const crossDomain = await domains(makeRequest('/ru/docs', {
    origin: 'https://backend.internal:3000',
    host: '127.0.0.1:3000',
    headers: { 'x-forwarded-host': 'en.example.test' },
  }));
  assert.equal(crossDomain.headers.get('location'), 'https://ru.example.test/ru/docs');

  const never = createI18nMiddleware({ ...base, localePrefix: 'never' });
  const loopback = await never(makeRequest('/ru/docs', {
    origin: 'https://backend.internal:3000',
    host: '127.0.0.1:3000',
    headers: { 'x-forwarded-host': 'localhost:3000' },
  }));
  assert.equal(loopback.headers.get('location'), 'https://localhost:3000/docs');

  const spoofedLoopback = await never(makeRequest('/ru/docs', {
    origin: 'https://backend.internal:3000',
    host: 'example.test',
    headers: { 'x-forwarded-host': 'localhost:3000' },
  }));
  assert.equal(spoofedLoopback.headers.get('location'), 'https://example.test/docs');
});

test('missing, malformed and backend-only Host values cannot bypass the host policy', async () => {
  const trusted = createI18nMiddleware({
    ...base,
    trustedHosts: ['example.test'],
  });
  const noDirectHost = await trusted(makeRequest('/en/docs', { host: null }));
  assert.equal(noDirectHost.status, 200);

  const backendNotTrusted = createI18nMiddleware({
    ...base,
    trustedHosts: ['example.test'],
  });
  const rejectedBackend = await backendNotTrusted(makeRequest('/en/docs', {
    host: null,
    origin: 'https://backend.internal:3000',
  }));
  assert.equal(rejectedBackend.status, 421);

  const withoutAllowList = createI18nMiddleware(base);
  const malformed = await withoutAllowList(makeRequest('/docs', {
    host: '[',
    origin: 'https://backend.internal:3000',
  }));
  assert.equal(malformed.headers.get('location'), 'https://backend.internal:3000/en/docs');
});

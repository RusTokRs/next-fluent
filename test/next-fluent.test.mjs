import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createFluentBundle,
  createTranslator,
  normalizeLocaleTag,
  matchSupportedLocale,
  resolveAcceptLanguage,
  withKebabKey,
} from '../dist/index.js';

import { createI18nMiddleware } from '../dist/middleware.js';

const stripBidiIsolates = (value) => value.replace(/[\u2068\u2069]/g, '');

test('normalizeLocaleTag handles tags correctly', () => {
  assert.equal(normalizeLocaleTag('en'), 'en');
  assert.equal(normalizeLocaleTag('en_US'), 'en-US');
  assert.equal(normalizeLocaleTag('ru_RU'), 'ru-RU');
  assert.equal(normalizeLocaleTag('pt_BR'), 'pt-BR');
  assert.equal(normalizeLocaleTag(''), undefined);
  assert.equal(normalizeLocaleTag(null), undefined);
});

test('matchSupportedLocale matches exact and base languages', () => {
  const locales = ['en', 'ru'];
  assert.equal(matchSupportedLocale('en', locales), 'en');
  assert.equal(matchSupportedLocale('ru', locales), 'ru');
  assert.equal(matchSupportedLocale('ru-RU', locales), 'ru');
  assert.equal(matchSupportedLocale('en-US', locales), 'en');
  assert.equal(matchSupportedLocale('fr', locales), undefined);
});

test('resolveAcceptLanguage parses quality values', () => {
  const locales = ['en', 'ru'];
  assert.equal(
    resolveAcceptLanguage('ru-RU,ru;q=0.9,en;q=0.8', locales),
    'ru'
  );
  assert.equal(
    resolveAcceptLanguage('fr-FR,fr;q=0.9,en;q=0.8', locales),
    'en'
  );
  assert.equal(resolveAcceptLanguage(null, locales), undefined);
});

test('withKebabKey converts dots to hyphens', () => {
  assert.equal(withKebabKey('app.nav.dashboard'), 'app-nav-dashboard');
  assert.equal(withKebabKey('richText.bold'), 'richText-bold');
  assert.equal(withKebabKey('already-kebab'), 'already-kebab');
});

test('Russian plural forms (one/few/many) evaluate correctly', () => {
  const ftlRu = `
cart-items = { $count ->
    [one] { $count } товар
    [few] { $count } товара
   *[other] { $count } товаров
}
`;
  const bundle = createFluentBundle('ru', ftlRu);
  const t = createTranslator(bundle);

  assert.equal(stripBidiIsolates(t('cart-items', { count: 1 })), '1 товар');
  assert.equal(stripBidiIsolates(t('cart-items', { count: 2 })), '2 товара');
  assert.equal(stripBidiIsolates(t('cart-items', { count: 3 })), '3 товара');
  assert.equal(stripBidiIsolates(t('cart-items', { count: 4 })), '4 товара');
  assert.equal(stripBidiIsolates(t('cart-items', { count: 5 })), '5 товаров');
  assert.equal(stripBidiIsolates(t('cart-items', { count: 11 })), '11 товаров');
  assert.equal(stripBidiIsolates(t('cart-items', { count: 21 })), '21 товар');
  assert.equal(stripBidiIsolates(t('cart-items', { count: 24 })), '24 товара');
});

test('English plural forms evaluate correctly', () => {
  const ftlEn = `
items-count = { $count ->
    [one] { $count } item
   *[other] { $count } items
}
`;
  const bundle = createFluentBundle('en', ftlEn);
  const t = createTranslator(bundle);

  assert.equal(stripBidiIsolates(t('items-count', { count: 1 })), '1 item');
  assert.equal(stripBidiIsolates(t('items-count', { count: 2 })), '2 items');
  assert.equal(stripBidiIsolates(t('items-count', { count: 0 })), '0 items');
});

test('Namespaced translations and variable interpolation', () => {
  const ftl = `
app-nav-dashboard = Dashboard
app-nav-welcome = Welcome, { $name }!
richText-bold = Bold
richText-error-serialize = Preparation failed
`;
  const bundle = createFluentBundle('en', ftl);

  const tNav = createTranslator(bundle, 'app.nav');
  assert.equal(tNav('dashboard'), 'Dashboard');
  assert.equal(stripBidiIsolates(tNav('welcome', { name: 'RusToK' })), 'Welcome, RusToK!');

  const tRich = createTranslator(bundle, 'richText');
  assert.equal(tRich('bold'), 'Bold');
  assert.equal(tRich('error.serialize'), 'Preparation failed');
});

test('bidi isolation is enabled by default and can be explicitly disabled', () => {
  const ftl = 'greeting = مرحبًا، { $name }!';

  const safeBundle = createFluentBundle('ar', ftl);
  const safeT = createTranslator(safeBundle);
  assert.equal(safeT('greeting', { name: 'Alice' }), 'مرحبًا، \u2068Alice\u2069!');

  const legacyBundle = createFluentBundle('ar', ftl, { useIsolating: false });
  const legacyT = createTranslator(legacyBundle);
  assert.equal(legacyT('greeting', { name: 'Alice' }), 'مرحبًا، Alice!');
});

test('t.raw formats attributes and JSON arrays', () => {
  const ftl = `
Storefront-features =
    .item0 = SSR + SEO out of the box
    .item1 = Fast access to GraphQL API
    .item2 = Composable storefronts

Storefront-chips = ["React Query", "Zod", "Tailwind"]
`;
  const bundle = createFluentBundle('en', ftl);
  const t = createTranslator(bundle, 'Storefront');

  const features = t.raw('features');
  assert.deepEqual(features, [
    'SSR + SEO out of the box',
    'Fast access to GraphQL API',
    'Composable storefronts',
  ]);

  const chips = t.raw('chips');
  assert.deepEqual(chips, ['React Query', 'Zod', 'Tailwind']);
});

test('development warning is emitted once across success and redirect responses', {
  skip: process.env.NODE_ENV !== 'development',
}, async () => {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const middleware = createI18nMiddleware({ ...middlewareBase, alternateLinks: true });
    const success = await middleware(makeMiddlewareRequest('/en/docs'));
    const redirect = await middleware(makeMiddlewareRequest('/docs'));
    assert.equal(success.status, 200);
    assert.equal(redirect.status, 307);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /trustedHosts is not configured/);
  } finally {
    console.warn = originalWarn;
  }
});

test('Middleware correctly redirects unlocalized routes to locale prefix', async () => {
  const middleware = createI18nMiddleware({
    locales: ['en', 'ru'],
    defaultLocale: 'en',
  });

  const mockRequest = {
    url: 'https://example.com/',
    nextUrl: {
      pathname: '/',
      search: '',
    },
    cookies: {
      get: () => undefined,
    },
    headers: {
      get: (header) => (header === 'accept-language' ? 'ru' : null),
    },
  };

  const response = await middleware(mockRequest);
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), 'https://example.com/ru');
  assert.equal(response.headers.get('x-next-locale'), 'ru');
});

function makeMiddlewareRequest(pathname, options = {}) {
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

const middlewareBase = {
  locales: ['en', 'ru'],
  defaultLocale: 'en',
  localePrefix: 'always',
  localeDetection: false,
  alternateLinks: false,
};

const middlewarePathnames = {
  '/about': { en: '/about-us', ru: '/o-nas' },
};

test('localeCookie validates plain objects and supports explicit cookie options', async () => {
  assert.throws(
    () => createI18nMiddleware({ ...middlewareBase, localeCookie: [] }),
    /plain cookie-options object/
  );
  assert.throws(
    () => createI18nMiddleware({ ...middlewareBase, localeCookie: new Date() }),
    /plain cookie-options object/
  );
  assert.throws(
    () => createI18nMiddleware({ ...middlewareBase, localeCookie: { name: 'bad name' } }),
    /valid HTTP cookie name/
  );
  assert.throws(
    () => createI18nMiddleware({ ...middlewareBase, localeCookie: Object.create({ name: 'LANG' }) }),
    /plain cookie-options object/
  );

  const options = Object.assign(Object.create(null), {
    name: 'LANG',
    path: '/app',
    secure: false,
  });
  const middleware = createI18nMiddleware({ ...middlewareBase, localeCookie: options });
  const response = await middleware(makeMiddlewareRequest('/en/docs'));
  const cookie = response.headers.get('set-cookie') ?? '';
  assert.match(cookie, /LANG=en/);
  assert.match(cookie, /Path=\/app/);
  assert.doesNotMatch(cookie, /; Secure(?:;|$)/i);
});

test('locale detection varies cache responses and cookie writes respect request type', async () => {
  const detected = createI18nMiddleware({
    ...middlewareBase,
    localePrefix: 'as-needed',
    localeDetection: true,
  });
  const languageRedirect = await detected(makeMiddlewareRequest('/docs', {
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(languageRedirect.headers.get('location'), 'https://example.test/ru/docs');
  assert.match(languageRedirect.headers.get('vary') ?? '', /Accept-Language, Cookie/);
  assert.equal(languageRedirect.headers.get('set-cookie'), null,
    'the Accept-Language choice does not need to be persisted as a cookie');

  const switched = await detected(makeMiddlewareRequest('/en/docs', {
    cookies: { NEXT_LOCALE: 'ru' },
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(switched.headers.get('location'), 'https://example.test/docs');
  assert.match(switched.headers.get('set-cookie') ?? '', /NEXT_LOCALE=en/,
    'a locale-changing redirect persists the new choice even for a router request');

  const noDetection = createI18nMiddleware({ ...middlewareBase, localeDetection: false });
  const prefixed = await noDetection(makeMiddlewareRequest('/en/docs'));
  assert.equal(prefixed.headers.get('set-cookie'), null,
    'the default cookie is disabled when locale detection is disabled');
  assert.equal(prefixed.headers.get('vary'), null);

  const routerFetch = await detected(makeMiddlewareRequest('/ru/docs', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(routerFetch.headers.get('set-cookie'), null,
    'successful non-document responses do not set a locale cookie');
});

test('request headers support entries-only adapters and client rewrite signals are stripped', async () => {
  const middleware = createI18nMiddleware(middlewareBase);
  const response = await middleware(makeMiddlewareRequest('/en/docs', {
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
  const middleware = createI18nMiddleware({ ...middlewareBase, pathnames: middlewarePathnames });
  const first = await middleware(makeMiddlewareRequest('/ru/o-nas'));
  assert.equal(first.headers.get('x-middleware-rewrite'), 'https://example.test/ru/about');
  const signal = first.request.headers;
  assert.equal(signal.get('x-next-fluent-rewrite'), '/ru/about');
  assert.ok(signal.get('x-next-fluent-rewrite-token'));

  const second = await middleware(makeMiddlewareRequest('/ru/about', { headers: signal }));
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('location'), null);
  assert.equal(second.headers.get('x-middleware-rewrite'), null);

  const trustedSecondPass = await middleware(makeMiddlewareRequest('/ru/about-us', {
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

  const forged = await middleware(makeMiddlewareRequest('/ru/about', {
    headers: {
      'x-next-fluent-rewrite': '/ru/about',
      'x-next-fluent-rewrite-token': 'not-the-process-token',
    },
  }));
  assert.equal(forged.headers.get('location'), 'https://example.test/ru/o-nas');
});

test('router fetches recognize internal localized targets while documents canonicalize them', async () => {
  const asNeeded = createI18nMiddleware({
    ...middlewareBase,
    localePrefix: 'as-needed',
    pathnames: middlewarePathnames,
  });
  const routerDefault = await asNeeded(makeMiddlewareRequest('/en/about', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(routerDefault.status, 200);
  assert.equal(routerDefault.headers.get('location'), null);
  const documentDefault = await asNeeded(makeMiddlewareRequest('/en/about'));
  assert.equal(documentDefault.headers.get('location'), 'https://example.test/about-us');

  const never = createI18nMiddleware({
    ...middlewareBase,
    localePrefix: 'never',
    pathnames: middlewarePathnames,
  });
  const routerNever = await never(makeMiddlewareRequest('/ru/about', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(routerNever.status, 200);
  assert.equal(routerNever.headers.get('location'), null);
  const documentNever = await never(makeMiddlewareRequest('/ru/about'));
  assert.equal(documentNever.headers.get('location'), 'https://example.test/o-nas');
});

test('unique localized slugs infer locale', async () => {
  const middleware = createI18nMiddleware({
    ...middlewareBase,
    localePrefix: 'as-needed',
    localeDetection: true,
    pathnames: middlewarePathnames,
  });
  const slug = await middleware(makeMiddlewareRequest('/o-nas', {
    headers: { 'accept-language': 'en' },
  }));
  assert.equal(slug.headers.get('location'), 'https://example.test/ru/o-nas');
  assert.match(slug.headers.get('vary') ?? '', /Accept-Language, Cookie/);
  assert.match(slug.headers.get('set-cookie') ?? '', /NEXT_LOCALE=ru/);
});

test('forwarded public domains and loopback proxies use only trusted host identities', async () => {
  const domains = createI18nMiddleware({
    ...middlewareBase,
    domains: [
      { domain: 'en.example.test', defaultLocale: 'en', locales: ['en'] },
      { domain: 'ru.example.test', defaultLocale: 'ru', locales: ['ru'] },
    ],
  });
  const crossDomain = await domains(makeMiddlewareRequest('/ru/docs', {
    origin: 'https://backend.internal:3000',
    host: '127.0.0.1:3000',
    headers: { 'x-forwarded-host': 'en.example.test' },
  }));
  assert.equal(crossDomain.headers.get('location'), 'https://ru.example.test/ru/docs');

  const never = createI18nMiddleware({ ...middlewareBase, localePrefix: 'never' });
  const loopback = await never(makeMiddlewareRequest('/ru/docs', {
    origin: 'https://backend.internal:3000',
    host: '127.0.0.1:3000',
    headers: { 'x-forwarded-host': 'localhost:3000' },
  }));
  assert.equal(loopback.headers.get('location'), 'https://localhost:3000/docs');

  const spoofedLoopback = await never(makeMiddlewareRequest('/ru/docs', {
    origin: 'https://backend.internal:3000',
    host: 'example.test',
    headers: { 'x-forwarded-host': 'localhost:3000' },
  }));
  assert.equal(spoofedLoopback.headers.get('location'), 'https://example.test/docs');
});

test('missing, malformed and backend-only Host values cannot bypass the host policy', async () => {
  const trusted = createI18nMiddleware({
    ...middlewareBase,
    trustedHosts: ['example.test'],
  });
  const noDirectHost = await trusted(makeMiddlewareRequest('/en/docs', { host: null }));
  assert.equal(noDirectHost.status, 200);

  const backendNotTrusted = createI18nMiddleware({
    ...middlewareBase,
    trustedHosts: ['example.test'],
  });
  const rejectedBackend = await backendNotTrusted(makeMiddlewareRequest('/en/docs', {
    host: null,
    origin: 'https://backend.internal:3000',
  }));
  assert.equal(rejectedBackend.status, 421);

  const withoutAllowList = createI18nMiddleware(middlewareBase);
  const malformed = await withoutAllowList(makeMiddlewareRequest('/docs', {
    host: '[',
    origin: 'https://backend.internal:3000',
  }));
  assert.equal(malformed.headers.get('location'), 'https://backend.internal:3000/en/docs');
});

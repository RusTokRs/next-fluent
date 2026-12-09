import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createI18nMiddleware, normalizeHostForMatching } from '../dist/middleware.js';

const BASE = {
  locales: ['en', 'ru'],
  defaultLocale: 'en',
  localePrefix: 'always',
  localeDetection: false,
  alternateLinks: false,
};

function makeRequest(pathname, options = {}) {
  const origin = options.origin ?? 'https://example.test';
  const url = new URL(pathname, origin);
  const requestHeaders = new Headers();
  const host = Object.hasOwn(options, 'host') ? options.host : url.host;
  if (host !== null) requestHeaders.set('host', host);
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    requestHeaders.set(name, value);
  }

  const nextUrl = { pathname: url.pathname, search: url.search };
  if (options.basePath !== undefined) nextUrl.basePath = options.basePath;

  const headers = { get: (name) => requestHeaders.get(name) };
  if (options.headerMode === 'entries') headers.entries = () => requestHeaders.entries();
  else if (options.headerMode !== 'none') {
    headers.forEach = (callback) =>
      requestHeaders.forEach((value, name) => callback(value, name));
  }

  const cookies = new Map(Object.entries(options.cookies ?? {}));
  return {
    url: url.href,
    nextUrl,
    headers,
    cookies: {
      get(name) {
        const value = cookies.get(name);
        return value === undefined ? undefined : { value };
      },
    },
  };
}

test('middleware environment detection is safe without a process global', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'process');
  assert.ok(descriptor?.configurable);
  let middleware;
  try {
    Object.defineProperty(globalThis, 'process', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    middleware = createI18nMiddleware(BASE);
  } finally {
    Object.defineProperty(globalThis, 'process', descriptor);
  }
  assert.equal(typeof middleware, 'function');
});

test('development warning for an untrusted Host is emitted once per module', async () => {
  const previousEnv = process.env.NODE_ENV;
  const warnings = [];
  const previousWarn = console.warn;
  process.env.NODE_ENV = 'development';
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const middleware = createI18nMiddleware({
      ...BASE,
      alternateLinks: true,
    });
    await middleware(makeRequest('/docs'));
    await middleware(makeRequest('/en/docs'));
  } finally {
    console.warn = previousWarn;
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /trustedHosts is not configured/);
});

test('middleware validates cookie options and preserves explicit cookie settings', async () => {
  assert.throws(
    () => createI18nMiddleware({ ...BASE, localeCookie: [] }),
    /plain cookie-options object/
  );
  assert.throws(
    () => createI18nMiddleware({ ...BASE, localeCookie: new Date() }),
    /plain cookie-options object/
  );
  assert.throws(
    () => createI18nMiddleware({ ...BASE, localeCookie: null }),
    /plain cookie-options object/
  );
  assert.throws(
    () => createI18nMiddleware({ ...BASE, localeCookie: 1 }),
    /plain cookie-options object/
  );
  assert.throws(
    () => createI18nMiddleware({ ...BASE, localeCookie: { name: 1 } }),
    /valid HTTP cookie name/
  );
  assert.throws(
    () => createI18nMiddleware({ ...BASE, localeCookie: { name: 'bad name' } }),
    /valid HTTP cookie name/
  );
  assert.throws(
    () => createI18nMiddleware({
      ...BASE,
      localeCookie: Object.create({ name: 'LANG' }),
    }),
    /plain cookie-options object/
  );

  const options = Object.assign(Object.create(null), {
    name: 'LANG',
    path: '/app',
    secure: false,
  });
  const middleware = createI18nMiddleware({ ...BASE, localeCookie: options });
  const response = await middleware(makeRequest('/en/docs'));
  const cookie = response.headers.get('set-cookie') ?? '';
  assert.match(cookie, /LANG=en/);
  assert.match(cookie, /Path=\/app/);
  assert.doesNotMatch(cookie, /; Secure(?:;|$)/i);
});

test('middleware enforces trusted hosts and parses default ports and malformed authorities', async () => {
  const middleware = createI18nMiddleware({
    ...BASE,
    trustedHosts: ['example.test'],
  });

  const foreign = await middleware(makeRequest('/en/docs', {
    origin: 'https://example.test',
    host: 'evil.test',
  }));
  assert.equal(foreign.status, 421);

  const missingDirectHost = await middleware(makeRequest('/en/docs', {
    origin: 'https://example.test',
    host: null,
  }));
  assert.equal(missingDirectHost.status, 200);

  const defaultPort = await middleware(makeRequest('/docs', {
    origin: 'https://backend.internal:3000',
    host: 'example.test:443',
  }));
  assert.equal(defaultPort.headers.get('location'), 'https://example.test/en/docs');

  const malformed = await middleware(makeRequest('/docs', {
    origin: 'https://backend.internal:3000',
    host: '[',
  }));
  assert.equal(malformed.status, 421);

  const malformedWithoutAllowList = await createI18nMiddleware(BASE)(
    makeRequest('/docs', {
      origin: 'https://backend.internal:3000',
      host: '[',
    })
  );
  assert.equal(
    malformedWithoutAllowList.headers.get('location'),
    'https://backend.internal:3000/en/docs'
  );
});

test('forwarded hosts are trusted only through the configured domain or a loopback proxy', async () => {
  const domains = createI18nMiddleware({
    ...BASE,
    trustedHosts: ['backend.internal', 'public.example.test'],
    domains: [{
      domain: 'public.example.test',
      defaultLocale: 'en',
      locales: ['en', 'ru'],
    }],
  });
  const forwarded = await domains(makeRequest('/ru/docs', {
    origin: 'https://backend.internal',
    host: 'backend.internal',
    headers: { 'x-forwarded-host': 'public.example.test' },
  }));
  assert.equal(forwarded.status, 200);

  const unlistedForwarded = await domains(makeRequest('/docs', {
    origin: 'https://backend.internal',
    host: 'backend.internal',
    headers: { 'x-forwarded-host': 'unlisted.example.test' },
  }));
  assert.equal(unlistedForwarded.headers.get('location'), 'https://backend.internal/en/docs');

  const spoofed = await domains(makeRequest('/ru/docs', {
    origin: 'https://evil.test',
    host: 'evil.test',
    headers: { 'x-forwarded-host': 'public.example.test' },
  }));
  assert.equal(spoofed.status, 421);

  const domainForwardedButNotExplicitlyTrusted = createI18nMiddleware({
    ...BASE,
    trustedHosts: ['backend.internal'],
    domains: [{
      domain: 'public.example.test',
      defaultLocale: 'en',
      locales: ['en', 'ru'],
    }],
  });
  const rejectedForwardedDomain = await domainForwardedButNotExplicitlyTrusted(
    makeRequest('/ru/docs', {
      origin: 'https://backend.internal',
      host: 'backend.internal',
      headers: { 'x-forwarded-host': 'public.example.test' },
    })
  );
  assert.equal(rejectedForwardedDomain.status, 421);

  const loopback = createI18nMiddleware(BASE);
  const localProxy = await loopback(makeRequest('/docs', {
    origin: 'http://127.0.0.1:3000',
    host: '127.0.0.1:3000',
    headers: { 'x-forwarded-host': 'localhost:3000' },
  }));
  assert.equal(localProxy.headers.get('location'), 'http://localhost:3000/en/docs');

  const publicSpoof = await loopback(makeRequest('/docs', {
    origin: 'https://backend.internal:3000',
    host: 'example.test',
    headers: { 'x-forwarded-host': 'localhost:3000' },
  }));
  assert.equal(publicSpoof.headers.get('location'), 'https://example.test/en/docs');
});

test('domain routing redirects a locale prefix to the domain that serves it', async () => {
  const middleware = createI18nMiddleware({
    ...BASE,
    domains: [
      { domain: 'en.example.test', defaultLocale: 'en', locales: ['en'] },
      { domain: 'ru.example.test', defaultLocale: 'ru', locales: ['ru'] },
    ],
  });
  const response = await middleware(makeRequest('/ru/docs', {
    origin: 'https://internal.test',
    host: 'en.example.test',
  }));
  assert.equal(response.headers.get('location'), 'https://ru.example.test/ru/docs');

  const sameDomainDefaultPath = await middleware(makeRequest('/docs', {
    origin: 'https://internal.test',
    host: 'en.example.test',
  }));
  assert.equal(
    sameDomainDefaultPath.headers.get('location'),
    'https://en.example.test/en/docs'
  );

  const perDomainPrefix = createI18nMiddleware({
    ...BASE,
    localePrefix: 'never',
    domains: [
      {
        domain: 'en.example.test',
        defaultLocale: 'en',
        locales: ['en'],
        localePrefix: 'never',
      },
      {
        domain: 'ru.example.test',
        defaultLocale: 'ru',
        locales: ['ru'],
        localePrefix: { mode: 'always', prefixes: { ru: '/russian' } },
      },
    ],
  });
  const discoveredForeignPrefix = await perDomainPrefix(makeRequest('/russian/docs', {
    origin: 'https://internal.test',
    host: 'en.example.test',
  }));
  assert.equal(
    discoveredForeignPrefix.headers.get('location'),
    'https://ru.example.test/russian/docs'
  );

  const domainDerivedTrust = createI18nMiddleware({
    ...BASE,
    domains: [{
      domain: 'public.example.test',
      defaultLocale: 'en',
      locales: ['en', 'ru'],
    }],
  });
  const forwardedDomain = await domainDerivedTrust(makeRequest('/ru/docs', {
    origin: 'https://backend.internal',
    host: 'backend.internal',
    headers: { 'x-forwarded-host': 'public.example.test' },
  }));
  assert.equal(forwardedDomain.status, 200);

  const asNeededDefaultDomain = createI18nMiddleware({
    ...BASE,
    domains: [
      {
        domain: 'en.example.test',
        defaultLocale: 'en',
        locales: ['en'],
        localePrefix: 'never',
      },
      {
        domain: 'ru.example.test',
        defaultLocale: 'ru',
        locales: ['ru'],
        localePrefix: 'as-needed',
      },
    ],
  });
  const defaultLocaleRedirect = await asNeededDefaultDomain(makeRequest('/ru/docs', {
    origin: 'https://internal.test',
    host: 'en.example.test',
  }));
  assert.equal(defaultLocaleRedirect.headers.get('location'), 'https://ru.example.test/docs');
});

test('all locale-prefix strategies preserve their redirect and rewrite contracts', async () => {
  const never = createI18nMiddleware({
    ...BASE,
    localePrefix: 'never',
    localeDetection: true,
  });
  const neverResponse = await never(makeRequest('/docs', {
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(neverResponse.status, 200);
  assert.equal(neverResponse.request.headers.get('x-next-locale'), 'ru');
  assert.match(neverResponse.headers.get('vary') ?? '', /Accept-Language, Cookie/);

  const asNeeded = createI18nMiddleware({
    ...BASE,
    localePrefix: 'as-needed',
  });
  const defaultPrefix = await asNeeded(makeRequest('/en/docs'));
  assert.equal(defaultPrefix.headers.get('location'), 'https://example.test/docs');
  const nonDefaultPrefix = await asNeeded(makeRequest('/ru/docs'));
  assert.equal(nonDefaultPrefix.status, 200);
  assert.equal(nonDefaultPrefix.headers.get('x-next-locale'), 'ru');

  const detected = createI18nMiddleware({
    ...BASE,
    localePrefix: 'as-needed',
    localeDetection: true,
  });
  const preferred = await detected(makeRequest('/docs', {
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(preferred.headers.get('location'), 'https://example.test/ru/docs');

  const always = createI18nMiddleware(BASE);
  const missingPrefix = await always(makeRequest('/docs'));
  assert.equal(missingPrefix.headers.get('location'), 'https://example.test/en/docs');
  const existingPrefix = await always(makeRequest('/en/docs'));
  assert.equal(existingPrefix.status, 200);

  const asNeededWithPathnames = createI18nMiddleware({
    ...BASE,
    localePrefix: 'as-needed',
    pathnames: { '/about': { en: '/about-us', ru: '/o-nas' } },
  });
  const routerInternalTarget = await asNeededWithPathnames(makeRequest('/en/about', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(routerInternalTarget.status, 200);
  assert.equal(routerInternalTarget.headers.get('location'), null);

  const defaultRouterRewrite = await detected(makeRequest('/docs', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  const defaultRouterSecondPass = await detected(makeRequest('/en/docs', {
    headers: Object.fromEntries(defaultRouterRewrite.request.headers.entries()),
  }));
  assert.equal(defaultRouterSecondPass.status, 200);

  const neverPrefixed = await never(makeRequest('/ru/docs'));
  assert.equal(neverPrefixed.headers.get('location'), 'https://example.test/docs');

  const neverRewriteSecondPass = await never(makeRequest('/ru/docs', {
    headers: Object.fromEntries(neverResponse.request.headers.entries()),
  }));
  assert.equal(neverRewriteSecondPass.status, 200);
});

test('localized slugs rewrite, infer locale and canonicalize in each prefix mode', async () => {
  const pathnames = {
    '/about': { en: '/about-us', ru: '/o-nas' },
  };

  const always = createI18nMiddleware({ ...BASE, pathnames });
  const localized = await always(makeRequest('/ru/o-nas'));
  assert.equal(
    localized.headers.get('x-middleware-rewrite'),
    'https://example.test/ru/about'
  );

  const firstPass = await createI18nMiddleware({
    ...BASE,
    pathnames,
  })(makeRequest('/ru/o-nas'));
  assert.equal(
    firstPass.headers.get('x-middleware-rewrite'),
    'https://example.test/ru/about'
  );

  const otherLocalePathnames = {
    '/other': { en: '/about', ru: '/other-ru' },
  };
  const crossLocaleRewrite = await createI18nMiddleware({
    ...BASE,
    pathnames: otherLocalePathnames,
  })(makeRequest('/ru/about', {
    headers: Object.fromEntries(firstPass.request.headers.entries()),
  }));
  assert.equal(crossLocaleRewrite.status, 200);
  assert.equal(
    crossLocaleRewrite.headers.get('x-middleware-rewrite'),
    'https://example.test/ru/other'
  );

  const routerInternal = await always(makeRequest('/en/about', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(routerInternal.status, 200);
  assert.equal(routerInternal.headers.get('location'), null);

  const canonicalDocument = await always(makeRequest('/ru/about-us'));
  assert.equal(
    canonicalDocument.headers.get('location'),
    'https://example.test/ru/o-nas'
  );

  const asNeeded = createI18nMiddleware({
    ...BASE,
    localePrefix: 'as-needed',
    pathnames,
  });
  const canonicalDefault = await asNeeded(makeRequest('/about'));
  assert.equal(
    canonicalDefault.headers.get('location'),
    'https://example.test/about-us'
  );
  const canonicalNonDefault = await asNeeded(makeRequest('/ru/about-us'));
  assert.equal(
    canonicalNonDefault.headers.get('location'),
    'https://example.test/ru/o-nas'
  );

  const inferred = createI18nMiddleware({
    ...BASE,
    localePrefix: 'as-needed',
    localeDetection: true,
    pathnames,
  });
  const uniqueSlug = await inferred(makeRequest('/o-nas', {
    headers: { 'accept-language': 'en' },
  }));
  assert.equal(uniqueSlug.headers.get('location'), 'https://example.test/ru/o-nas');
});

test('cookie writes distinguish document responses, router fetches and locale switches', async () => {
  const middleware = createI18nMiddleware({
    ...BASE,
    localePrefix: 'as-needed',
    localeDetection: true,
  });

  const document = await middleware(makeRequest('/ru/docs', {
    headers: { 'sec-fetch-dest': 'document' },
  }));
  assert.match(document.headers.get('set-cookie') ?? '', /NEXT_LOCALE=ru/);

  const router = await middleware(makeRequest('/ru/docs', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(router.headers.get('set-cookie'), null);

  const switched = await middleware(makeRequest('/en/docs', {
    cookies: { NEXT_LOCALE: 'ru' },
    headers: { 'sec-fetch-dest': 'document' },
  }));
  assert.equal(switched.headers.get('location'), 'https://example.test/docs');
  assert.match(switched.headers.get('set-cookie') ?? '', /NEXT_LOCALE=en/);
});

test('middleware supports basePath in both NextRequest representations', async () => {
  const middleware = createI18nMiddleware({
    ...BASE,
    basePath: '/app',
  });

  const inline = await middleware(makeRequest('/app/docs'));
  assert.equal(inline.headers.get('location'), 'https://example.test/app/en/docs');

  const separated = await middleware(makeRequest('/docs', { basePath: '/app' }));
  assert.equal(separated.headers.get('location'), 'https://example.test/app/en/docs');
});

test('middleware supports entries-only headers and builds alternate links on trusted origins', async () => {
  const middleware = createI18nMiddleware({
    ...BASE,
    trustedHosts: ['example.test'],
    alternateLinks: true,
  });
  const entriesOnly = await middleware(makeRequest('/en/docs', {
    headerMode: 'entries',
    headers: {
      'x-next-fluent-rewrite': '/en/docs',
      'x-next-fluent-rewrite-token': 'client-forged',
    },
  }));
  assert.equal(entriesOnly.status, 200);
  assert.equal(entriesOnly.request.headers.get('x-next-fluent-rewrite'), null);
  assert.equal(entriesOnly.request.headers.get('x-next-fluent-rewrite-token'), null);
  assert.ok(entriesOnly.headers.get('link'));

  const noHeaderIterator = await middleware(makeRequest('/en/docs', {
    headerMode: 'none',
  }));
  assert.equal(noHeaderIterator.request.headers.get('x-next-locale'), 'en');
});


test('middleware covers cross-locale route mapping and per-domain prefix fallbacks', async () => {
  const pathnames = {
    '/about': { en: '/about-us', ru: '/o-nas' },
  };

  const never = createI18nMiddleware({
    ...BASE,
    localePrefix: 'never',
    localeDetection: true,
    pathnames,
  });
  const canonical = await never(makeRequest('/about', {
    headers: { 'accept-language': 'en' },
  }));
  assert.equal(canonical.headers.get('location'), 'https://example.test/about-us');

  const crossLocaleSlug = await never(makeRequest('/about-us', {
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(crossLocaleSlug.status, 307);
  assert.equal(crossLocaleSlug.headers.get('location'), 'https://example.test/o-nas');

  const localizedSlug = await never(makeRequest('/o-nas', {
    headers: { 'accept-language': 'en' },
  }));
  assert.equal(localizedSlug.status, 200);
  assert.equal(
    localizedSlug.headers.get('x-middleware-rewrite'),
    'https://example.test/ru/about'
  );

  const neverRouterTarget = await never(makeRequest('/ru/about', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(neverRouterTarget.status, 200);
  assert.equal(neverRouterTarget.headers.get('location'), null);

  const asNeeded = createI18nMiddleware({
    ...BASE,
    localePrefix: 'as-needed',
    pathnames,
  });
  const nonDefaultRouterTarget = await asNeeded(makeRequest('/ru/about', {
    headers: { 'sec-fetch-dest': 'empty' },
  }));
  assert.equal(nonDefaultRouterTarget.status, 200);
  assert.equal(nonDefaultRouterTarget.headers.get('location'), null);

  const perDomainPrefix = createI18nMiddleware({
    ...BASE,
    localePrefix: 'never',
    domains: [
      {
        domain: 'en.example.test',
        defaultLocale: 'en',
        locales: ['en'],
        localePrefix: 'never',
      },
      {
        domain: 'ru.example.test',
        defaultLocale: 'ru',
        locales: ['ru'],
        localePrefix: { mode: 'always', prefixes: { ru: '/russian' } },
      },
    ],
  });
  const discoveredForeignPrefix = await perDomainPrefix(makeRequest('/russian/docs', {
    origin: 'https://internal.test',
    host: 'en.example.test',
  }));
  assert.equal(
    discoveredForeignPrefix.headers.get('location'),
    'https://ru.example.test/russian/docs'
  );
});


test('production middleware requires trusted hosts and defaults locale cookies to Secure', async () => {
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.throws(
      () => createI18nMiddleware(BASE),
      /trustedHosts.*required in production/
    );
    assert.doesNotThrow(() => createI18nMiddleware({
      ...BASE,
      domains: [{ domain: 'example.test', defaultLocale: 'en', locales: ['en', 'ru'] }],
    }));

    const middleware = createI18nMiddleware({
      ...BASE,
      localeDetection: true,
      trustedHosts: ['example.test'],
    });
    const response = await middleware(makeRequest('/ru/docs', {
      origin: 'https://example.test',
      headers: { 'sec-fetch-dest': 'document' },
    }));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('set-cookie') ?? '', /; Secure(?:;|$)/i);
  } finally {
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
  }
});
test('middleware accepts direct, forwarded, dotted and absent Host variants safely', async () => {
  assert.equal(normalizeHostForMatching('example.test.'), 'example.test');
  assert.equal(normalizeHostForMatching('malformed:authority:tail'), 'malformed:authority:tail');

  const malformed = await createI18nMiddleware(BASE)(makeRequest('/en/docs', {
    origin: 'https://internal.test',
    host: 'not a valid host',
  }));
  assert.equal(malformed.status, 200);

  const nonCanonicalPort = await createI18nMiddleware(BASE)(makeRequest('/en/docs', {
    origin: 'https://internal.test',
    host: 'internal.test:0443',
  }));
  assert.equal(nonCanonicalPort.status, 200);

  const middleware = createI18nMiddleware({
    locales: ['en', 'ru'],
    defaultLocale: 'en',
    localePrefix: 'always',
    localeDetection: false,
    alternateLinks: false,
    trustedHosts: ['backend.internal', 'public.example.test', 'localhost', '127.0.0.1'],
    domains: [{
      domain: 'public.example.test',
      defaultLocale: 'en',
      locales: ['en', 'ru'],
    }],
  });

  const sameHost = await middleware(makeRequest('/en/docs', {
    origin: 'https://backend.internal',
    host: 'backend.internal',
    headers: { 'x-forwarded-host': 'backend.internal' },
  }));
  assert.equal(sameHost.status, 200);

  const trustedProxy = await middleware(makeRequest('/en/docs', {
    origin: 'https://backend.internal',
    host: 'backend.internal',
    headers: { 'x-forwarded-host': 'public.example.test' },
  }));
  assert.equal(trustedProxy.status, 200);

  const dotted = await middleware(makeRequest('/en/docs', {
    origin: 'https://backend.internal',
    host: 'public.example.test.',
  }));
  assert.equal(dotted.status, 200);

  const absentHost = await middleware(makeRequest('/en/docs', {
    origin: 'https://backend.internal',
    host: null,
    headers: { 'x-forwarded-host': 'public.example.test' },
  }));
  assert.equal(absentHost.status, 200);
});

test('cookie detection honors custom-name fallback, explicit opt-in and existing choices', async () => {
  const explicitUrlCookie = createI18nMiddleware({
    ...BASE,
    localeCookie: true,
  });
  const explicitResponse = await explicitUrlCookie(makeRequest('/ru/docs'));
  assert.match(explicitResponse.headers.get('set-cookie') ?? '', /NEXT_LOCALE=ru/);

  const detected = createI18nMiddleware({
    ...BASE,
    localePrefix: 'as-needed',
    localeDetection: true,
    cookieName: 'LANG',
    localeCookie: true,
  });
  const fallbackCookie = await detected(makeRequest('/docs', {
    cookies: { NEXT_LOCALE: 'ru' },
    headers: { 'accept-language': 'en' },
  }));
  assert.equal(fallbackCookie.headers.get('location'), 'https://example.test/ru/docs');
  assert.match(fallbackCookie.headers.get('set-cookie') ?? '', /LANG=ru/);

  const existingChoice = await detected(makeRequest('/ru/docs', {
    cookies: { LANG: 'ru' },
    headers: { 'accept-language': 'en' },
  }));
  assert.equal(existingChoice.headers.get('set-cookie'), null);

  const headerChoice = await detected(makeRequest('/ru/docs', {
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(headerChoice.headers.get('set-cookie'), null);
});

test('slug inference respects cookie precedence, default slugs and ambiguous ownership', async () => {
  const middleware = createI18nMiddleware({
    locales: ['en', 'ru'],
    defaultLocale: 'en',
    localePrefix: 'as-needed',
    localeDetection: true,
    alternateLinks: false,
    pathnames: {
      '/about': { en: '/about-us', ru: '/o-nas' },
      '/shared': { en: '/shared', ru: '/shared' },
    },
  });

  const uniqueSlug = await middleware(makeRequest('/o-nas', {
    headers: { 'accept-language': 'en' },
  }));
  assert.equal(uniqueSlug.headers.get('location'), 'https://example.test/ru/o-nas');

  const defaultSlugDoesNotOverrideLanguage = await middleware(makeRequest('/about-us', {
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(defaultSlugDoesNotOverrideLanguage.headers.get('location'), 'https://example.test/ru/o-nas');

  const ambiguousSlugUsesLanguage = await middleware(makeRequest('/shared', {
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(ambiguousSlugUsesLanguage.headers.get('location'), 'https://example.test/ru/shared');

  const cookieWins = await middleware(makeRequest('/o-nas', {
    cookies: { NEXT_LOCALE: 'en' },
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(cookieWins.headers.get('location'), 'https://example.test/about-us');
});

test('middleware rewrites default-locale slugs in never mode and omits ambiguous alternates', async () => {
  const pathnames = {
    '/about': { en: '/about-us', ru: '/o-nas' },
  };
  const never = createI18nMiddleware({
    ...BASE,
    localePrefix: 'never',
    pathnames,
  });
  const localized = await never(makeRequest('/about-us'));
  assert.equal(localized.headers.get('x-middleware-rewrite'), 'https://example.test/en/about');

  const ambiguous = createI18nMiddleware({
    ...BASE,
    localePrefix: 'never',
    alternateLinks: true,
  });
  const response = await ambiguous(makeRequest('/docs'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('link'), null);
});

test('foreign locale prefixes without a configured target domain do not invent a destination', async () => {
  const middleware = createI18nMiddleware({
    locales: ['en', 'ru'],
    defaultLocale: 'en',
    localePrefix: 'always',
    localeDetection: false,
    alternateLinks: false,
    trustedHosts: ['en.example.test'],
    domains: [{ domain: 'en.example.test', defaultLocale: 'en', locales: ['en'] }],
  });
  const response = await middleware(makeRequest('/ru/docs', {
    origin: 'https://en.example.test',
    host: 'en.example.test',
  }));
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('location'), 'https://en.example.test/en/ru/docs');
});



test('root redirects resolve against the origin rather than the current request path', async () => {
  const never = createI18nMiddleware({
    ...BASE,
    localePrefix: 'never',
    localeDetection: true,
    pathnames: {
      '/home': { en: '/welcome', ru: '/' },
    },
  });
  const neverRoot = await never(makeRequest('/welcome?tab=1', {
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(neverRoot.status, 307);
  assert.equal(neverRoot.headers.get('location'), 'https://example.test/?tab=1');

  const asNeeded = createI18nMiddleware({
    ...BASE,
    localePrefix: 'as-needed',
    localeDetection: true,
    pathnames: {
      '/home': { en: '/', ru: '/welcome' },
    },
  });
  const asNeededRoot = await asNeeded(makeRequest('/welcome?tab=1', {
    cookies: { NEXT_LOCALE: 'en' },
    headers: { 'accept-language': 'ru' },
  }));
  assert.equal(asNeededRoot.status, 307);
  assert.equal(asNeededRoot.headers.get('location'), 'https://example.test/?tab=1');
});

test('root paths cover locale-prefix strategies and domain redirects', async () => {
  const never = createI18nMiddleware({ ...BASE, localePrefix: 'never', localeDetection: true });
  const neverRoot = await never(makeRequest('/', { headers: { 'accept-language': 'ru' } }));
  assert.equal(neverRoot.headers.get('x-middleware-rewrite'), 'https://example.test/ru');

  const asNeeded = createI18nMiddleware({ ...BASE, localePrefix: 'as-needed' });
  const asNeededRoot = await asNeeded(makeRequest('/'));
  assert.equal(asNeededRoot.headers.get('x-middleware-rewrite'), 'https://example.test/en');
  const defaultPrefix = await asNeeded(makeRequest('/en'));
  assert.equal(defaultPrefix.headers.get('location'), 'https://example.test/');
  const nonDefaultPrefix = await asNeeded(makeRequest('/ru'));
  assert.equal(nonDefaultPrefix.status, 200);
  assert.equal(nonDefaultPrefix.headers.get('x-middleware-rewrite'), null);

  const detectedAsNeeded = createI18nMiddleware({ ...BASE, localePrefix: 'as-needed', localeDetection: true });
  const nonDefaultRoot = await detectedAsNeeded(makeRequest('/', { headers: { 'accept-language': 'ru' } }));
  assert.equal(nonDefaultRoot.headers.get('location'), 'https://example.test/ru');

  const customAsNeeded = createI18nMiddleware({
    ...BASE,
    localePrefix: { mode: 'as-needed', prefixes: { ru: '/russian' } },
  });
  const internalCustomPrefix = await customAsNeeded(makeRequest('/ru'));
  assert.equal(internalCustomPrefix.headers.get('location'), 'https://example.test/russian');
  const publicCustomPrefix = await customAsNeeded(makeRequest('/russian'));
  assert.equal(publicCustomPrefix.headers.get('x-middleware-rewrite'), 'https://example.test/ru');

  const always = createI18nMiddleware(BASE);
  const alwaysRoot = await always(makeRequest('/'));
  assert.equal(alwaysRoot.headers.get('location'), 'https://example.test/en');
  const prefixedAlwaysRoot = await always(makeRequest('/en'));
  assert.equal(prefixedAlwaysRoot.status, 200);
  assert.equal(prefixedAlwaysRoot.headers.get('x-middleware-rewrite'), null);

  const customAlways = createI18nMiddleware({
    ...BASE,
    localePrefix: { mode: 'always', prefixes: { en: '/english', ru: '/russian' } },
  });
  const internalAlwaysPrefix = await customAlways(makeRequest('/en'));
  assert.equal(internalAlwaysPrefix.headers.get('location'), 'https://example.test/english');
  const publicAlwaysPrefix = await customAlways(makeRequest('/english'));
  assert.equal(publicAlwaysPrefix.headers.get('x-middleware-rewrite'), 'https://example.test/en');

  const domains = createI18nMiddleware({
    ...BASE,
    domains: [
      { domain: 'en.example.test', defaultLocale: 'en', locales: ['en'], localePrefix: 'always' },
      { domain: 'public.example.test', defaultLocale: 'en', locales: ['en', 'ru'], localePrefix: 'as-needed' },
    ],
  });
  const foreignDomainRoot = await domains(makeRequest('/ru', {
    origin: 'https://internal.test',
    host: 'en.example.test',
  }));
  assert.equal(foreignDomainRoot.headers.get('location'), 'https://public.example.test/ru');
});

test('rewrite signal token uses Web Crypto fallback when randomUUID is unavailable', () => {
  const moduleUrl = new URL('../dist/middleware.js', import.meta.url).href;
  const script = [
    'const webCrypto = globalThis.crypto;',
    "if (!webCrypto || typeof webCrypto.getRandomValues !== 'function') throw new Error('Web Crypto getRandomValues is unavailable');",
    "Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues: webCrypto.getRandomValues.bind(webCrypto) } });",
    `await import(${JSON.stringify(moduleUrl)});`,
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});


test('localeCookie.name migrates legacy preferences and persists an explicit switch', async () => {
  const middleware = createI18nMiddleware({
    ...BASE, localeDetection: true, localePrefix: 'as-needed',
    localeCookie: { name: 'LANG' },
  });
  const legacy = { NEXT_LOCALE: 'ru' };
  const migrated = await middleware(makeRequest('/docs', {
    cookies: legacy, headers: { 'accept-language': 'ru' },
  }));
  assert.equal(migrated.headers.get('location'), 'https://example.test/ru/docs');
  assert.match(migrated.headers.get('set-cookie') ?? '', /LANG=ru/);

  const changed = await middleware(makeRequest('/en/docs', {
    cookies: legacy, headers: { 'accept-language': 'en' },
  }));
  assert.equal(changed.headers.get('location'), 'https://example.test/docs');
  assert.match(changed.headers.get('set-cookie') ?? '', /LANG=en/);
  const next = await middleware(makeRequest('/docs', {
    cookies: { ...legacy, LANG: 'en' }, headers: { 'accept-language': 'en' },
  }));
  assert.equal(next.headers.get('location'), null);
  assert.equal(next.headers.get('x-next-locale'), 'en');

  const invalid = await middleware(makeRequest('/docs', {
    cookies: { ...legacy, LANG: 'invalid!!' }, headers: { 'accept-language': 'en' },
  }));
  assert.equal(invalid.headers.get('location'), 'https://example.test/ru/docs');
  assert.match(invalid.headers.get('set-cookie') ?? '', /LANG=ru/);
});

test('locale header cannot overwrite HTTP transport or internal rewrite metadata', async () => {
  for (const headerName of [
    'HOST', 'Cookie', 'Authorization', 'Content-Length', 'Set-Cookie',
    'Location', 'Link', 'Vary', 'Cache-Control', 'Sec-Fetch-Dest',
    'x-forwarded-host', 'X-Middleware-Rewrite', 'x-next-fluent-rewrite-token',
    'Next-Router-State-Tree',
  ]) {
    assert.throws(() => createI18nMiddleware({ ...BASE, headerName }), /headerName.*reserved/i, headerName);
  }
  const middleware = createI18nMiddleware({ ...BASE, headerName: 'x-app-language' });
  const response = await middleware(makeRequest('/ru/docs', {
    headers: { 'x-app-language': 'en' },
  }));
  assert.equal(response.headers.get('x-app-language'), 'ru');
  assert.equal(response.request.headers.get('x-app-language'), 'ru');
});

test('internal alias router responses vary on fetch destination and do not bypass document canonicalization', async () => {
  for (const localePrefix of ['never', 'as-needed', 'always']) {
    const middleware = createI18nMiddleware({
      ...BASE, localePrefix,
      pathnames: { '/about': { en: '/about-us', ru: '/o-nas' } },
    });
    const target = localePrefix === 'always'
      ? 'https://example.test/en/about-us'
      : 'https://example.test/about-us';
    for (const destination of ['document', 'iframe', 'image', 'script', 'unknown']) {
      const response = await middleware(makeRequest('/en/about', {
        headers: { 'sec-fetch-dest': destination },
      }));
      assert.equal(response.headers.get('location'), target, localePrefix + ':' + destination);
      assert.match(response.headers.get('vary') ?? '', /Sec-Fetch-Dest/i);
    }
    const router = await middleware(makeRequest('/en/about', {
      headers: { 'sec-fetch-dest': 'empty' },
    }));
    assert.equal(router.status, 200);
    assert.equal(router.headers.get('location'), null);
    assert.match(router.headers.get('vary') ?? '', /Sec-Fetch-Dest/i);
  }
});

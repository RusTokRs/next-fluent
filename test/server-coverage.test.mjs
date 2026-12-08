import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import * as server from '../dist/server.js';

const BASELINE = { locales: ['en'], defaultLocale: 'en' };

async function withNextRequest(headers, cookieValues, run) {
  const previousAsyncLocalStorage = globalThis.AsyncLocalStorage;
  if (typeof previousAsyncLocalStorage !== 'function') {
    globalThis.AsyncLocalStorage = AsyncLocalStorage;
  }
  try {
    const [{ workAsyncStorage }, { workUnitAsyncStorage }, { RequestCookies }] = await Promise.all([
      import('next/dist/server/app-render/work-async-storage.external.js'),
      import('next/dist/server/app-render/work-unit-async-storage.external.js'),
      import('next/dist/server/web/spec-extension/cookies.js'),
    ]);
  const cookieHeader = Object.entries(cookieValues ?? {})
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const requestStore = {
    type: 'request',
    phase: 'render',
    implicitTags: [],
    url: { pathname: '/', search: '' },
    headers: new Headers(headers ?? {}),
    cookies: new RequestCookies(new Headers(cookieHeader ? { cookie: cookieHeader } : {})),
  };
  const workStore = {
    route: '/coverage',
    page: '/coverage/page',
    isStaticGeneration: false,
    forceStatic: false,
    dynamicShouldError: false,
    isPrefetchRequest: true,
    fallbackRouteParams: null,
    previouslyRevalidatedTags: [],
    refreshTagsByCacheKind: new Map(),
    buildId: 'coverage',
    dynamicIOEnabled: false,
    dev: false,
    runInCleanSnapshot: (fn, ...args) => fn(...args),
  };
    const previousEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      return await workAsyncStorage.run(
        workStore,
        () => workUnitAsyncStorage.run(requestStore, run)
      );
    } finally {
      if (previousEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousEnv;
    }
  } finally {
    if (previousAsyncLocalStorage === undefined) delete globalThis.AsyncLocalStorage;
    else globalThis.AsyncLocalStorage = previousAsyncLocalStorage;
  }
}

test('getLocale reads and canonicalizes request headers and cookies through Next request storage', async () => {
  const headerLocale = await withNextRequest(
    { 'x-next-locale': 'pt_BR' },
    {},
    () => server.getLocale({ defaultLocale: 'en' })
  );
  assert.equal(headerLocale, 'pt-BR');

  const cookieLocale = await withNextRequest(
    {},
    { NEXT_LOCALE: 'zh_hant' },
    () => server.getLocale({ defaultLocale: 'en' })
  );
  assert.equal(cookieLocale, 'zh-Hant');
});

test('getLocale rejects a null defaultLocale instead of silently using the global default', async () => {
  server.configureServerI18n(BASELINE);
  await assert.rejects(
    server.getLocale({ defaultLocale: null }),
    /Invalid "defaultLocale"/
  );
});

test('getLocale validates detected values against the configured allow-list and honors precedence', async () => {
  server.configureServerI18n({ locales: ['en', 'ru'], defaultLocale: 'en' });

  const headerWins = await withNextRequest(
    { 'x-next-locale': 'ru', 'accept-language': 'en' },
    { APP_LOCALE: 'en', NEXT_LOCALE: 'en' },
    () => server.getLocale({
      locales: ['en', 'ru'],
      defaultLocale: 'en',
      cookieName: 'APP_LOCALE',
    })
  );
  assert.equal(headerWins, 'ru');

  const cookieWins = await withNextRequest(
    { 'x-next-locale': 'fr', 'accept-language': 'en' },
    { APP_LOCALE: 'ru', NEXT_LOCALE: 'en' },
    () => server.getLocale({
      locales: ['en', 'ru'],
      defaultLocale: 'en',
      cookieName: 'APP_LOCALE',
    })
  );
  assert.equal(cookieWins, 'ru');

  const languageWins = await withNextRequest(
    { 'x-next-locale': 'fr', 'accept-language': 'ru;q=0.9,en;q=0.5' },
    { APP_LOCALE: 'fr', NEXT_LOCALE: 'fr' },
    () => server.getLocale({
      locales: ['en', 'ru'],
      defaultLocale: 'en',
      cookieName: 'APP_LOCALE',
    })
  );
  assert.equal(languageWins, 'ru');

  const defaultWins = await withNextRequest(
    { 'x-next-locale': 'fr', 'accept-language': 'fr' },
    { APP_LOCALE: 'fr', NEXT_LOCALE: 'fr' },
    () => server.getLocale({
      locales: ['en', 'ru'],
      defaultLocale: 'en',
      cookieName: 'APP_LOCALE',
    })
  );
  assert.equal(defaultWins, 'en');
});

test('missing aliased request config is an empty, non-fatal default', async () => {
  const previousConfig = server.getRequestConfig();
  try {
    server.setRequestConfig(undefined);
    assert.equal(await server.getMessages('en'), '');
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
  }
});

test('server config helpers cover messages, formatters, snapshots, and fallback loading', async () => {
  const previousConfig = server.getRequestConfig();
  const instant = new Date('2026-01-02T03:04:05.000Z');
  const configCalls = [];
  server.configureServerI18n({ locales: ['en', 'ru', 'de'], defaultLocale: 'en' });

  server.setRequestConfig(async ({ locale }) => {
    configCalls.push(locale);
    const messages = locale === 'ru'
      ? 'hello = Privet'
      : locale === 'en'
        ? 'english = English fallback'
        : 'german = German fallback';
    return {
      locale,
      messages,
      timeZone: 'UTC',
      now: new Date(instant.getTime()),
      formats: { number: { compact: { notation: 'compact' } } },
      functions: { BASE: () => 'base' },
    };
  });

  try {
    assert.deepEqual(server.getStaticParams(), [
      { locale: 'en' },
      { locale: 'ru' },
      { locale: 'de' },
    ]);
    assert.deepEqual(server.getStaticParams([]), server.getStaticParams());
    assert.deepEqual(server.getStaticParams(['pt-BR']), [{ locale: 'pt-BR' }]);

    assert.equal(await server.getMessages('ru'), 'hello = Privet');
    assert.equal((await server.getFormats()).number.compact.notation, 'compact');

    const formatter = await server.getFormatter({ locale: 'ru', timeZone: 'UTC' });
    assert.equal(formatter.locale, 'ru');
    assert.equal(formatter.timeZone, 'UTC');

    const snapshot = await server.getRequestConfigSnapshot('ru');
    assert.equal(snapshot.locale, 'ru');
    assert.equal(snapshot.timeZone, 'UTC');
    assert.equal(snapshot.now.getTime(), instant.getTime());
    snapshot.now.setTime(0);
    assert.equal((await server.getRequestConfigSnapshot('ru')).now.getTime(), instant.getTime());

    const translator = await server.forLocale('ru', {
      fallbackLocale: 'en',
      fallbackLocales: ['de'],
      functions: { EXTRA: () => 'extra' },
    });
    assert.equal(translator('hello'), 'Privet');
    assert.equal(translator('english'), 'English fallback');
    assert.equal(translator('german'), 'German fallback');

    const explicit = await server.forLocale('ru', {
      messages: 'only = Primary',
      fallbackMessages: 'fallback = Secondary',
      fallbackLocale: 'en',
    });
    assert.equal(explicit('only'), 'Primary');
    assert.equal(explicit('fallback'), 'Secondary');

    const translations = await server.getTranslations({ locale: 'ru' });
    assert.equal(translations('hello'), 'Privet');

    const now = server.getNow();
    now.setTime(0);
    assert.notEqual(server.getNow().getTime(), 0);
    assert.equal(typeof server.getTimeZone(), 'string');
    assert.ok(configCalls.includes('en'));
    assert.ok(configCalls.includes('ru'));
    assert.ok(configCalls.includes('de'));
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
    server.configureServerI18n(BASELINE);
  }
});

test('getTranslations snapshots fallbackLocales before awaiting locale resolution', async () => {
  const previousConfig = server.getRequestConfig();
  const calls = [];
  server.configureServerI18n({ locales: ['en', 'de', 'fr'], defaultLocale: 'en' });
  server.setRequestConfig(async ({ locale }) => {
    calls.push(locale);
    return {
      locale,
      messages: locale === 'de'
        ? 'only-de = German fallback'
        : locale === 'fr'
          ? 'only-fr = French fallback'
          : 'base = English',
    };
  });

  try {
    await withNextRequest({}, {}, async () => {
      const fallbackLocales = ['de'];
      const pending = server.getTranslations({ fallbackLocales });
      fallbackLocales[0] = 'fr';
      const t = await pending;
      assert.equal(t('only-de'), 'German fallback');
    });
    assert.deepEqual(calls, ['en', 'de']);
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
    server.configureServerI18n(BASELINE);
  }
});

test('getFormatter uses the effective locale returned by request config', async () => {
  const previousConfig = server.getRequestConfig();
  try {
    server.setRequestConfig(async () => ({
      locale: 'fr',
      messages: 'hello = Bonjour',
      timeZone: 'UTC',
    }));
    const formatter = await server.getFormatter({ locale: 'en' });
    assert.equal(formatter.locale, 'fr');
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
  }
});


test('setRequestLocale wins when locale detection is already awaiting Next request APIs', async () => {
  const resolved = await withNextRequest(
    { 'x-next-locale': 'en' },
    {},
    async () => {
      // getLocale() suspends at its dynamic import before it reads headers.
      const pending = server.getLocale({ locales: ['en', 'ru'], defaultLocale: 'en' });
      server.setRequestLocale('ru', ['en', 'ru']);
      return pending;
    }
  );
  assert.equal(resolved, 'ru');
});

test('getLocale does not swallow an unsupported concurrent setRequestLocale value', async () => {
  await withNextRequest(
    { 'x-next-locale': 'en' },
    {},
    async () => {
      const pending = server.getLocale({ locales: ['en'], defaultLocale: 'en' });
      server.setRequestLocale('ru', ['ru']);
      await assert.rejects(pending, /Unsupported request locale: ru/);
    }
  );
});

test('request config snapshots Date-valued defaults on ingress and snapshot egress', async () => {
  const previousConfig = server.getRequestConfig();
  const originalDate = new Date('1970-01-02T00:00:00.000Z');
  server.setRequestConfig(async ({ locale }) => ({
    locale,
    messages: 'date = { $when }',
    defaultTranslationValues: { when: originalDate },
  }));
  try {
    await withNextRequest({}, {}, async () => {
      server.setRequestLocale('en', ['en']);
      const snapshot = await server.getRequestConfigSnapshot('en');
      snapshot.defaultTranslationValues.when.setTime(0);
      originalDate.setTime(Date.parse('2026-01-01T00:00:00.000Z'));

      const t = await server.forLocale('en');
      assert.equal(t('date'), new Intl.DateTimeFormat('en').format(new Date('1970-01-02T00:00:00.000Z')));
    });
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
  }
});

test('request config snapshots named formats and never exposes the request-store object', async () => {
  const previousConfig = server.getRequestConfig();
  const formats = {
    dateTime: { short: { dateStyle: 'short' } },
    number: { compact: { notation: 'compact' } },
  };
  server.setRequestConfig(() => ({
    locale: 'en',
    messages: 'date = Date',
    timeZone: 'UTC',
    formats,
  }));

  try {
    await withNextRequest({}, {}, async () => {
      server.setRequestLocale('en', ['en']);
      const snapshot = await server.getRequestConfigSnapshot('en');
      assert.notEqual(snapshot.formats, formats);
      assert.notEqual(snapshot.formats.dateTime, formats.dateTime);
      assert.notEqual(snapshot.formats.dateTime.short, formats.dateTime.short);

      formats.dateTime.short.dateStyle = 'long';
      snapshot.formats.dateTime.short.dateStyle = 'full';
      const firstRead = await server.getFormats();
      assert.equal(firstRead.dateTime.short.dateStyle, 'short');
      firstRead.dateTime.short.dateStyle = 'medium';
      assert.equal((await server.getFormats()).dateTime.short.dateStyle, 'short');

      const formatter = await server.getFormatter();
      const date = new Date('2026-01-02T03:04:05.000Z');
      assert.equal(
        formatter.dateTime(date, 'short'),
        new Intl.DateTimeFormat('en', { dateStyle: 'short', timeZone: 'UTC' }).format(date)
      );
    });
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
  }
});

test('request config catalog arrays and JSON objects are snapshotted before reuse', async () => {
  const previousConfig = server.getRequestConfig();
  const ftlMessages = ['hello = Original array'];
  server.setRequestConfig(() => ({ locale: 'en', messages: ftlMessages }));

  try {
    await withNextRequest({}, {}, async () => {
      server.setRequestLocale('en', ['en']);
      const returned = await server.getMessages('en');
      ftlMessages[0] = 'hello = Mutated by loader';
      returned[0] = 'hello = Mutated by consumer';
      const translator = await server.forLocale('en');
      assert.equal(translator('hello'), 'Original array');
    });

    const jsonMessages = { greeting: { title: 'Original JSON' } };
    server.setRequestConfig(() => ({ locale: 'en', messages: jsonMessages }));
    await withNextRequest({}, {}, async () => {
      server.setRequestLocale('en', ['en']);
      const returned = await server.getMessages('en');
      returned.greeting.title = 'Mutated by consumer';
      jsonMessages.greeting.title = 'Mutated by loader';
      const translator = await server.forLocale('en');
      assert.equal(translator('greeting.title'), 'Original JSON');
    });
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
  }
});

test('request config snapshots custom Fluent function tables without changing cache identity', async () => {
  const previousConfig = server.getRequestConfig();
  const functions = { WORD: () => 'Original function' };
  server.setRequestConfig(() => ({
    locale: 'en',
    messages: 'hello = { WORD() }',
    functions,
    useIsolating: false,
  }));

  try {
    await withNextRequest({}, {}, async () => {
      server.setRequestLocale('en', ['en']);
      const first = await server.forLocale('en');
      assert.equal(first('hello'), 'Original function');
      functions.WORD = () => 'Mutated function';

      const second = await server.forLocale('en');
      assert.equal(second('hello'), 'Original function');
    });
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
  }
});

test('getTranslations snapshots custom Fluent functions before async locale detection', async () => {
  const previousConfig = server.getRequestConfig();
  const functions = { WORD: () => 'Original function' };
  server.setRequestConfig(() => ({
    locale: 'en',
    messages: 'hello = { WORD() }',
  }));

  try {
    await withNextRequest({ 'x-next-locale': 'en' }, {}, async () => {
      const pending = server.getTranslations({ functions, useIsolating: false });
      functions.WORD = () => 'Mutated during locale detection';
      const translator = await pending;
      assert.equal(translator('hello'), 'Original function');
    });
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
  }
});

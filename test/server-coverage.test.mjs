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


test('request config locale overrides cannot leak their side-channel defaults into another active locale', async () => {
  const previousConfig = server.getRequestConfig();
  const activeInstant = new Date('2024-05-06T07:08:09.000Z');
  const systemTimeZone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  })();
  server.configureServerI18n({ locales: ['en', 'fr'], defaultLocale: 'en' });

  try {
    await withNextRequest({}, {}, async () => {
      server.setRequestLocale('en');
      server.setRequestConfig(async ({ locale }) => ({
        locale,
        messages: 'hello = Hello',
        timeZone: 'Europe/London',
        now: new Date(activeInstant.getTime()),
        defaultTranslationValues: { name: 'active request' },
      }));

      const active = await server.getRequestConfigSnapshot('en');
      assert.equal(active.locale, 'en');
      assert.equal(server.getTimeZone(), 'Europe/London');
      assert.equal(server.getNow().getTime(), activeInstant.getTime());

      // A loader may intentionally resolve an alias to another locale. Its
      // config remains a return value for that lookup, not ambient request state.
      server.setRequestConfig(async ({ locale }) => ({
        locale: locale === 'en' ? 'fr' : locale,
        messages: 'hello = Bonjour',
      }));

      const foreign = await server.getRequestConfigSnapshot('en');
      assert.equal(foreign.locale, 'fr');
      assert.equal(foreign.timeZone, systemTimeZone);
      assert.notEqual(foreign.now.getTime(), activeInstant.getTime());

      // The active request's synchronous helpers retain the original snapshot.
      assert.equal(server.getTimeZone(), 'Europe/London');
      assert.equal(server.getNow().getTime(), activeInstant.getTime());

      // A formatter for the overridden locale must not borrow the active
      // locale's time zone merely because the caller requested the active tag.
      const formatter = await server.getFormatter({ locale: 'en' });
      assert.equal(formatter.timeZone, systemTimeZone);
    });
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
    server.configureServerI18n(BASELINE);
  }
});

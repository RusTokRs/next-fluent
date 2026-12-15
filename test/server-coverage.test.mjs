import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import * as server from '../dist/server.js';
import { resolveStoredRequestLocale } from '../dist/request-locale.js';
import { snapshotRequestConfigResult } from '../dist/request-config-snapshot.js';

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


test('stored request locale resolution honours aliases and per-call allow-lists', () => {
  assert.equal(resolveStoredRequestLocale('pt_BR', ['en', 'pt-BR']), 'pt-BR');
  assert.equal(resolveStoredRequestLocale('ru', ['en', 'ru']), 'ru');
  assert.equal(resolveStoredRequestLocale('ru', ['en', 'ru'], ['en', 'ru']), 'ru');
  assert.equal(resolveStoredRequestLocale('ru', ['en']), 'ru');
  // Explicit private-use/extension tags are not language-negotiation input:
  // they must not collapse to a configured base language such as "en".
  assert.equal(resolveStoredRequestLocale('en-x-ctx', ['en', 'ru']), 'en-x-ctx');
  assert.equal(resolveStoredRequestLocale('en-u-ca-gregory', ['en', 'ru']), 'en-u-ca-gregory');
  assert.equal(resolveStoredRequestLocale('EN-x-CTX', ['en', 'ru']), 'en-x-ctx');
  assert.throws(
    () => resolveStoredRequestLocale('en-x-ctx', ['en', 'ru'], ['en', 'ru']),
    /Unsupported request locale: en-x-ctx/
  );
  assert.throws(
    () => resolveStoredRequestLocale('ru', ['en'], ['en']),
    /Unsupported request locale: ru/
  );
  assert.equal(resolveStoredRequestLocale(undefined, ['en']), undefined);
});

test('request-config snapshots clone Date defaults and request instants', () => {
  const originalDate = new Date('1970-01-02T00:00:00.000Z');
  const snapshot = snapshotRequestConfigResult({
    locale: 'en',
    messages: 'date = { $when }',
    defaultTranslationValues: { when: originalDate },
    now: originalDate,
  });
  originalDate.setTime(Date.parse('2026-01-01T00:00:00.000Z'));

  assert.equal(snapshot.defaultTranslationValues.when.getTime(), Date.parse('1970-01-02T00:00:00.000Z'));
  assert.equal(snapshot.now.getTime(), Date.parse('1970-01-02T00:00:00.000Z'));

  const consumerSnapshot = snapshotRequestConfigResult(snapshot);
  assert.notEqual(consumerSnapshot.defaultTranslationValues, snapshot.defaultTranslationValues);
  consumerSnapshot.defaultTranslationValues.when.setTime(0);
  assert.equal(snapshot.defaultTranslationValues.when.getTime(), Date.parse('1970-01-02T00:00:00.000Z'));
  assert.equal(snapshot.now.getTime(), Date.parse('1970-01-02T00:00:00.000Z'));
});

test('getFormats and request-config snapshots return defensive named-format copies', async () => {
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
    await withNextRequest({ 'x-next-locale': 'en' }, {}, async () => {
      const snapshot = await server.getRequestConfigSnapshot('en');
      assert.notEqual(snapshot.formats, formats);
      assert.notEqual(snapshot.formats.dateTime, formats.dateTime);
      assert.notEqual(snapshot.formats.dateTime.short, formats.dateTime.short);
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

test('request-config snapshots named Intl presets from loader-owned objects', () => {
  const formats = { dateTime: { short: { dateStyle: 'short' } } };
  const snapshot = snapshotRequestConfigResult({ locale: 'en', messages: '', formats });
  formats.dateTime.short.dateStyle = 'long';
  assert.equal(snapshot.formats.dateTime.short.dateStyle, 'short');

  const consumerSnapshot = snapshotRequestConfigResult(snapshot);
  consumerSnapshot.formats.dateTime.short.dateStyle = 'full';
  assert.equal(snapshot.formats.dateTime.short.dateStyle, 'short');
});

test('request-config snapshots isolate FTL arrays and nested JSON catalogs', () => {
  const ftlMessages = ['hello = Original array'];
  const ftlSnapshot = snapshotRequestConfigResult({ locale: 'en', messages: ftlMessages });
  ftlMessages[0] = 'hello = Mutated by loader';
  assert.equal(ftlSnapshot.messages[0], 'hello = Original array');
  const ftlConsumerSnapshot = snapshotRequestConfigResult(ftlSnapshot);
  ftlConsumerSnapshot.messages[0] = 'hello = Mutated by consumer';
  assert.equal(ftlSnapshot.messages[0], 'hello = Original array');

  const jsonMessages = { greeting: { title: 'Original JSON' } };
  const jsonSnapshot = snapshotRequestConfigResult({ locale: 'en', messages: jsonMessages });
  jsonMessages.greeting.title = 'Mutated by loader';
  assert.equal(jsonSnapshot.messages.greeting.title, 'Original JSON');
  const jsonConsumerSnapshot = snapshotRequestConfigResult(jsonSnapshot);
  jsonConsumerSnapshot.messages.greeting.title = 'Mutated by consumer';
  assert.equal(jsonSnapshot.messages.greeting.title, 'Original JSON');
});

test('request-config snapshots custom Fluent function tables with stable cache identity', () => {
  const functions = { WORD: () => 'Original function' };
  const snapshot = snapshotRequestConfigResult({
    locale: 'en',
    messages: 'hello = { WORD() }',
    functions,
  });
  assert.equal(Object.isFrozen(snapshot.functions), true);
  functions.WORD = () => 'Mutated function';
  assert.equal(snapshot.functions.WORD(), 'Original function');

  const consumerSnapshot = snapshotRequestConfigResult(snapshot);
  assert.equal(Object.isFrozen(consumerSnapshot.functions), true);
  assert.equal(consumerSnapshot.functions, snapshot.functions);
  assert.equal(consumerSnapshot.functions.WORD(), 'Original function');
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


test('getRequestConfigSnapshot snapshots namespace selections before locale detection', async () => {
  const previousConfig = server.getRequestConfig();
  const calls = [];
  server.configureServerI18n(BASELINE);
  server.setRequestConfig(async ({ locale, namespace }) => {
    calls.push({ locale, namespace });
    return { locale, messages: 'hello = Hello' };
  });

  try {
    await withNextRequest({}, {}, async () => {
      const namespace = ['checkout'];
      const pending = server.getRequestConfigSnapshot(undefined, namespace);
      namespace[0] = 'marketing';
      const snapshot = await pending;
      assert.equal(snapshot.locale, 'en');
    });
    assert.deepEqual(calls, [{ locale: 'en', namespace: ['checkout'] }]);
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
    server.configureServerI18n(BASELINE);
  }
});

test('global formatter snapshots timeZone before asynchronous locale resolution', async () => {
  const previousConfig = server.getRequestConfig();
  server.configureServerI18n(BASELINE);
  server.setRequestConfig(async ({ locale }) => ({
    locale,
    messages: '',
    timeZone: 'Europe/London',
  }));

  try {
    await withNextRequest({}, {}, async () => {
      const options = { timeZone: 'UTC' };
      const pending = server.getFormatter(options);
      options.timeZone = 'Pacific/Kiritimati';
      const formatter = await pending;
      assert.equal(formatter.timeZone, 'UTC');
    });
  } finally {
    server.setRequestConfig(previousConfig ?? undefined);
    server.configureServerI18n(BASELINE);
  }
});


test('request config snapshots preserve special named Intl format keys', () => {
  const formats = JSON.parse('{"dateTime":{"__proto__":{"dateStyle":"short"}}}');
  const snapshot = snapshotRequestConfigResult({ messages: '', formats });

  assert.equal(Object.hasOwn(snapshot.formats.dateTime, '__proto__'), true);
  assert.deepEqual(snapshot.formats.dateTime['__proto__'], { dateStyle: 'short' });
});


test('global explicit null locale is rejected before request configuration loading', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  server.setRequestConfig(({ locale }) => {
    calls.push(locale);
    return { locale, messages: 'hello = Hello' };
  });
  try {
    await assert.rejects(server.getMessages(null), /Invalid request locale/);
    await assert.rejects(server.getRequestConfigSnapshot(null), /Invalid request locale/);
    await assert.rejects(server.getFormatter({ locale: null }), /Invalid request locale/);
    await assert.rejects(server.getTranslations({ locale: null }), /Invalid request locale/);
    assert.deepEqual(calls, []);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});

test('configureServerI18n rejects non-array and inherited locale entries', async () => {
  server.configureServerI18n(BASELINE);
  const sparse = new Array(1);
  const prototype = Object.create(Array.prototype);
  prototype[0] = 'fr';
  Object.setPrototypeOf(sparse, prototype);
  for (const locales of [new Set(['fr']), sparse, null]) {
    assert.throws(() => server.configureServerI18n({ locales, defaultLocale: 'fr' }), /locales/);
  }
  assert.equal(await server.getLocale(), 'en');
});

test('request catalog snapshots reject deep, cyclic and accessor-backed JSON before caching', async () => {
  const { jsonToFluent } = await import('../dist/catalog.js');
  let deep = 'leaf';
  for (let i = 0; i < 10000; i++) deep = { nested: deep };
  const cyclic = {};
  cyclic.child = cyclic;
  let reads = 0;
  const accessor = { get title() { reads++; return 'Unexpected'; } };
  for (const field of ['messages', 'fallbackMessages']) {
    for (const [catalog, error] of [[deep, /nested more than 32/], [cyclic, /cyclic object/], [accessor, /data properties/]]) {
      assert.throws(() => snapshotRequestConfigResult({ messages: '', [field]: catalog }), error);
    }
  }
  assert.throws(() => jsonToFluent(accessor), /data properties/);
  assert.equal(reads, 0);
  const shared = { title: 'Shared' };
  const snapshot = snapshotRequestConfigResult({ messages: { left: shared, right: shared } });
  assert.deepEqual(snapshot.messages, { left: { title: 'Shared' }, right: { title: 'Shared' } });
  assert.notEqual(snapshot.messages.left, shared);
});

test('request config fields are sampled once and Date snapshots use the internal instant', () => {
  let reads = 0;
  const date = new Date('2026-01-02T03:04:05.000Z');
  date.getTime = () => { throw new Error('caller override'); };
  const snapshot = snapshotRequestConfigResult({
    get messages() { reads++; return reads === 1 ? 'title = Original' : 'title = Changed'; },
    now: date,
    defaultTranslationValues: { when: date },
  });
  assert.equal(reads, 1);
  assert.equal(snapshot.messages, 'title = Original');
  assert.equal(snapshot.now.toISOString(), '2026-01-02T03:04:05.000Z');
  assert.equal(snapshot.defaultTranslationValues.when.toISOString(), '2026-01-02T03:04:05.000Z');
});

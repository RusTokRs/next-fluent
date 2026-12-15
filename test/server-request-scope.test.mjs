import test from 'node:test';
import assert from 'node:assert/strict';

import * as server from '../dist/server.js';
import { FluentServerProvider } from '../dist/server-provider.js';

const BASELINE = { locales: ['en'], defaultLocale: 'en' };

test('setRequestLocale validates tags and preserves the production outside-request warning', () => {
  const previousEnv = process.env.NODE_ENV;
  const previousWarn = console.warn;
  const warnings = [];
  server.configureServerI18n({ locales: ['en', 'ru'], defaultLocale: 'en' });
  try {
    assert.throws(() => server.setRequestLocale('not_a_locale!!'), /Invalid request locale/);
    assert.throws(() => server.setRequestLocale('fr'), /Unsupported request locale: fr/);

    process.env.NODE_ENV = 'production';
    console.warn = (...args) => warnings.push(args.join(' '));
    server.setRequestLocale('ru');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /outside a request scope/);
  } finally {
    console.warn = previousWarn;
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
    server.configureServerI18n(BASELINE);
  }
});

test('server locale and request-config validation rejects malformed options and results', async () => {
  server.configureServerI18n(BASELINE);
  await assert.rejects(() => server.getLocale([]), /plain object/);
  await assert.rejects(() => server.getLocale({ locales: 'en' }), /locales.*array/);
  await assert.rejects(() => server.getLocale({ locales: [] }), /locales.*non-empty array/);
  await assert.rejects(() => server.getLocale({ cookieNames: 'NEXT_LOCALE' }), /cookieNames.*array/);
  await assert.rejects(() => server.getLocale({ cookieNames: new Array(1) }), /cookieNames.*valid HTTP cookie names/);

  const previousConfig = server.getRequestConfig();
  try {
    server.setRequestConfig(async () => null);
    await assert.rejects(() => server.getMessages('en'), /must return messages/);

    server.setRequestConfig(async () => ({ locale: 'not_a_locale!!', messages: '' }));
    await assert.rejects(() => server.getMessages('en'), /invalid locale/);

    server.setRequestConfig(async () => ({ locale: 'en', messages: '', now: 'not-a-date' }));
    await assert.rejects(() => server.getMessages('en'), /now.*valid Date/);
  } finally {
    if (previousConfig) server.setRequestConfig(previousConfig);
    else server.setRequestConfig(undefined);
  }
});

test('getTimeZone falls back to UTC when the host Intl implementation throws', () => {
  const original = Intl.DateTimeFormat;
  try {
    Intl.DateTimeFormat = function DateTimeFormat() {
      throw new Error('Intl unavailable');
    };
    assert.equal(server.getTimeZone(), 'UTC');
  } finally {
    Intl.DateTimeFormat = original;
  }
});


test('forLocale snapshots fallbackLocales before awaiting request configuration', async () => {
  let announceStarted;
  let releaseConfig;
  const started = new Promise((resolve) => { announceStarted = resolve; });
  const gate = new Promise((resolve) => { releaseConfig = resolve; });
  const fallbackLocales = ['en'];

  const pending = server.forLocale('fr', {
    fallbackLocales,
    requestConfig: async ({ locale }) => {
      if (locale === 'fr') {
        announceStarted();
        await gate;
        return { messages: '' };
      }
      if (locale === 'en') return { messages: 'hello = Hello' };
      if (locale === 'de') return { messages: 'hello = Hallo' };
      return { messages: '' };
    },
  });

  await started;
  fallbackLocales[0] = 'de';
  fallbackLocales.push('en');
  releaseConfig();

  const translate = await pending;
  assert.equal(translate('hello'), 'Hello');
});

test('forLocale rejects malformed fallback locale lists before loading config', async () => {
  let called = false;
  const requestConfig = async () => {
    called = true;
    return { messages: '' };
  };
  await assert.rejects(
    () => server.forLocale('fr', { fallbackLocales: ['en', 'not_a_locale!!'], requestConfig }),
    /fallbackLocales.*valid locale strings/
  );
  assert.equal(called, false);
});

test('server APIs reject invalid locales before invoking request configuration', async () => {
  const calls = [];
  const requestConfig = async ({ locale }) => {
    calls.push(locale);
    return { messages: '' };
  };

  await assert.rejects(
    () => server.forLocale('../../outside', { requestConfig }),
    /Invalid request locale/
  );
  assert.deepEqual(calls, [], 'forLocale must validate before calling its loader');

  const previousConfig = server.getRequestConfig();
  try {
    server.setRequestConfig(requestConfig);
    await assert.rejects(
      () => server.getMessages('../../outside'),
      /Invalid request locale/
    );
    assert.deepEqual(calls, [], 'getMessages must use the same validation boundary');
  } finally {
    if (previousConfig) server.setRequestConfig(previousConfig);
    else server.setRequestConfig(undefined);
  }
});


test('server static params and explicit request locale lists reject malformed configuration', () => {
  const sparse = new Array(1);
  const prototype = Object.create(Array.prototype);
  prototype[0] = 'en';
  Object.setPrototypeOf(sparse, prototype);
  for (const locales of [null, 'en', new Set(['en']), sparse, ['en', 'not_a_locale!!'], ['en', 'EN']]) {
    assert.throws(() => server.getStaticParams(locales), /locales/);
    assert.throws(() => server.setRequestLocale('en', locales), /locales/);
  }
  assert.throws(() => server.setRequestLocale('en', []), /locales/);
  assert.deepEqual(server.getStaticParams([]), server.getStaticParams());
  const custom = ['en', 'fr'];
  custom.map = () => { throw new Error('caller map must not run'); };
  assert.deepEqual(server.getStaticParams(custom), [{ locale: 'en' }, { locale: 'fr' }]);
});


test('a translation or provider read keeps its loader and fallback policy during reconfiguration', async () => {
  const previous = server.getRequestConfig();
  for (const kind of ['translator', 'provider']) {
    let entered;
    let release;
    const started = new Promise((resolve) => { entered = resolve; });
    const gate = new Promise((resolve) => { release = resolve; });
    const calls = [];
    server.configureServerI18n({ locales: ['fr', 'en'], defaultLocale: 'en' });
    server.setRequestConfig(async ({ locale }) => {
      calls.push('old:' + locale);
      if (locale === 'fr') {
        entered();
        await gate;
      }
      return { locale, messages: locale === 'fr' ? 'title = Old' : 'fallback = Old fallback' };
    });
    try {
      const pending = kind === 'translator'
        ? server.getTranslations({ locale: 'fr' })
        : FluentServerProvider({ locale: 'fr', children: null });
      await started;
      server.configureServerI18n({ locales: ['fr', 'de'], defaultLocale: 'de' });
      server.setRequestConfig(({ locale }) => {
        calls.push('new:' + locale);
        return { locale, messages: locale === 'fr' ? 'title = New' : 'fallback = New fallback' };
      });
      release();
      const result = await pending;
      if (kind === 'translator') {
        assert.equal(result('title'), 'Old');
        assert.equal(result('fallback'), 'Old fallback');
      } else {
        assert.equal(result.props.messages, 'title = Old');
        assert.equal(result.props.fallbackLocale, 'en');
        assert.equal(result.props.fallbackMessages, 'fallback = Old fallback');
      }
      assert.deepEqual(calls, ['old:fr', 'old:en']);
      const next = await server.getTranslations({ locale: 'fr' });
      assert.equal(next('title'), 'New');
      assert.equal(next('fallback'), 'New fallback');
      assert.deepEqual(calls, ['old:fr', 'old:en', 'new:fr', 'new:de']);
    } finally {
      release?.();
      server.setRequestConfig(previous ?? undefined);
      server.configureServerI18n(BASELINE);
    }
  }
});


test('instance formatters never invoke a foreign global request loader', async () => {
  const { createI18n } = await import('../dist/factory.js');
  const previous = server.getRequestConfig();
  let globalCalls = 0;
  server.setRequestConfig(() => {
    globalCalls++;
    return { locale: 'de', messages: '', timeZone: 'Pacific/Kiritimati',
      formats: { number: { special: { style: 'percent' } } } };
  });
  try {
    const runtime = createI18n({
      locales: ['en'], defaultLocale: 'en', loadMessages: () => 'hello = Local',
    });
    const formatter = await runtime.getFormatter({ locale: 'en', timeZone: 'UTC' });
    assert.equal(formatter.locale, 'en');
    assert.equal(formatter.timeZone, 'UTC');
    assert.equal(globalCalls, 0);
    assert.equal(await runtime.getMessages('en'), 'hello = Local');
    assert.equal((await runtime.forLocale('en'))('hello'), 'Local');
    assert.equal(globalCalls, 0);
    const globalRuntime = createI18n({ locales: ['en'], defaultLocale: 'en' });
    assert.equal((await globalRuntime.getFormatter({ locale: 'en' })).locale, 'de');
    assert.equal(globalCalls, 1);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});


test('request-config and explicit translator catalogs reject FTL accessors before reading them', async () => {
  const server = await import('../dist/server.js');
  const previous = server.getRequestConfig();
  let reads = 0;
  const accessor = [];
  Object.defineProperty(accessor, 0, {
    get() { reads++; return 'title = Unexpected'; },
  });
  try {
    server.setRequestConfig(async () => ({ locale: 'en', messages: accessor }));
    await assert.rejects(server.getTranslations({ locale: 'en' }), /own FTL source strings/);
    await assert.rejects(server.getTranslations({ locale: 'en', messages: accessor }), /own FTL source strings/);
    server.setRequestConfig(async () => ({ locale: 'en', messages: 'title = OK', fallbackMessages: accessor }));
    await assert.rejects(server.getTranslations({ locale: 'en' }), /own FTL source strings/);
    assert.equal(reads, 0);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});


test('loaded fallback functions use their own catalog implementation, with call overrides last', async () => {
  const createLoader = (marker) => ({ locale }) => locale === 'ru'
    ? {
        locale, messages: 'primary = { MARKER() }',
        fallbackLocale: 'en',
        functions: { MARKER: () => marker + '-ru', SHARED: () => marker + '-shared' },
      }
    : {
        locale, messages: ['fallback = { MARKER() }', 'shared = { SHARED() }'],
        functions: { MARKER: () => marker + '-en' },
      };
  const [a, b] = await Promise.all(['A', 'B'].map((marker) =>
    server.forLocale('ru', { requestConfig: createLoader(marker), useIsolating: false })));
  for (const [t, marker] of [[a, 'A'], [b, 'B']]) {
    assert.equal(t('primary'), marker + '-ru');
    assert.equal(t('fallback'), marker + '-en');
    assert.equal(t('shared'), marker + '-shared');
  }
  const overridden = await server.forLocale('ru', {
    requestConfig: createLoader('A'), useIsolating: false,
    functions: { MARKER: () => 'explicit' },
  });
  assert.equal(overridden('primary'), 'explicit');
  assert.equal(overridden('fallback'), 'explicit');
  assert.equal(overridden('shared'), 'A-shared');
});

test('request defaults are invalidated on config revision changes without dropping the locale pin', async () => {
  const { syncRequestConfigRevision } = await import('../dist/request-store.js');
  const store = { locale: 'fr', localeExplicit: true, localeRevision: 3, bundles: new Map() };
  assert.equal(syncRequestConfigRevision(store, 10), store);
  const defaults = {
    timeZone: 'UTC',
    now: new Date(123),
    defaultTranslationValues: { name: 'Old' },
    formats: { number: { preset: { style: 'percent' } } },
    useIsolating: false,
    strictNamespace: true,
    onError: () => {},
    getMessageFallback: () => 'old fallback',
  };
  Object.assign(store, defaults);
  store.bundles.set('fr', {});
  syncRequestConfigRevision(store, 10);
  for (const key of Object.keys(defaults)) assert.equal(store[key], defaults[key]);
  assert.equal(store.bundles.size, 1);
  syncRequestConfigRevision(store, 11);
  for (const key of Object.keys(defaults)) assert.equal(store[key], undefined, key);
  assert.equal(store.bundles.size, 0);
  assert.equal(store.locale, 'fr');
  assert.equal(store.localeExplicit, true);
  assert.equal(store.localeRevision, 3);
  assert.equal(store.configRevision, 11);
  store.timeZone = 'Asia/Tokyo';
  syncRequestConfigRevision(store, 11);
  assert.equal(store.timeZone, 'Asia/Tokyo');
});

test('default locale parents are shared by server translations, provider and instance loaders', async () => {
  const { createI18n } = await import('../dist/factory.js');
  const previous = server.getRequestConfig();
  const locales = ['fr-CA', 'fr', 'en-GB', 'en-001', 'en-Latn-001', 'en'];
  const catalogs = {
    'fr-CA': 'primary = Canada',
    fr: 'title = Français',
    'en-GB': 'default-title = British',
    'en-001': 'title = World\nregional = World',
    'en-Latn-001': 'regional = Equivalent\nscript = Script',
    en: 'last = English',
  };
  const calls = [];
  const loadMessages = (locale) => {
    calls.push(locale);
    return catalogs[locale];
  };
  const expected = ['fr-CA', 'fr', 'en-GB', 'en-001', 'en-Latn-001', 'en'];
  const check = (t) => {
    assert.equal(t('primary'), 'Canada');
    assert.equal(t('title'), 'Français');
    assert.equal(t('default-title'), 'British');
    assert.equal(t('regional'), 'World');
    assert.equal(t('script'), 'Script');
    assert.equal(t('last'), 'English');
  };
  server.configureServerI18n({ locales, defaultLocale: 'en-GB' });
  server.setRequestConfig(({ locale }) => ({ locale, messages: loadMessages(locale) }));
  try {
    check(await server.getTranslations({ locale: 'fr-CA' }));
    assert.deepEqual(calls.splice(0), expected);
    const provider = await FluentServerProvider({ locale: 'fr-CA', children: null });
    assert.equal(provider.props.fallbackLocale, 'fr');
    assert.deepEqual(provider.props.fallbackCatalogs.map(c => c.locale), expected.slice(2));
    assert.deepEqual(calls.splice(0), expected);
    const runtime = createI18n({ locales, defaultLocale: 'en-GB', loadMessages });
    check(await runtime.forLocale('fr-CA'));
    assert.deepEqual(calls.splice(0), expected);

    await server.getTranslations({ locale: 'fr-CA', fallbackLocale: 'en-GB' });
    assert.deepEqual(calls.splice(0), ['fr-CA', 'en-GB']);
    await runtime.forLocale('fr-CA', { fallbackLocales: [] });
    assert.deepEqual(calls.splice(0), ['fr-CA']);
  } finally {
    server.setRequestConfig(previous ?? undefined);
    server.configureServerI18n(BASELINE);
  }
});

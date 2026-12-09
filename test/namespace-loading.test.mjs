import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useTranslations } from '../dist/client.js';
import assert from 'node:assert/strict';
import * as server from '../dist/server.js';
import { FluentServerProvider } from '../dist/server-provider.js';
import { createI18n } from '../dist/factory.js';
import { listMessageKeys, pickMessages } from '../dist/pick-messages.js';

const CATALOG = `
-brand = Acme
common-greeting = Hello { -brand }
checkout-title = { common-greeting }
account-title = Account { -brand }
marketing-title = Public
`;

test('pickMessages accepts multiple namespaces and keeps transitive references', () => {
  const selected = pickMessages(CATALOG, ['checkout', 'account', 'checkout']);
  assert.deepEqual(listMessageKeys(selected).sort(), [
    'account-title',
    'checkout-title',
    'common-greeting',
  ]);
  assert.ok(selected.includes('-brand = Acme'));
  assert.ok(!selected.includes('marketing-title'));
  assert.throws(() => pickMessages(CATALOG, []), /namespace/);
  assert.throws(() => pickMessages(CATALOG, ['checkout', '']), /namespace/);
  assert.throws(() => pickMessages(CATALOG, '../private'), /path-safe/);
  const sparse = new Array(2);
  sparse[1] = 'checkout';
  assert.throws(() => pickMessages(CATALOG, sparse), /sparse/);
});

test('pickMessages matches dotted namespaces to the kebab-case FTL ids used by translators', () => {
  const catalog = [
    'app-nav-dashboard = Dashboard',
    'app-nav-settings = Settings',
    'marketing-title = Public',
  ].join('\n');

  const expected = ['app-nav-dashboard', 'app-nav-settings'];
  assert.deepEqual(listMessageKeys(pickMessages(catalog, 'app.nav')).sort(), expected);
  assert.deepEqual(listMessageKeys(pickMessages(catalog, ' app.nav ')).sort(), expected);
});

test('pickMessages ignores malformed declarations superseded by a complete definition', () => {
  const catalog = 'checkout-title = {\n\ncheckout-title = Ready\n';
  assert.deepEqual(listMessageKeys(pickMessages(catalog, 'checkout')), ['checkout-title']);
});

test('pickMessages rejects malformed transitive message and term dependencies', () => {
  const brokenMessage = 'checkout-title = { common-greeting }\ncommon-greeting = {\n';
  assert.throws(
    () => pickMessages(brokenMessage, 'checkout'),
    (error) => {
      assert.match(error.message, /referenced by the "checkout" namespace/);
      assert.match(error.message, /common-greeting = \{/);
      return true;
    }
  );

  const brokenTerm = 'checkout-title = { -brand }\n-brand = {\n';
  assert.throws(
    () => pickMessages(brokenTerm, 'checkout'),
    (error) => {
      assert.match(error.message, /referenced by the "checkout" namespace/);
      assert.match(error.message, /-brand = \{/);
      return true;
    }
  );
});

test('pickMessages still prunes malformed entries unrelated to the selection', () => {
  const selected = pickMessages('checkout-title = Ready\nmarketing-title = {\n', 'checkout');
  assert.deepEqual(listMessageKeys(selected), ['checkout-title']);
});

test('namespace selections are validated even when no request loader is configured', async () => {
  const previous = server.getRequestConfig();
  try {
    server.setRequestConfig(undefined);
    await assert.rejects(server.forLocale('en', '../private'), /path-safe/);
    await assert.rejects(
      server.forLocale('en', { messages: 'hello = Hello', namespace: '../private' }),
      /path-safe/
    );
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});

test('forLocale forwards a namespace to request config and its fallback loader', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  server.setRequestConfig(async ({ locale, namespace }) => {
    calls.push({ locale, namespace });
    return locale === 'ru'
      ? { locale, messages: 'checkout-title = Checkout', fallbackLocale: 'en' }
      : { locale, messages: 'checkout-fallback = Fallback' };
  });
  try {
    const t = await server.forLocale('ru', 'checkout');
    assert.equal(t('title'), 'Checkout');
    assert.equal(t('fallback'), 'Fallback');
    assert.deepEqual(calls, [
      { locale: 'ru', namespace: 'checkout' },
      { locale: 'en', namespace: 'checkout' },
    ]);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});

test('FluentServerProvider forwards and prunes selected primary and fallback namespaces', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  server.setRequestConfig(async ({ locale, namespace }) => {
    calls.push({ locale, namespace });
    return locale === 'en'
      ? { locale, messages: CATALOG, fallbackLocale: 'fr' }
      : { locale, messages: CATALOG };
  });
  try {
    const namespace = ['checkout', 'account'];
    const element = await FluentServerProvider({ children: 'client', locale: 'en', namespace });
    const expected = pickMessages(CATALOG, namespace);
    assert.equal(element.props.messages, expected);
    assert.equal(element.props.fallbackMessages, expected);
    assert.deepEqual(calls, [
      { locale: 'en', namespace: ['checkout', 'account'] },
      { locale: 'fr', namespace: ['checkout', 'account'] },
    ]);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});

test('FluentServerProvider snapshots mutable namespace selections before awaiting the loader', async () => {
  const previous = server.getRequestConfig();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const calls = [];
  server.setRequestConfig(async ({ locale, namespace }) => {
    calls.push({ locale, namespace });
    await gate;
    return { locale, messages: CATALOG };
  });
  try {
    const namespace = ['checkout'];
    const pending = FluentServerProvider({ children: 'client', locale: 'en', namespace });
    namespace[0] = 'marketing';
    release();
    const element = await pending;
    assert.equal(element.props.messages, pickMessages(CATALOG, 'checkout'));
    assert.deepEqual(calls, [{ locale: 'en', namespace: ['checkout'] }]);
  } finally {
    release?.();
    server.setRequestConfig(previous ?? undefined);
  }
});

test('createI18n forwards a namespace to loadMessages for translations and fallback locales', async () => {
  const calls = [];
  const runtime = createI18n({
    locales: ['en', 'ru'],
    defaultLocale: 'en',
    loadMessages: async (locale, namespace) => {
      calls.push({ locale, namespace });
      return locale === 'ru'
        ? 'checkout-title = Checkout'
        : 'checkout-fallback = Fallback';
    },
  });
  const t = await runtime.forLocale('ru', { namespace: 'checkout', fallbackLocale: 'en' });
  assert.equal(t('title'), 'Checkout');
  assert.equal(t('fallback'), 'Fallback');
  assert.deepEqual(calls, [
    { locale: 'ru', namespace: 'checkout' },
    { locale: 'en', namespace: 'checkout' },
  ]);
});

test('createI18n validates and resolves locales at the fallback loader boundary', async () => {
  const calls = [];
  const runtime = createI18n({
    locales: ['en', 'fr-CA'],
    defaultLocale: 'en',
    loadMessages: (locale, namespace) => {
      calls.push({ locale, namespace });
      return locale === 'en' ? 'checkout-title = Checkout' : 'checkout-fallback = Secours';
    },
  });
  const t = await runtime.forLocale('en', { namespace: 'checkout', fallbackLocale: 'fr_ca' });
  assert.equal(t('fallback'), 'Secours');
  assert.deepEqual(calls, [
    { locale: 'en', namespace: 'checkout' },
    { locale: 'fr-CA', namespace: 'checkout' },
  ]);

  for (const options of [{ fallbackLocale: 'de' }, { fallbackLocales: ['de'] }]) {
    calls.length = 0;
    await assert.rejects(runtime.forLocale('en', options), /Unsupported request locale: de/);
    assert.deepEqual(calls, [{ locale: 'en', namespace: undefined }]);
  }
});

test('forLocale snapshots caller-owned fallback catalogs and default values before async loading', async () => {
  const previous = server.getRequestConfig();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  server.setRequestConfig(async ({ locale }) => {
    await gate;
    return { locale, messages: 'hello = Hello { $name }' };
  });
  try {
    const fallbackMessages = ['fallback = Original'];
    const defaultTranslationValues = { name: 'Original' };
    const pending = server.forLocale('en', {
      fallbackLocale: 'fr',
      fallbackMessages,
      defaultTranslationValues,
      useIsolating: false,
    });
    fallbackMessages[0] = 'fallback = Mutated';
    defaultTranslationValues.name = 'Mutated';
    release();

    const t = await pending;
    assert.equal(t('hello'), 'Hello Original');
    assert.equal(t('fallback'), 'Original');
  } finally {
    release?.();
    server.setRequestConfig(previous ?? undefined);
  }
});

test('createI18n snapshots nested translation options before awaiting locale detection', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const runtime = createI18n({
    locales: ['en'],
    defaultLocale: 'en',
    loadMessages: async () => {
      await gate;
      return 'hello = Hello { $name }';
    },
  });
  const fallbackMessages = ['fallback = Original'];
  const defaultTranslationValues = { name: 'Original' };
  const pending = runtime.getTranslations({
    fallbackLocale: 'fr',
    fallbackMessages,
    defaultTranslationValues,
    useIsolating: false,
  });
  fallbackMessages[0] = 'fallback = Mutated';
  defaultTranslationValues.name = 'Mutated';
  release();

  const t = await pending;
  assert.equal(t('hello'), 'Hello Original');
  assert.equal(t('fallback'), 'Original');
});

test('createI18n.getMessages returns isolated FTL-array and JSON catalog snapshots', async () => {
  const ftlCatalog = ['hello = Original FTL'];
  const ftlRuntime = createI18n({
    locales: ['en'],
    defaultLocale: 'en',
    loadMessages: () => ftlCatalog,
  });
  const ftlSnapshot = await ftlRuntime.getMessages('en');
  assert.notEqual(ftlSnapshot, ftlCatalog);
  assert.deepEqual(ftlSnapshot, ['hello = Original FTL']);
  ftlSnapshot[0] = 'hello = Mutated FTL';
  assert.equal(ftlCatalog[0], 'hello = Original FTL');
  assert.equal((await ftlRuntime.forLocale('en'))('hello'), 'Original FTL');

  const jsonCatalog = { greeting: { title: 'Original JSON' } };
  const jsonRuntime = createI18n({
    locales: ['en'],
    defaultLocale: 'en',
    loadMessages: () => jsonCatalog,
  });
  const jsonSnapshot = await jsonRuntime.getMessages('en');
  assert.notEqual(jsonSnapshot, jsonCatalog);
  jsonSnapshot.greeting.title = 'Mutated JSON';
  assert.equal(jsonCatalog.greeting.title, 'Original JSON');
  assert.equal((await jsonRuntime.forLocale('en'))('greeting.title'), 'Original JSON');
});


test('createI18n.getFormatter snapshots timeZone before asynchronous locale resolution', async () => {
  const runtime = createI18n({
    locales: ['en'],
    defaultLocale: 'en',
    loadMessages: () => 'hello = Hello',
  });
  const options = { timeZone: 'UTC' };
  const pending = runtime.getFormatter(options);
  options.timeZone = 'Pacific/Kiritimati';
  const formatter = await pending;
  assert.equal(formatter.timeZone, 'UTC');
});


test('translator namespace rejects arrays and unsafe loader path components', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  server.setRequestConfig(({ locale, namespace }) => {
    calls.push(namespace);
    return { locale, messages: 'checkout-title = Checkout' };
  });
  try {
    for (const namespace of [['checkout'], null, 'C:checkout', 'check\nout', 'check\u007fout']) {
      await assert.rejects(server.forLocale('en', { namespace }), /namespace/);
    }
    assert.deepEqual(calls, []);
    const t = await server.forLocale('en', '  checkout  ');
    assert.equal(t('title'), 'Checkout');
    assert.deepEqual(calls, ['checkout']);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});

test('fallback locale snapshots reject inherited entries and ignore caller array methods', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  server.setRequestConfig(({ locale }) => {
    calls.push(locale);
    return { locale, messages: locale === 'fr' ? 'fallback = French' : 'hello = Hello' };
  });
  try {
    const sparse = new Array(1);
    const prototype = Object.create(Array.prototype);
    prototype[0] = 'fr';
    Object.setPrototypeOf(sparse, prototype);
    await assert.rejects(server.getTranslations({ locale: 'en', fallbackLocales: sparse }), /sparse/);
    await assert.rejects(server.forLocale('en', { fallbackLocales: sparse }), /sparse/);
    assert.deepEqual(calls, []);

    const fallbackLocales = ['fr'];
    fallbackLocales.slice = () => { throw new Error('caller slice must not run'); };
    const t = await server.forLocale('en', { fallbackLocales });
    assert.equal(t('fallback'), 'French');
    assert.deepEqual(calls, ['en', 'fr']);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});


test('namespace controls cannot disappear during normalization', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  server.setRequestConfig(({ locale, namespace }) => {
    calls.push(namespace);
    return { locale, messages: CATALOG };
  });
  try {
    for (const namespace of ['\tcheckout', 'checkout\n', '\r\n', '\n account ']) {
      await assert.rejects(server.forLocale('en', namespace), /path-safe/);
      await assert.rejects(server.forLocale('en', { namespace, messages: CATALOG }), /path-safe/);
      await assert.rejects(server.getRequestConfigSnapshot('en', namespace), /path-safe/);
      await assert.rejects(server.getRequestConfigSnapshot('en', [namespace]), /path-safe/);
      assert.throws(() => pickMessages(CATALOG, namespace), /path-safe/);
      assert.throws(() => pickMessages(CATALOG, [namespace]), /path-safe/);
    }
    assert.deepEqual(calls, []);
    await server.forLocale('en', '  checkout  ');
    assert.deepEqual(calls, ['checkout']);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});


test('single fallback locale is validated before application loaders and request snapshots', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  server.setRequestConfig(({ locale }) => {
    calls.push(locale);
    return { locale, messages: 'hello = Hello' };
  });
  try {
    for (const fallbackLocale of [null, '', 'not_a_locale!!', 123]) {
      await assert.rejects(server.forLocale('en', { fallbackLocale }), /fallbackLocale.*valid locale string/);
      await assert.rejects(server.getTranslations({ locale: 'en', fallbackLocale }), /fallbackLocale.*valid locale string/);
    }
    assert.deepEqual(calls, []);

    for (const fallbackLocale of [null, '', 'not_a_locale!!', 123]) {
      server.setRequestConfig(({ locale }) => ({ locale, messages: '', fallbackLocale }));
      await assert.rejects(server.forLocale('en'), /fallbackLocale.*valid locale string/);
      await assert.rejects(FluentServerProvider({ locale: 'en', children: null }), /fallbackLocale.*valid locale string/);
    }
    server.setRequestConfig(({ locale }) => ({ locale, messages: '', fallbackMessages: null }));
    await assert.rejects(server.getRequestConfigSnapshot('en'), /fallbackMessages/);
    await assert.rejects(FluentServerProvider({ locale: 'en', children: null }), /fallbackMessages/);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});

test('server fallback loading deduplicates locale aliases and preserves priority and spelling', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  server.setRequestConfig(({ locale }) => {
    calls.push(locale);
    return {
      locale,
      messages: locale === 'en_US' ? 'missing = English' :
        locale === 'de' ? 'missing = German\nsecond = German' : 'hello = French',
      fallbackLocale: locale === 'fr' ? 'FR' : undefined,
    };
  });
  try {
    const t = await server.forLocale('fr', { fallbackLocales: ['FR', 'en_US', 'en-US', 'EN-us', 'de'] });
    assert.equal(t('missing'), 'English');
    assert.equal(t('second'), 'German');
    assert.deepEqual(calls, ['fr', 'en_US', 'de']);
    calls.length = 0;
    const element = await FluentServerProvider({ locale: 'fr', children: null });
    assert.equal(element.props.fallbackMessages, undefined);
    assert.deepEqual(calls, ['fr']);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});


test('global defaultLocale is automatically loaded for missing messages and server providers', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  server.configureServerI18n({ locales: ['en', 'ru'], defaultLocale: 'en' });
  server.setRequestConfig(({ locale }) => {
    calls.push(locale);
    return {
      locale,
      messages: locale === 'ru'
        ? 'hello = Привет'
        : 'only-default = English fallback',
    };
  });
  try {
    const t = await server.forLocale('ru');
    assert.equal(t('hello'), 'Привет');
    assert.equal(t('only-default'), 'English fallback');
    assert.deepEqual(calls, ['ru', 'en']);

    calls.length = 0;
    const provider = await FluentServerProvider({ locale: 'ru', children: 'client' });
    assert.equal(provider.props.fallbackLocale, 'en');
    assert.equal(provider.props.fallbackMessages, 'only-default = English fallback');
    assert.deepEqual(calls, ['ru', 'en']);
  } finally {
    server.setRequestConfig(previous ?? undefined);
    server.configureServerI18n({ locales: ['en'], defaultLocale: 'en' });
  }
});

test('createI18n uses its own defaultLocale for incomplete catalogs and respects explicit overrides', async () => {
  const calls = [];
  const runtime = createI18n({
    locales: ['en', 'ru', 'de'],
    defaultLocale: 'en',
    loadMessages: (locale) => {
      calls.push(locale);
      if (locale === 'ru') return 'hello = Привет';
      if (locale === 'de') return 'only-de = Deutsch';
      return 'only-default = English fallback';
    },
  });

  const t = await runtime.forLocale('ru');
  assert.equal(t('hello'), 'Привет');
  assert.equal(t('only-default'), 'English fallback');
  assert.deepEqual(calls, ['ru', 'en']);

  calls.length = 0;
  const overridden = await runtime.forLocale('ru', { fallbackLocale: 'de' });
  assert.equal(overridden('only-de'), 'Deutsch');
  assert.equal(overridden('only-default'), 'only-default');
  assert.deepEqual(calls, ['ru', 'de']);
});


test('request-config fallbackMessages inherit the configured default locale identity', async () => {
  const previous = server.getRequestConfig();
  server.configureServerI18n({ locales: ['fr', 'de'], defaultLocale: 'fr' });
  server.setRequestConfig(({ locale }) => ({
    locale,
    messages: '',
    fallbackMessages: 'price = { NUMBER($amount) }',
  }));
  try {
    const t = await server.forLocale('fr');
    const actual = t('price', { amount: 1234.5 }).replace(/[\u2068\u2069]/g, '');
    assert.equal(actual, new Intl.NumberFormat('fr').format(1234.5));

    const provider = await FluentServerProvider({ locale: 'fr', children: 'client' });
    assert.equal(provider.props.fallbackLocale, 'fr');
  } finally {
    server.setRequestConfig(previous ?? undefined);
    server.configureServerI18n({ locales: ['en'], defaultLocale: 'en' });
  }
});


test('regional catalogs inherit configured parents before default on server and client', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  const catalogs = {
    'fr-CA': 'checkout-title = Quebec',
    fr: 'checkout-title = France\ncheckout-parent = Français\ncheckout-priority = Parent',
    en: 'checkout-default = English\ncheckout-priority = Default',
  };
  server.configureServerI18n({ locales: ['en', 'fr', 'fr-CA'], defaultLocale: 'en' });
  server.setRequestConfig(({ locale, namespace }) => {
    calls.push({ locale, namespace });
    return { locale, messages: catalogs[locale] };
  });
  const read = (t) => ['title', 'parent', 'default', 'priority'].map((key) => t(key)).join('|');
  function Child() {
    return React.createElement('output', null, read(useTranslations('checkout')));
  }
  try {
    const t = await server.forLocale('fr-CA', 'checkout');
    assert.equal(read(t), 'Quebec|Français|English|Parent');
    assert.deepEqual(calls.map(({ locale }) => locale), ['fr-CA', 'fr', 'en']);
    calls.length = 0;
    const element = await FluentServerProvider({
      locale: 'fr-CA', namespace: 'checkout', children: React.createElement(Child),
    });
    assert.equal(renderToStaticMarkup(element), '<output>Quebec|Français|English|Parent</output>');
    assert.deepEqual(calls.map(({ locale }) => locale), ['fr-CA', 'fr', 'en']);
    assert.ok(calls.every(({ namespace }) => namespace === 'checkout'));
    calls.length = 0;
    const override = await server.forLocale('fr-CA', { namespace: 'checkout', fallbackLocale: 'en' });
    assert.equal(override('priority'), 'Default');
    assert.deepEqual(calls.map(({ locale }) => locale), ['fr-CA', 'en']);

    const runtime = createI18n({
      locales: ['en', 'fr', 'fr-CA'], defaultLocale: 'en',
      loadMessages: (locale) => catalogs[locale],
    });
    assert.equal(read(await runtime.forLocale('fr-CA', 'checkout')), read(t));
  } finally {
    server.setRequestConfig(previous ?? undefined);
    server.configureServerI18n({ locales: ['en'], defaultLocale: 'en' });
  }
});

test('direct fallback catalogs suppress equivalent loader entries on server and provider', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  server.setRequestConfig(({ locale }) => {
    calls.push(locale);
    return locale === 'fr'
      ? { locale, messages: '', fallbackLocale: 'en-US', fallbackMessages: 'hello = Direct',
          fallbackLocales: ['en_US', 'EN-us', 'de'] }
      : { locale, messages: 'hello = Loaded\nlater = Later' };
  });
  function Child() {
    const t = useTranslations();
    return React.createElement('output', null, t('hello') + '|' + t('later'));
  }
  try {
    const t = await server.forLocale('fr');
    assert.equal(t('hello'), 'Direct');
    assert.equal(t('later'), 'Later');
    assert.deepEqual(calls, ['fr', 'de']);
    calls.length = 0;
    const element = await FluentServerProvider({ locale: 'fr', children: React.createElement(Child) });
    assert.equal(renderToStaticMarkup(element), '<output>Direct|Later</output>');
    assert.deepEqual(calls, ['fr', 'de']);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});

test('request config snapshots validate and copy fallback locale arrays', async () => {
  const previous = server.getRequestConfig();
  const locales = ['de'];
  server.setRequestConfig(({ locale }) => ({ locale, messages: '', fallbackLocales: locales }));
  try {
    const snapshot = await server.getRequestConfigSnapshot('en');
    snapshot.fallbackLocales[0] = 'fr';
    assert.deepEqual(locales, ['de']);
    assert.deepEqual((await server.getRequestConfigSnapshot('en')).fallbackLocales, ['de']);
    server.setRequestConfig(({ locale }) => ({ locale, messages: '', fallbackLocales: ['invalid!!'] }));
    await assert.rejects(server.getRequestConfigSnapshot('en'), /fallbackLocales/);
  } finally {
    server.setRequestConfig(previous ?? undefined);
  }
});


test('explicit fallback lists override automatic inheritance, including empty lists', async () => {
  const previous = server.getRequestConfig();
  const calls = [];
  const catalogs = {
    'fr-CA': 'title = Québec',
    fr: 'priority = Parent',
    en: 'priority = Default',
    de: 'priority = Explicit',
  };
  server.configureServerI18n({ locales: ['en', 'fr', 'fr-CA', 'de'], defaultLocale: 'en' });
  server.setRequestConfig(({ locale }) => {
    calls.push(locale);
    return { locale, messages: catalogs[locale] };
  });
  try {
    const t = await server.forLocale('fr-CA', { fallbackLocales: ['de', 'en'] });
    assert.equal(t('priority'), 'Explicit');
    assert.deepEqual(calls, ['fr-CA', 'de', 'en']);
    calls.length = 0;
    const none = await server.forLocale('fr-CA', { fallbackLocales: [] });
    assert.equal(none.has('priority'), false);
    assert.deepEqual(calls, ['fr-CA']);

    const runtime = createI18n({
      locales: ['en', 'fr', 'fr-CA', 'de'], defaultLocale: 'en',
      loadMessages: (locale) => catalogs[locale],
    });
    assert.equal((await runtime.forLocale('fr-CA', { fallbackLocales: ['de', 'en'] }))('priority'), 'Explicit');
    assert.equal((await runtime.forLocale('fr-CA', { fallbackLocales: [] })).has('priority'), false);

    server.setRequestConfig(({ locale }) => ({
      locale,
      messages: catalogs[locale],
      fallbackLocales: locale === 'fr-CA' ? ['de', 'en'] : undefined,
    }));
    assert.equal((await server.forLocale('fr-CA'))('priority'), 'Explicit');
    const provider = await FluentServerProvider({ locale: 'fr-CA', children: null });
    assert.equal(provider.props.fallbackLocale, 'de');
    assert.deepEqual(provider.props.fallbackCatalogs.map(({ locale }) => locale), ['en']);
  } finally {
    server.setRequestConfig(previous ?? undefined);
    server.configureServerI18n({ locales: ['en'], defaultLocale: 'en' });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';

import { createFluentBundle, createTranslator } from '../dist/bundle.js';
import { FluentNumber, FluentDateTime } from '@fluent/bundle';
import { FluentErrorCode } from '../dist/errors.js';

const silent = { onError: () => {} };
const strip = (value) => value.replace(/[\u2068\u2069]/g, '');

const FTL = `
login-button = Sign in
    .label = Sign in now
    .aria-label = Sign in as { $user }
    .title = Open the login dialog

rich = Visit <link>our docs</link> today
token-rich = Hello { $who }!

missing-attrs = no attributes here
broken = Broken
    .label = Value: { $nope }
`;

test('t.attrs() returns attributes in declaration order', () => {
  const t = createTranslator(createFluentBundle('en', FTL), silent);

  const attrs = t.attrs('login-button', { user: 'Ada' });
  assert.deepEqual(Object.keys(attrs), ['label', 'aria-label', 'title']);
  assert.equal(attrs.label, 'Sign in now');
  assert.equal(strip(attrs['aria-label']), 'Sign in as Ada');
});

test('t.attrs() fills missing attributes from fallback bundles without overwriting primary values', () => {
  const primary = createFluentBundle('ru', 'login-button = Войти\n    .label = Войти\n');
  const fallback = createFluentBundle('en', FTL);
  const t = createTranslator(primary, { fallbackBundle: fallback });

  const attrs = t.attrs('login-button', { user: 'Ada' });
  assert.deepEqual(Object.keys(attrs), ['label', 'aria-label', 'title']);
  assert.equal(attrs.label, 'Войти');
  assert.equal(strip(attrs['aria-label']), 'Sign in as Ada');
  assert.equal(attrs.title, 'Open the login dialog');

  // Individual attribute lookups and the aggregate helper now agree.
  assert.equal(strip(t('login-button.aria-label', { user: 'Ada' })), attrs['aria-label']);
  assert.equal(t('login-button.title'), attrs.title);

  // A message the primary bundle lacks entirely still resolves from fallback.
  const partial = createFluentBundle('ru', 'other = Другое\n');
  const withFallback = createTranslator(partial, { fallbackBundle: fallback });
  assert.deepEqual(Object.keys(withFallback.attrs('login-button', { user: 'Ada' })), ['label', 'aria-label', 'title']);

  const errors = [];
  const reporting = createTranslator(createFluentBundle('en', FTL), {
    onError: (error) => errors.push(error),
  });
  assert.deepEqual(reporting.attrs('nope'), {});
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, FluentErrorCode.MISSING_MESSAGE);
  assert.equal(errors[0].key, 'nope');
});

test('t.attrs() reports formatting errors instead of returning partial output', () => {
  const errors = [];
  const t = createTranslator(createFluentBundle('en', FTL), {
    onError: (error) => errors.push(error),
  });

  assert.deepEqual(t.attrs('broken'), {});
  assert.equal(errors[0].code, FluentErrorCode.FORMATTING_ERROR);

  assert.deepEqual(t.attrs('missing-attrs'), {});
  assert.equal(errors[1].code, FluentErrorCode.MISSING_MESSAGE);
});

test('t.plain() drops markup and element tokens', () => {
  const t = createTranslator(createFluentBundle('en', FTL), silent);

  assert.equal(strip(t.plain('rich')), 'Visit our docs today');
  assert.equal(strip(t.plain('token-rich', { who: React.createElement('b', null, 'Ada') })), 'Hello !');
  // Plain text keeps ordinary interpolation and bidi isolates from t().
  assert.equal(strip(t.plain('login-button')), 'Sign in');
});

test('t.plain strips bidi isolation marks even without markup', () => {
  // t.plain is documented for aria-label/title/alt/<meta>. Bidi marks are
  // invisible characters that must not end up in an HTML attribute, and they
  // survive formatting around every placeable — a message with no markup is
  // the common case, so the strip cannot depend on markup being present.
  const bundle = createFluentBundle('en', 'hello = Hello { $name }\nrich = Click <b>here</b>\n');
  const t = createTranslator(bundle);

  const plain = t.plain('hello', { name: 'John' });
  assert.equal(plain, 'Hello John');
  assert.equal(/[\u2068\u2069]/.test(plain), false);

  // The markup path keeps working too.
  assert.equal(t.plain('rich'), 'Click here');
});

test('t.attrs keeps stripping marks, matching t.plain', () => {
  const bundle = createFluentBundle(
    'en',
    'field = Value\n    .aria-label = Label { $name }\n'
  );
  const attrs = createTranslator(bundle).attrs('field', { name: 'John' });
  assert.deepEqual(attrs, { 'aria-label': 'Label John' });
});

test('a bigint argument keeps every digit without bypassing NUMBER selector admission', () => {
  // Exact display and numeric selection have different contracts.
  const bundle = createFluentBundle('en', 'id = Order { $id }\nfmt = Total { NUMBER($n) }\n');
  const errors = [];
  const t = createTranslator(bundle, {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });

  assert.equal(t('id', { id: 9007199254740993n }), 'Order \u20689,007,199,254,740,993\u2069');
  assert.equal(t('id', { id: -9007199254740993n }), 'Order \u2068-9,007,199,254,740,993\u2069');
  assert.equal(t('id', { id: 42n }), 'Order \u206842\u2069');
  assert.equal(t('fmt', { n: 42n }), 'Total \u206842\u2069');
  assert.equal(t('fmt', { n: 9007199254740991n }), 'Total \u20689,007,199,254,740,991\u2069');
  for (const n of [9007199254740992n, 9007199254740993n, -9007199254740993n]) {
    assert.equal(t('fmt', { n }), 'fallback');
  }
  assert.equal(errors.length, 3);
  assert.ok(errors.every(error => error.code === FluentErrorCode.FORMATTING_ERROR));
});

test('a bigint beyond the double range renders digits, not infinity', () => {
  const bundle = createFluentBundle('en', 'id = Order { $id }\n');
  const out = createTranslator(bundle, silent)('id', { id: 10n ** 400n });
  assert.equal(out.includes('∞'), false, `rendered ${JSON.stringify(out.slice(0, 24))}`);
  assert.ok(out.includes('1' + '0'.repeat(400)), 'exact digits expected');
});

test('FluentType instances passed by the caller are accepted', () => {
  // FluentNumber/FluentDateTime carry `value` and `valueOf`, not `type`, so the
  // previous `'type' in v` test rejected every one of them as invalid.
  const bundle = createFluentBundle('en', 'id = Order { $id }\nwhen = On { $at }\n');
  const t = createTranslator(bundle, silent);

  assert.equal(t('id', { id: new FluentNumber(5) }), 'Order \u20685\u2069');
  // The formatting options are the reason to pass one in the first place.
  assert.equal(
    t('id', { id: new FluentNumber(1234.5, { style: 'currency', currency: 'EUR' }) }),
    'Order \u2068€1,234.50\u2069'
  );
  const at = t('when', { at: new FluentDateTime(new Date('2024-03-01T12:00:00Z').getTime()) });
  assert.notEqual(at, 'when');
  assert.ok(at.startsWith('On '), at);
});


test('t.attrs never exposes React element placeholder tokens in string attributes', () => {
  const errors = [];
  const t = createTranslator(createFluentBundle('en', 'field = Value\n    .label = { $name }\n'), {
    onError: (error) => errors.push(error),
    defaultTranslationValues: { name: React.createElement('b', null, 'Ada') },
  });
  assert.deepEqual(t.attrs('field'), {});
  assert.equal(errors[0].code, FluentErrorCode.UNSUPPORTED_VALUE);
  assert.deepEqual(t.attrs('field', { name: 'Ada' }), { label: 'Ada' });
});


test('CURRENCY and PERCENT retain huge bigint values instead of rounding or rendering infinity', () => {
  const t = createTranslator(createFluentBundle('en', [
    'currency = { CURRENCY($n, currency: "USD") }',
    'percent = { PERCENT($n) }',
  ], { useIsolating: false }));
  for (const value of [10n ** 270n + 1n, 10n ** 400n + 7n]) {
    assert.equal(t('currency', { n: value }), new Intl.NumberFormat('en', {
      style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0,
    }).format(value));
    assert.equal(t('percent', { n: value }), new Intl.NumberFormat('en', {
      style: 'percent',
    }).format(value));
  }
});


test('all translator render modes capture the same defaults and honor explicit overrides', () => {
  const defaults = { name: 'Ada', at: new Date('2024-03-01T12:00:00Z') };
  const errors = [];
  const t = createTranslator(createFluentBundle('en', [
    'field = { $name }\n    .label = { $name }',
    'when = { DATETIME($at, year: "numeric", timeZone: "UTC") }',
  ], { useIsolating: false }), {
    defaultTranslationValues: defaults,
    onError: (error) => errors.push(error),
  });
  defaults.name = 'Grace';
  defaults.at.setUTCFullYear(2030);
  assert.equal(t('field'), 'Ada');
  assert.equal(t.raw('field'), 'Ada');
  assert.equal(t.plain('field'), 'Ada');
  assert.equal(t.rich('field'), 'Ada');
  assert.deepEqual(t.attrs('field'), { label: 'Ada' });
  assert.equal(t('when'), '2024');
  assert.equal(t.plain('when'), '2024');
  assert.equal(t('field', { name: 'Lin' }), 'Lin');
  assert.equal(t.plain('field', { name: 'Lin' }), 'Lin');
  assert.notEqual(t('field', { name: null }), 'Ada');
  assert.notEqual(t.raw('field', { name: null }), 'Ada');
  assert.notEqual(t.plain('field', { name: null }), 'Ada');
  assert.deepEqual(t.attrs('field', { name: null }), {});
  assert.ok(errors.some((error) => error.code === FluentErrorCode.INVALID_ARGUMENT));
});

test('fallback messages and attributes use their own locale for plural rules', () => {
  const ru = createFluentBundle('ru', 'item = Товар', { useIsolating: false });
  const en = createFluentBundle('en', [
    'count = { $n ->\n    [one] One item\n   *[other] Many items\n}',
    'item = Item\n    .label = { $n ->\n        [one] One item\n       *[other] Many items\n    }',
  ], { useIsolating: false });
  const t = createTranslator(ru, { fallbackBundle: en });
  // Russian selects "one" for 21; English selects "other".
  assert.equal(t('count', { n: 21 }), 'Many items');
  assert.equal(t('item.label', { n: 21 }), 'Many items');
  assert.deepEqual(t.attrs('item', { n: 21 }), { label: 'Many items' });
});


test('currency and percent retain exact bounded fractional decimal strings', () => {
  const t = createTranslator(createFluentBundle('en-US', [
    'currency = { CURRENCY($n, currency: "USD", minimumFractionDigits: 3, maximumFractionDigits: 3) }',
    'percent = { PERCENT($n, maximumFractionDigits: 17) }',
  ], { useIsolating: false }));
  assert.equal(t('currency', { n: '9007199254740993.125' }), '$9,007,199,254,740,993.125');
  assert.equal(t('currency', { n: '-9007199254740993.125' }), '-$9,007,199,254,740,993.125');
  assert.equal(t('percent', { n: '0.1234567890123456789' }), '12.34567890123456789%');
  assert.equal(t('percent', { n: '-0.1234567890123456789' }), '-12.34567890123456789%');
});

test('null arguments are terminal across aliases and attribute fallback without hiding unused values', () => {
  const fr = createFluentBundle('fr', [
    'account-title = Français { $name }\n    .label = Libellé { $name }',
    'account-choice = { $name ->\n    [yes] Oui\n   *[other] Défaut\n}',
    'account-safe = Sûr',
  ], { useIsolating: false });
  const en = createFluentBundle('en', [
    'account-title = English\n    .label = English label\n    .hint = Hint',
    'account-choice = English default',
    'account-safe = Safe',
  ], { useIsolating: false });
  const errors = [];
  const options = {
    fallbackBundle: en,
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  };
  const t = createTranslator(fr, options);
  for (const name of [null, undefined]) {
    for (const key of ['account.title', 'account-title', 'account.choice', 'account.title.label']) {
      assert.equal(t.has(key), true, key);
      assert.equal(t(key, { name }), 'fallback', key);
      assert.equal(errors.at(-1).locale, 'fr');
    }
    assert.deepEqual(t.attrs('account.title', { name }), {});
    assert.equal(errors.at(-1).locale, 'fr');
    assert.equal(t('account.safe', { name }), 'Sûr');
    assert.equal(t('account.title.hint', { name }), 'Hint');
  }
  assert.equal(t('account.choice', { name: '' }), 'Défaut');
  assert.equal(t('account.choice', { name: 'yes' }), 'Oui');
  assert.equal(t('account.title', { name: '' }), 'Français ');
  assert.deepEqual(t.attrs('account.title', { name: 'Ada' }), {
    label: 'Libellé Ada', hint: 'Hint',
  });
  const scoped = createTranslator(fr, { ...options, namespace: 'account', strictNamespace: true });
  assert.equal(scoped.has('title.label'), true);
  assert.equal(scoped('title.label', { name: null }), 'fallback');
  assert.equal(scoped('title.hint'), 'Hint');
});

test('direct attributes and nested references ignore inherited properties, but keep own attributes', () => {
  const primary = createFluentBundle('fr', [
    'field = Champ\n    .label = Libellé',
    'reference = { field.constructor }',
    'empty = { "" }',
  ], { useIsolating: false, disableCache: true });
  // Caller-provided bundles need not use the upstream null-prototype map.
  Object.setPrototypeOf(primary.getMessage('field').attributes, { constructor: 'Inherited', toString: 'Inherited' });
  const fallback = createFluentBundle('en', [
    'field = Field\n    .constructor = Own constructor',
    'reference = Fallback reference',
    'empty = Nonempty',
  ], { useIsolating: false });
  const errors = [];
  const t = createTranslator(primary, {
    fallbackBundle: fallback,
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  assert.equal(t.has('field.constructor'), true);
  assert.equal(t('field.constructor'), 'Own constructor');
  assert.equal(t.raw('field.constructor'), 'Own constructor');
  assert.equal(t.plain('field.constructor'), 'Own constructor');
  assert.equal(t.has('field.toString'), false);
  assert.equal(t('field.toString'), 'fallback');
  assert.equal(errors.at(-1).code, FluentErrorCode.MISSING_MESSAGE);
  assert.deepEqual(t.attrs('field'), { label: 'Libellé', constructor: 'Own constructor' });
  assert.equal(t('reference'), 'fallback');
  assert.equal(errors.at(-1).code, FluentErrorCode.FORMATTING_ERROR);
  assert.equal(errors.at(-1).locale, 'fr');
  assert.equal(t.has('empty'), true);
  assert.equal(t('empty'), '');
  assert.equal(t.raw('empty'), '');
});

test('throwing valueOf getters are diagnosed through the ordinary translation error path', () => {
  const errors = [];
  const t = createTranslator(createFluentBundle('en', 'value = { $item }\nunused = Safe'), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const item = { value: 1, get valueOf() { throw new Error('getter failed'); } };
  assert.equal(t('value', { item }), 'fallback');
  assert.equal(errors.at(-1).code, FluentErrorCode.INVALID_ARGUMENT);
  assert.equal(t('unused', { item }), 'Safe');
});

test('dimension helpers do not coerce oversized exact fractional strings or infinite numbers', () => {
  const errors = [];
  const t = createTranslator(createFluentBundle('en', [
    'currency = { CURRENCY($n, currency: "USD", maximumFractionDigits: 19) }',
    'percent = { PERCENT($n, maximumFractionDigits: 19) }',
  ], { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const oversized = '1.' + '0'.repeat(254) + '1';
  for (const n of [oversized, '-' + oversized, Infinity, -Infinity, '1e1000']) {
    assert.equal(t('currency', { n }), 'fallback');
    assert.equal(t('percent', { n }), 'fallback');
  }
  assert.equal(errors.length, 10);
  const boundary = '1.' + '0'.repeat(253) + '1';
  assert.equal(boundary.length, 256);
  assert.equal(t('currency', { n: boundary }), new Intl.NumberFormat('en', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 19, maximumFractionDigits: 19,
  }).format(boundary));
  const integer = 10n ** 270n + 1n;
  assert.equal(t('percent', { n: integer }), new Intl.NumberFormat('en', {
    style: 'percent', maximumFractionDigits: 19,
  }).format(integer));
});

test('dashed value collisions respect bundle priority and explicit attribute identity', () => {
  const en = createFluentBundle('en', 'account = Account\n    .title = English attribute\n    .hint = English hint\naccount-title = English value\n');
  const ru = createFluentBundle('ru', 'account =\n    .title = Russian attribute\n');
  const errors = [];
  const t = createTranslator(ru, { fallbackBundle: en, onError: error => errors.push(error) });
  assert.equal(t('account.title'), 'Russian attribute');
  assert.equal(t('account-title'), 'English value');
  assert.equal(t('account'), 'Account');
  assert.equal(t('account.hint'), 'English hint');
  assert.deepEqual(t.attrs('account'), { title: 'Russian attribute', hint: 'English hint' });
  assert.equal(t.has('account.title'), true);
  assert.deepEqual(errors, []);

  const sameBundle = createTranslator(en, silent);
  assert.equal(sameBundle('account.title'), 'English value');
  assert.equal(sameBundle.attrs('account').title, 'English attribute');
});

test('existing broken primary attributes are terminal even when fallback is valid', () => {
  const en = createFluentBundle('en', 'account = Account\n    .broken = English safe\n');
  const ru = createFluentBundle('ru', 'account =\n    .broken = { $name }\n');
  const errors = [];
  const t = createTranslator(ru, { fallbackBundle: en, onError: error => errors.push(error) });
  assert.equal(t('account.broken'), 'account.broken');
  assert.equal(errors[0].code, FluentErrorCode.FORMATTING_ERROR);
  assert.deepEqual(t.attrs('account'), {});
  assert.equal(errors[1].code, FluentErrorCode.FORMATTING_ERROR);
  assert.equal(strip(t('account.broken', { name: 'Ada' })), 'Ada');
});

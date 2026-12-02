import test from 'node:test';
import assert from 'node:assert/strict';

import {
  matchSupportedLocale,
  resolveAcceptLanguage,
} from '../dist/index.js';

test('structured locale fallback preserves script before language', () => {
  assert.equal(
    matchSupportedLocale('zh-Hant-TW', ['zh-Hant', 'zh', 'en']),
    'zh-Hant'
  );
  assert.equal(
    matchSupportedLocale('sr-Latn-RS', ['sr-Latn', 'sr', 'en']),
    'sr-Latn'
  );
});

test('structured locale fallback removes variants as one layer', () => {
  assert.equal(
    matchSupportedLocale('de-DE-1901', ['de-DE', 'de', 'en']),
    'de-DE'
  );

  // Canonical variant ordering must not manufacture a partial-variant parent.
  assert.equal(
    matchSupportedLocale('sl-rozaj-biske', ['sl-biske', 'sl-rozaj', 'sl', 'en']),
    'sl'
  );
});

test('extension-bearing locale falls back through extension-free structural parents', () => {
  assert.equal(
    matchSupportedLocale('en-US-u-ca-gregory', ['en-US', 'en']),
    'en-US'
  );
});

test('Accept-Language negotiation uses the same structured locale matching', () => {
  assert.equal(
    resolveAcceptLanguage('zh-Hant-TW;q=1,en;q=0.9', ['zh-Hant', 'zh', 'en']),
    'zh-Hant'
  );
});

test('region-disambiguated script branches precede the generic language', () => {
  for (const [requested, regional, script, generic] of [
    ['zh-TW', 'zh-Hant-TW', 'zh-Hant', 'zh'],
    ['sr-ME', 'sr-Latn-ME', 'sr-Latn', 'sr'],
    ['az-IR', 'az-Arab-IR', 'az-Arab', 'az'],
  ]) {
    assert.equal(matchSupportedLocale(requested, [generic, script, regional]), regional);
    assert.equal(matchSupportedLocale(requested, [generic, script]), script);
    assert.equal(resolveAcceptLanguage(requested + ';q=0.8,en;q=0.5', [generic, script, 'en']), script);
  }
  assert.equal(matchSupportedLocale('en', ['en-US', 'en-Latn']), undefined);
  assert.equal(matchSupportedLocale('und-TW', ['zh-Hant', 'zh']), undefined);
});

test('CLDR same-language regional parents precede generic catalogs', () => {
  for (const [requested, parent, generic] of [
    ['es-MX', 'es-419', 'es'],
    ['en-GB', 'en-001', 'en'],
    ['pt-AO', 'pt-PT', 'pt'],
    ['zh-Hant-MO', 'zh-Hant-HK', 'zh-Hant'],
    ['zh-MO', 'zh-Hant-HK', 'zh-Hant'],
  ]) {
    assert.equal(matchSupportedLocale(requested, [generic, parent]), parent);
  }
  assert.equal(matchSupportedLocale('en-AT', ['en', 'en-001', 'en-150']), 'en-150');
  assert.equal(matchSupportedLocale('en-AT', ['en', 'en-001']), 'en-001');
  assert.equal(matchSupportedLocale('en-Cyrl-GB', ['en-001', 'en-Cyrl', 'en']), 'en-Cyrl');
  assert.equal(matchSupportedLocale('hi-Latn-IN', ['en-IN', 'en', 'hi']), 'hi');
});

test('fallback retains variant and extension compatibility', () => {
  const requested = 'zh-TW-u-ca-chinese';
  assert.equal(matchSupportedLocale(requested, ['zh-Hant', 'zh']), 'zh-Hant');
  assert.equal(matchSupportedLocale(requested, [requested, 'zh-Hant']), requested);
  assert.equal(matchSupportedLocale('en-GB-oxendict', ['en-GB', 'en-001', 'en']), 'en-GB');
});

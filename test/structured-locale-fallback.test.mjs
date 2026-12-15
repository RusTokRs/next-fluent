import test from 'node:test';
import assert from 'node:assert/strict';
import { automaticCatalogFallbacks } from '../dist/catalog-fallbacks.js';

import {
  matchSupportedLocale,
  resolveAcceptLanguage,
  getLocaleDirection,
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
  assert.equal(matchSupportedLocale('und-CA', ['ca-CA']), undefined);
  assert.equal(matchSupportedLocale('und-CA', ['und-CA', 'ca-CA']), 'und-CA');
  assert.equal(resolveAcceptLanguage('und-CA', ['ca-CA']), undefined);
});

test('regional script equivalence is symmetric and never crosses an explicit script', () => {
  assert.equal(matchSupportedLocale('en-GB', ['en-Latn-GB', 'en']), 'en-Latn-GB');
  assert.equal(matchSupportedLocale('en-Latn-GB', ['en-GB', 'en']), 'en-GB');
  assert.equal(matchSupportedLocale('ru-RU', ['ru-Cyrl-RU', 'ru']), 'ru-Cyrl-RU');
  assert.equal(matchSupportedLocale('zh-Hans-CN', ['zh-CN', 'zh']), 'zh-CN');

  // The likely regional script for az-IR is Arab, so explicit Latn must stay.
  assert.equal(matchSupportedLocale('az-Latn-IR', ['az-IR', 'az-Latn', 'az']), 'az-Latn');
  assert.equal(matchSupportedLocale('en-Cyrl-GB', ['en-GB', 'en-Cyrl', 'en']), 'en-Cyrl');
});

test('unknown Zzzz/ZZ markers retain exact priority but are absent from later fallback', () => {
  assert.equal(matchSupportedLocale('pa-Zzzz-PK', ['pa-Zzzz-PK', 'pa-Arab']), 'pa-Zzzz-PK');
  assert.equal(matchSupportedLocale('pa-Zzzz-PK', ['pa-PK', 'pa-Arab-PK', 'pa']), 'pa-PK');
  assert.equal(matchSupportedLocale('pa-Zzzz-PK', ['pa-Arab-PK', 'pa']), 'pa-Arab-PK');
  assert.equal(matchSupportedLocale('en-ZZ', ['en']), 'en');
  assert.equal(matchSupportedLocale('en-Zzzz-ZZ', ['en']), 'en');
  assert.equal(matchSupportedLocale('pa-Arab-ZZ', ['pa-Arab', 'pa']), 'pa-Arab');
  assert.equal(matchSupportedLocale('qaa-Zzzz-AQ', ['qaa-AQ', 'qaa']), 'qaa-AQ');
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


test('regional parents resolve equivalent script spellings before broader catalogs', () => {
  for (const [requested, parent, generic] of [
    ['en-GB', 'en-Latn-001', 'en'],
    ['en-Latn-GB', 'en-Latn-001', 'en-Latn'],
    ['en-AT', 'en-Latn-150', 'en'],
    ['es-MX', 'es-Latn-419', 'es'],
    ['pt-AO', 'pt-Latn-PT', 'pt'],
    ['zh-Hant-MO', 'zh-HK', 'zh-Hant'],
  ]) {
    assert.equal(matchSupportedLocale(requested, [generic, parent]), parent);
    assert.equal(resolveAcceptLanguage(requested + ',en;q=0.5', [generic, parent]), parent);
    assert.equal(matchSupportedLocale(requested, [parent, requested]), requested);
  }
  assert.equal(matchSupportedLocale('en-GB', ['en-Latn-001', 'en-001']), 'en-001');
  assert.equal(matchSupportedLocale('zh-Hant-MO', ['zh-HK', 'zh-Hant-HK']), 'zh-Hant-HK');
  assert.equal(matchSupportedLocale('en-Cyrl-GB', ['en-Latn-001', 'en-Cyrl']), 'en-Cyrl');
});

test('locale direction follows explicit and region-inferred scripts', () => {
  for (const locale of [
    'ar', 'he', 'iw_IL', 'fa', 'ur', 'az-Arab', 'az-IR', 'pa-PK',
    'ff-Adlm', 'qaa-Hebr', 'und-Arab', 'ar-Zzzz',
  ]) {
    assert.equal(getLocaleDirection(locale), 'rtl', locale);
  }
  for (const locale of [
    'en', 'ru-UA', 'fr-CA', 'ar-Latn', 'he-Latn', 'az-Latn-IR',
    'pa-IN', 'ff-Latn', 'und', 'und-IR', 'qaa', 'invalid!!', null,
    ' '.repeat(65) + 'ar',
  ]) {
    assert.equal(getLocaleDirection(locale), 'ltr', String(locale));
  }
});

test('regional parent parity keeps equivalent spellings ahead of the next parent', () => {
  // Mirrors rustok-ui-i18n's regional_parent_equivalents_precede_broader_catalogs.
  for (const [requested, parent, equivalent, broader] of [
    ['en-GB', 'en-001', 'en-Latn-001', 'en'],
    ['en-AT', 'en-150', 'en-Latn-150', 'en-001'],
    ['es-MX', 'es-419', 'es-Latn-419', 'es'],
    ['pt-AO', 'pt-PT', 'pt-Latn-PT', 'pt'],
    ['zh-Hant-MO', 'zh-Hant-HK', 'zh-HK', 'zh-Hant'],
  ]) {
    assert.equal(matchSupportedLocale(requested, [broader, equivalent, parent]), parent);
    assert.equal(matchSupportedLocale(requested, [broader, equivalent]), equivalent);
    assert.equal(resolveAcceptLanguage(requested, [broader, equivalent]), equivalent);
    assert.deepEqual(
      automaticCatalogFallbacks(requested, [broader, equivalent, parent], broader),
      [parent, equivalent, broader],
      requested
    );
  }
  assert.deepEqual(
    automaticCatalogFallbacks('en-Cyrl-GB', ['en-Latn-001', 'en-Cyrl', 'en'], 'en'),
    ['en-Cyrl', 'en']
  );
});

test('undetermined languages preserve only exact and extension-free catalog identities', () => {
  // Mirrors the Rust structural lookup boundary, not the host default policy.
  for (const [requested, exact] of [
    ['und', 'und'],
    ['und-CA', 'und-CA'],
    ['und-Arab-IR', 'und-Arab-IR'],
    ['und-Zzzz-ZZ', 'und-Zzzz-ZZ'],
    ['und-CA-u-nu-latn', 'und-CA'],
  ]) {
    const unrelated = ['und', 'und-Arab', 'en', 'ar', 'fa', 'ca-CA'].filter(
      (locale) => locale !== exact
    );
    assert.equal(matchSupportedLocale(requested, unrelated), undefined);
    assert.equal(matchSupportedLocale(requested, [...unrelated, exact]), exact);
    assert.equal(resolveAcceptLanguage(requested, unrelated), undefined);
    assert.deepEqual(automaticCatalogFallbacks(requested, unrelated, 'en'), ['en']);
  }
});

test('automatic fallback includes configured parents of the default locale after its exact catalog', () => {
  // Mirrors the Rust structural_fallback_preserves_script_region_order contract.
  const locales = ['en', 'en-Latn', 'zh', 'en-Latn-001', 'en-001',
    'en-Latn-GB', 'en-GB', 'zh-Hant', 'zh-TW', 'zh-Hant-TW'];
  assert.deepEqual(
    automaticCatalogFallbacks('zh-Hant-TW', locales, 'en-GB'),
    ['zh-TW', 'zh-Hant', 'zh', 'en-GB', 'en-Latn-GB', 'en-001', 'en-Latn-001', 'en-Latn', 'en']
  );
  assert.deepEqual(
    automaticCatalogFallbacks('en-Latn-GB', ['en-GB', 'en-Latn-GB', 'en-001', 'en'], 'en-GB'),
    ['en-GB', 'en-001', 'en']
  );
  assert.deepEqual(
    automaticCatalogFallbacks('fr', ['fr', 'en-GB', 'en-Latn-001'], 'en-GB'),
    ['en-GB', 'en-Latn-001']
  );
  assert.deepEqual(
    automaticCatalogFallbacks('fr', ['fr', 'und-CA', 'und', 'en'], 'und-CA'),
    ['und-CA']
  );
});

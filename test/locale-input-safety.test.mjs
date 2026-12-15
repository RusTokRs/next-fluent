import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createFluentBundle,
  normalizeLocaleTag,
  resolveAcceptLanguage,
  validateI18nConfig,
} from '../dist/index.js';

test('oversized locale input is rejected before normalization work', () => {
  const oversized = `en-${'a'.repeat(62)}`;
  assert.ok(oversized.length > 64);
  assert.equal(normalizeLocaleTag(oversized), undefined);
});

test('oversized Accept-Language candidate does not block a later supported locale', () => {
  const oversized = `en-${'a'.repeat(62)}`;
  assert.equal(
    resolveAcceptLanguage(`${oversized},ru;q=0.9`, ['en', 'ru']),
    'ru'
  );
});

test('Accept-Language preserves q priority and first-seen ties', () => {
  const locales = ['en', 'ru', 'de'];

  assert.equal(
    resolveAcceptLanguage('ru;q=0.8,en;q=0.8,de;q=0.7', locales),
    'ru'
  );
  assert.equal(
    resolveAcceptLanguage('ru;q=0.8,en;q=0.9,de;q=0.7', locales),
    'en'
  );
  assert.equal(
    resolveAcceptLanguage('*;q=0.7,ru;q=0.8', locales),
    'ru'
  );
  assert.equal(
    resolveAcceptLanguage('*;q=0.9,ru;q=0.8', locales),
    'en'
  );
});

test('Accept-Language rejects malformed or out-of-range qvalues', () => {
  const locales = ['en', 'ru'];

  for (const invalidQuality of ['bogus', '2', '1.5', '.8', '0.1234', '1.001', '.']) {
    assert.equal(
      resolveAcceptLanguage(`ru;q=${invalidQuality},en;q=0.5`, locales),
      'en',
      `invalid q=${invalidQuality} must not promote ru`
    );
  }

  assert.equal(resolveAcceptLanguage('ru;Q=1.000,en;q=0.9', locales), 'ru');
  assert.equal(resolveAcceptLanguage('ru;q=0.123,en;q=0.5', locales), 'en');
  assert.equal(resolveAcceptLanguage('ru;q=0,en', locales), 'en');
});

test('q=0 language ranges exclude matching descendants, not parent fallbacks', () => {
  assert.equal(
    resolveAcceptLanguage('en;q=0,*;q=1', ['en-US', 'fr'], 'en-US'),
    'fr'
  );
  assert.equal(
    resolveAcceptLanguage('en-US;q=0,*;q=1', ['en', 'fr'], 'en'),
    'en'
  );
  assert.equal(
    resolveAcceptLanguage('en-US;q=0,*;q=1', ['en-US-u-ca', 'fr'], 'en-US-u-ca'),
    'fr'
  );
  assert.equal(
    resolveAcceptLanguage('iw;q=0,*;q=1', ['he-IL', 'fr'], 'he-IL'),
    'fr'
  );
});

test('Accept-Language exclusions apply to structural fallback and named ranges', () => {
  assert.equal(resolveAcceptLanguage('fr-FR, fr;q=0, ru;q=0.8', ['fr', 'ru']), 'ru');
  assert.equal(resolveAcceptLanguage('fr;q=0, fr-CA', ['fr', 'fr-CA']), 'fr-CA');
  assert.equal(resolveAcceptLanguage('zh-Hant-TW, zh-Hant;q=0, en;q=0.8', ['zh-Hant', 'zh', 'en']), 'zh');
  assert.equal(resolveAcceptLanguage('iw;q=0, he;q=0.8', ['he']), 'he');
  assert.equal(resolveAcceptLanguage('he;q=0.8, iw;q=0', ['he']), 'he');
  assert.equal(resolveAcceptLanguage('fr-FR, *;q=0', ['fr', 'en']), undefined);
  assert.equal(resolveAcceptLanguage('*;q=0, ru;q=0.8', ['en', 'ru']), 'ru');
});

test('wildcards exclude named ranges and cannot mask a viable later preference', () => {
  assert.equal(resolveAcceptLanguage('*;q=1, ru;q=0.5', ['ru', 'en'], 'ru'), 'en');
  assert.equal(resolveAcceptLanguage('*;q=1, ru;q=0.5, en;q=0', ['en', 'ru'], 'en'), 'ru');
  assert.equal(resolveAcceptLanguage('*;q=1, en;q=0', ['en']), undefined);
  assert.equal(resolveAcceptLanguage('*;q=0, *;q=0.8', ['en']), 'en');
  assert.equal(resolveAcceptLanguage('en;q=0, fr;q=0, *', ['fr', 'en', 'ru'], 'en'), 'ru');
});

test('Accept-Language bounds are checked before matching', () => {
  const supported = ['en', 'ru'];
  const within = Array.from({ length: 63 }, () => 'xx').join(',') + ',ru;q=0.9';
  assert.equal(resolveAcceptLanguage(within, supported), 'ru');
  assert.equal(resolveAcceptLanguage(within + ',en', supported), undefined);
  assert.equal(resolveAcceptLanguage('ru,' + 'é'.repeat(2047), supported), undefined);
  assert.equal(resolveAcceptLanguage('ru,' + 'é'.repeat(2046), supported), 'ru');
});

test('bounded surrounding whitespace is still trimmed', () => {
  assert.equal(
    normalizeLocaleTag('        ru_RU        '),
    'ru-RU'
  );
});

test('oversized raw padding is rejected before trim work', () => {
  const padded = `${' '.repeat(32)}ru_RU${' '.repeat(32)}`;
  assert.ok(padded.length > 64);
  assert.equal(normalizeLocaleTag(padded), undefined);
});

test('oversized configuration diagnostics do not retain locale payloads', () => {
  const oversized = `en-${'a'.repeat(512)}`;

  assert.throws(
    () => validateI18nConfig({ locales: [oversized], defaultLocale: 'en' }),
    (error) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes(oversized), false);
      assert.match(error.message, new RegExp(`oversized locale: ${oversized.length} code units`));
      return true;
    }
  );

  assert.throws(
    () => validateI18nConfig({ locales: ['en'], defaultLocale: oversized }),
    (error) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes(oversized), false);
      assert.match(error.message, new RegExp(`oversized locale: ${oversized.length} code units`));
      return true;
    }
  );
});

test('configuration rejects duplicate canonical locale identities', () => {
  for (const locales of [
    ['en-US', 'en_US'],
    ['EN-us', 'en-US'],
    ['sr-Latn-RS', 'sr_latn_rs'],
  ]) {
    assert.throws(
      () => validateI18nConfig({ locales, defaultLocale: locales[0] }),
      (error) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /Duplicate locale identity in "locales"/);
        return true;
      },
      `canonical duplicates must be rejected: ${locales.join(', ')}`
    );
  }
});

test('configuration keeps distinct locale identities and canonical default membership', () => {
  assert.doesNotThrow(() =>
    validateI18nConfig({ locales: ['en-US', 'en-GB', 'sr-Latn-RS'], defaultLocale: 'en_US' })
  );
});

test('malformed runtime config values produce controlled bounded errors', () => {
  for (const invalidLocale of [null, undefined, 42, true, {}, []]) {
    assert.throws(
      () => validateI18nConfig({ locales: [invalidLocale], defaultLocale: 'en' }),
      (error) => {
        assert.ok(error instanceof Error);
        assert.equal(error.name, 'Error');
        assert.match(error.message, /Invalid locale tag in "locales": "<non-string locale:/);
        return true;
      }
    );
  }

  for (const invalidDefault of [null, undefined, 42, true, {}, []]) {
    assert.throws(
      () => validateI18nConfig({ locales: ['en'], defaultLocale: invalidDefault }),
      (error) => {
        assert.ok(error instanceof Error);
        assert.equal(error.name, 'Error');
        assert.match(error.message, /Invalid "defaultLocale": "<non-string locale:/);
        return true;
      }
    );
  }
});

test('low-level Fluent bundle construction uses the shared locale boundary', () => {
  const bundle = createFluentBundle('ru_RU', 'title = Заголовок');
  assert.deepEqual(bundle.locales, ['ru-RU']);

  assert.throws(
    () => createFluentBundle('not@a@locale', 'title = Title'),
    /Invalid Fluent bundle locale/
  );

  const oversized = `en-${'a'.repeat(512)}`;
  assert.throws(
    () => createFluentBundle(oversized, 'title = Title'),
    (error) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes(oversized), false);
      assert.match(error.message, new RegExp(`oversized locale: ${oversized.length} code units`));
      return true;
    }
  );

  for (const invalidLocale of [null, undefined, 42, true, {}, []]) {
    assert.throws(
      () => createFluentBundle(invalidLocale, 'title = Title'),
      (error) => {
        assert.ok(error instanceof Error);
        assert.equal(error.name, 'Error');
        assert.match(error.message, /Invalid Fluent bundle locale: "<non-string locale:/);
        return true;
      }
    );
  }
});

test('shared preference API retains wildcards, rejections and canonical aliases', async () => {
  const { parseAcceptLanguage, acceptedLanguageRanges } = await import('../dist/utils.js');
  assert.deepEqual(parseAcceptLanguage('iw_IL-u-ca-hebrew;q=0.8, *;q=0.5, en;q=0'), [
    { range: 'he-IL-u-ca-hebrew', qualityThousandths: 800 },
    { range: null, qualityThousandths: 500 },
    { range: 'en', qualityThousandths: 0 },
  ]);
  assert.deepEqual(acceptedLanguageRanges('iw;q=0.3, he;q=0.9, fr;q=0.9'), ['he', 'fr']);
});

test('both shared and resolving parsers reject malformed ranges without promoting them', async () => {
  const { parseAcceptLanguage, acceptedLanguageRanges } = await import('../dist/utils.js');
  const supported = ['en', 'ru'];
  for (const malformed of [
    'ru;q 0', 'ru;q:0', 'ru;q 0=1', 'ru;=0', 'ru;', 'ru;Q',
    'ru;q=0;q=1', 'ru;q=1;q=0', '"ru"', 'ru\r\n', 'ru;ignored=\0',
    '\u00a0ru', 'ru;q=1\x7f',
  ]) {
    const header = malformed + ',en;q=0.5';
    assert.deepEqual(acceptedLanguageRanges(header), ['en'], malformed);
    assert.equal(resolveAcceptLanguage(header, supported), 'en', malformed);
  }
  assert.deepEqual(parseAcceptLanguage('ru;flag;Q = 0.8, en;extra=value;q=0.7'), [
    { range: 'ru', qualityThousandths: 800 },
    { range: 'en', qualityThousandths: 700 },
  ]);
  assert.deepEqual(parseAcceptLanguage('en,' + 'é'.repeat(2047)), []);
  assert.deepEqual(acceptedLanguageRanges(Array(65).fill('en').join(',')), []);
  assert.deepEqual(acceptedLanguageRanges(Array(64).fill('en').join(',')), ['en']);
});

test('raw UTF-8 byte and canonical alias expansion bounds apply to all locale lookups', () => {
  const padded = '\u00a0'.repeat(31) + 'en-US';
  assert.ok(padded.length <= 64);
  assert.equal(normalizeLocaleTag(padded), undefined);
  const alias = 'sh-abcde-fghij-klmno-pqrst-uvwxy-zabcd-efghi-jklmn-opqrs-tuvwx';
  assert.ok(alias.length <= 64 && alias.length + 5 > 64);
  assert.equal(normalizeLocaleTag('sh'), 'sr-Latn');
  assert.equal(normalizeLocaleTag(alias), undefined);
  assert.equal(resolveAcceptLanguage(alias + ',en;q=0.5', ['en']), 'en');
});

test('malformed locale cannot mask ranked wildcards, aliases or exclusions', async () => {
  const { parseAcceptLanguage, acceptedLanguageRanges } = await import('../dist/utils.js');
  const header = 'sl-rozaj-ROZAJ, iw;q=0.2, he;q=0.8, *;q=0.7, de;q=0, en;q=0.5';
  assert.deepEqual(parseAcceptLanguage(header), [
    { range: 'he', qualityThousandths: 800 },
    { range: null, qualityThousandths: 700 },
    { range: 'en', qualityThousandths: 500 },
    { range: 'he', qualityThousandths: 200 },
    { range: 'de', qualityThousandths: 0 },
  ]);
  assert.deepEqual(acceptedLanguageRanges(header), ['he', 'en']);
  assert.equal(resolveAcceptLanguage(header, ['he', 'fr', 'de', 'en']), 'he');
  assert.equal(resolveAcceptLanguage(header, ['de', 'fr', 'en'], 'de'), 'fr');
  assert.equal(resolveAcceptLanguage(header, ['de', 'en'], 'de'), 'en');
});

import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeUsage } from '../dist/usage.js';

const catalogs = { en: 'checkout-title = Checkout\n' };

test('nested namespace properties do not become the translator namespace', () => {
  const report = analyzeUsage(
    catalogs,
    [{
      path: 'app/page.tsx',
      content: [
        "const t = await getTranslations({ nested: { namespace: 'checkout' } });",
        "t('title');",
      ].join('\n'),
    }],
    { referenceLocale: 'en' }
  );

  assert.equal(report.dynamicSites, 0);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing').map((issue) => issue.key), ['title']);
  assert.deepEqual(report.usedKeys, []);
});

test('a top-level namespace overridden by an object spread remains unverifiable', () => {
  const report = analyzeUsage(
    catalogs,
    [{
      path: 'app/page.tsx',
      content: [
        "const t = await getTranslations({ namespace: 'checkout', ...options });",
        "t('not-in-catalog');",
      ].join('\n'),
    }],
    { referenceLocale: 'en' }
  );

  assert.equal(report.dynamicSites, 1);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
});

test('top-level escaped namespace strings are decoded before key resolution', () => {
  const source = String.raw`const t = await getTranslations({ namespace: 'check\u006fut' });
t('title');`;
  const report = analyzeUsage(
    catalogs,
    [{ path: 'app/page.tsx', content: source }],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.usedKeys, ['checkout-title']);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
});

test('createTranslator follows runtime namespace argument precedence', () => {
  const report = analyzeUsage(
    { en: 'checkout-title = Checkout\nnav-title = Navigation\n' },
    [{
      path: 'app/page.tsx',
      content: [
        "const a = createTranslator(bundle, { namespace: 'checkout' }, 'nav');",
        "a('title');",
        "const b = createTranslator(bundle, 'checkout', 'nav');",
        "b('title');",
        "const d = createTranslator(bundle, { locales: ['en'], namespace: 'checkout' }, 'nav');",
        "d('title');",
        "const c = createTranslator(bundle, options, 'nav');",
        "c('not-in-catalog');",
      ].join('\n'),
    }],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.usedKeys, ['checkout-title', 'nav-title']);
  assert.equal(report.dynamicSites, 1);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
});

test('comments around a top-level namespace property do not hide the literal', () => {
  const source = [
    'const t = await getTranslations({',
    '  /* `namespace` is documented here */',
    '  note: "A `namespace` option",',
    "  namespace /* comment after key */: /* comment before value */ 'checkout',",
    '});',
    "t('title');",
  ].join('\n');
  const report = analyzeUsage(
    catalogs,
    [{ path: 'app/page.tsx', content: source }],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.usedKeys, ['checkout-title']);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
});

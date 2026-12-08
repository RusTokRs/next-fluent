import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeUsage, collectCallSites } from '../dist/usage.js';

const CATALOG = `
hello = Hello
checkout-title = Checkout
checkout-total = Total
orphan-key = Nobody uses this
`;

const file = (path, content) => ({ path, content });

test('usage lexer balances nested arguments and removes inline comments', () => {
  const report = analyzeUsage(
    { en: CATALOG },
    [
      file(
        'app/page.tsx',
        String.raw`const t = getTranslations({
  namespace: /* comma, closing ) and brace } are comment text */ 'checkout',
  locale: choose('en', { fallback: 'ru, fr' }),
});
t('total');`
      ),
    ],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.usedKeys, ['checkout-total']);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);

  const malformed = collectCallSites({
    path: 'app/broken.tsx',
    content: "const t = useTranslations();\nt('hello'",
  });
  assert.deepEqual(malformed.sites, [], 'an unterminated call is not guessed as a static key');
});

test('usage lexer decodes hexadecimal, Unicode, static-template and line-continuation literals', () => {
  const source = [
    'const t = useTranslations();',
    String.raw`t('h\x65llo');`,
    String.raw`t('hell\u006f');`,
    String.raw`t('h\u{65}llo');`,
    't(`hello`);',
    "t('hel\\\nlo');",
    String.raw`t('hello\q');`,
  ].join('\n');

  const report = analyzeUsage(
    { en: CATALOG },
    [file('app/page.tsx', source)],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.usedKeys, ['hello']);
  assert.equal(report.dynamicSites, 1);
  assert.equal(report.issues.filter((issue) => issue.kind === 'dynamic').length, 1);
});

test('namespace object parsing handles nested values, computed keys, locales overloads and spreads', () => {
  const source = [
    'const a = createTranslator(bundle, {',
    '  /* nested options do not hide the namespace */',
    "  namespace: 'checkout',",
    "  options: { fallbackBundles: [{ locale: 'en', values: ['a', 'b'] }] },",
    '});',
    "a('total');",
    "const b = getTranslations({ ['namespace']: 'checkout', locale: 'en' });",
    "b('title');",
    "const c = createTranslator(bundle, { locales, namespace: 'login' }, 'checkout');",
    "c('total');",
    "const d = getTranslations({ ...shared, namespace: 'checkout' });",
    "d('not-a-key');",
  ].join('\n');

  const report = analyzeUsage(
    { en: CATALOG },
    [file('app/page.tsx', source)],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.usedKeys, ['checkout-title', 'checkout-total']);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
  assert.equal(report.dynamicSites, 1);
  assert.equal(report.issues.filter((issue) => issue.kind === 'dynamic').length, 1);
});

test('regex literals after control conditions cannot masquerade as translator calls', () => {
  const source = [
    'const t = useTranslations();',
    "if (ready) /t('orphan-key')/.test(value);",
    "t('hello');",
  ].join('\n');

  const report = analyzeUsage({ en: CATALOG }, [file('app/page.tsx', source)], { referenceLocale: 'en' });
  assert.deepEqual(report.usedKeys, ['hello']);
  assert.ok(report.issues.some((issue) => issue.kind === 'unused' && issue.key === 'orphan-key'));
});

test('division after postfix increment is not mistaken for a regex literal', () => {
  const source = [
    'const t = useTranslations();',
    'let count = 0;',
    "const ratio = count++ / t('hello').length / total;",
  ].join('\n');

  const report = analyzeUsage({ en: CATALOG }, [file('app/page.tsx', source)], { referenceLocale: 'en' });
  assert.deepEqual(report.usedKeys, ['hello']);
  assert.ok(!report.issues.some((issue) => issue.kind === 'unused' && issue.key === 'hello'));
});
test('regex literals and regex character classes cannot masquerade as translator calls', () => {
  const source = [
    'const t = useTranslations();',
    String.raw`const pattern = /t\('orphan-key'\)/g;`,
    String.raw`function matches(value) { return /[a-z/]+t\('orphan-key'\)/.test(value); }`,
    "t('hello');",
  ].join('\n');

  const report = analyzeUsage(
    { en: CATALOG },
    [file('app/page.tsx', source)],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.usedKeys, ['hello']);
  assert.ok(
    report.issues.some((issue) => issue.kind === 'unused' && issue.key === 'orphan-key'),
    'text inside a regex literal must not count as usage'
  );
});

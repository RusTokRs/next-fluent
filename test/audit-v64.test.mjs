import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeUsage } from '../dist/usage.js';

const catalogs = {
  en: 'nav-home = Home\ncheckout-total = Total\nhello = Hello\norphan = Orphan\n',
};
const analyze = (content) => analyzeUsage(catalogs, [{ path: 'app/page.tsx', content }]);

test('namespace imports resolve only factories exposed by their entry point', () => {
  const report = analyze([
    "import * as Client from '@rustokrs/next-fluent/client';",
    "import * as Server from '@rustokrs/next-fluent/server';",
    "const nav = Client.useTranslations('nav');",
    "const checkout = await Server.getTranslations('checkout');",
    "nav('home');",
    "checkout('total');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['checkout-total', 'nav-home']);
  assert.deepEqual(report.issues.filter((i) => i.kind !== 'unused'), []);
});

test('namespace imports shadowed by local values are not mistaken for package factories', () => {
  const report = analyze([
    "import * as Fluent from '@rustokrs/next-fluent/client';",
    'function Component(Fluent) {',
    "  const t = Fluent.useTranslations('nav');",
    "  t('orphan');",
    '}',
    "const valid = Fluent.useTranslations('nav');",
    "valid('home');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['nav-home']);
  assert.ok(report.issues.some((i) => i.kind === 'unused' && i.key === 'orphan'));
  assert.deepEqual(report.issues.filter((i) => i.kind === 'missing'), []);
});

test('mutable translators follow factory and alias assignments, then stop after unrelated writes', () => {
  const report = analyze([
    'let t;',
    "t = useTranslations('nav');",
    "t('home');",
    "const checkout = getTranslations('checkout');",
    't = checkout;',
    "t('total');",
    't = createFormatter();',
    "t('orphan');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['checkout-total', 'nav-home']);
  assert.deepEqual(report.issues.filter((i) => i.kind === 'missing'), []);
  assert.ok(report.issues.some((i) => i.kind === 'unused' && i.key === 'orphan'));
});

test('a mutable translator reassigned to an unrelated value no longer marks keys as used', () => {
  const report = analyze([
    "let t = useTranslations('nav');",
    "t('home');",
    't = formatter;',
    "t('orphan');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['nav-home']);
  assert.ok(report.issues.some((i) => i.kind === 'unused' && i.key === 'orphan'));
});

test('typed object and array destructured parameters shadow outer translator names', () => {
  const report = analyze([
    "const t = useTranslations('nav');",
    'function Row({ t, row: { key }, ...rest }: Props) {',
    '  t(key);',
    '  return rest.label;',
    '}',
    'const Callback = ([t, key]: [Translator, string]) => {',
    "  t('total');",
    '};',
    "t('home');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['checkout-total', 'nav-home']);
  assert.equal(report.dynamicSites, 1);
  assert.deepEqual(report.issues.filter((i) => i.kind === 'missing'), []);
});

test('a parameter default assigning its own binding does not invalidate an outer translator', () => {
  const report = analyze([
    "const t = useTranslations('nav');",
    'function helper(t = fallback) { return t; }',
    "t('home');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['nav-home']);
  assert.deepEqual(report.issues.filter((i) => i.kind === 'missing' || i.kind === 'dynamic'), []);
});

test('nested template interpolations do not split call arguments at inner commas', () => {
  const tick = String.fromCharCode(96);
  const interpolation = '$' + '{';
  const expression = tick + 'prefix-' + interpolation +
    'format({ value: ' + tick + 'nested,' + interpolation +
    'choose(a, b)}' + tick + ' })}' + tick;
  const report = analyze([
    'const t = useTranslations();',
    't(' + expression + ', { fallback: "a,b" });',
    "t('hello');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['hello']);
  assert.equal(report.dynamicSites, 1);
  assert.deepEqual(report.issues.filter((i) => i.kind === 'missing'), []);
});

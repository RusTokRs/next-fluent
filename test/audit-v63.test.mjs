import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeUsage } from '../dist/usage.js';

const catalogs = { en: 'nav-home = Home\ncheckout-total = Total\nhello = Hello\norphan = Orphan\n' };
const analyze = (content) => analyzeUsage(catalogs, [{ path: 'app/page.tsx', content }]);

test('a forward declaration in an enclosing scope resolves a helper without leaking sibling namespaces', () => {
  const report = analyze([
    "function helper() { return t('home'); }",
    "const t = useTranslations('nav');",
    "function Other() { const t = useTranslations('checkout'); t('total'); }",
    'helper();',
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['checkout-total', 'nav-home']);
  assert.deepEqual(report.issues.filter((i) => i.kind === 'missing' || i.kind === 'dynamic'), []);
});

test('same-file evidence supports dynamic keys passed through props without assuming their namespace', () => {
  const report = analyze([
    "function A() { const t = useTranslations('nav'); t('home'); }",
    'function Row({ t, row }) { return t(row.key); }',
  ].join('\n'));
  assert.equal(report.dynamicSites, 1);
  assert.deepEqual(report.usedKeys, ['nav-home']);
});

test('named package factory imports and simple typed declarations retain the namespace', () => {
  const report = analyze([
    "import { useTranslations as useT } from '@rustokrs/next-fluent/client';",
    "import { getTranslations as getT } from /* module */ '@rustokrs/next-fluent/server';",
    "import { createTranslator as make } from '@rustokrs/next-fluent/factory';",
    "const tr: Translations<'nav'> = useT('nav');",
    "const alias: Translations = tr;",
    "alias('home');",
    "const server: Translations = await getT({ namespace: 'checkout' });",
    "server('total');",
    "const factory = make(bundle, 'nav');",
    "factory('home');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['checkout-total', 'nav-home']);
  assert.deepEqual(report.issues.filter((i) => i.kind !== 'unused'), []);
});

test('unrelated imports and locally shadowed factory aliases do not claim catalog keys', () => {
  const report = analyze([
    "import { useTranslations } from 'unrelated';",
    "import { useTranslations as useT } from '@rustokrs/next-fluent/client';",
    "const tr = useTranslations();",
    "tr('orphan');",
    "function Other(useT) { const other = useT(); other('orphan'); }",
    "const valid = useT('nav');",
    "valid('home');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['nav-home']);
});

test('JSX scans only top-level ids and respects explicit id after a spread', () => {
  const report = analyze([
    '<FormattedMessage icon={<span id="orphan" />} id="hello" />;',
    '<FormattedMessage icon={<span id="orphan" />} />;',
    '<FormattedMessage {...props} id={"nav-home"} />;',
    '<FormattedMessage id="orphan" {...props} />;',
    '<FormattedMessage id={/* comment */ "checkout-total"} />;',
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['checkout-total', 'hello', 'nav-home']);
  assert.equal(report.dynamicSites, 1);
});

test('JSX entity text remains advisory instead of being decoded as JavaScript escapes', () => {
  const report = analyze('<FormattedMessage id="nav&#45;home" />;');
  assert.deepEqual(report.usedKeys, []);
  assert.equal(report.dynamicSites, 1);
});

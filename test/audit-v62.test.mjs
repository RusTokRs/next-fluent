import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeUsage, collectCallSites } from '../dist/usage.js';

const catalogs = {
  en: 'nav-home = Home\ncheckout-total = Total\nhello = Hello\norphan = Orphan\n',
};
const analyze = (content) => analyzeUsage(catalogs, [{ path: 'app/page.tsx', content }]);

test('nested and sibling brace scopes do not overwrite the enclosing translator namespace', () => {
  const report = analyze([
    "const t = useTranslations('nav');",
    'function Checkout() {',
    "  const t = useTranslations('checkout');",
    "  t('total');",
    '}',
    "t('home');",
    'function Nav() {',
    "  t('home');",
    '}',
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['checkout-total', 'nav-home']);
  assert.deepEqual(report.issues.filter((i) => i.kind === 'missing'), []);
});

test('a sibling-only binding does not assign a namespace to an unrelated conventional name', () => {
  const report = analyze([
    "function Checkout() { const t = useTranslations('checkout'); t('total'); }",
    "function Other() { t('home'); }",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['checkout-total']);
  assert.equal(report.dynamicSites, 1);
  assert.deepEqual(report.issues.filter((i) => i.kind === 'missing'), []);
});

test('ordinary local declarations and simple parameters shadow outer translator bindings', () => {
  const content = [
    "const t = useTranslations('nav');",
    "function withParameter(t) { t('external'); }",
    "const callback = (t) => { t('external'); };",
    "const callback2 = t => { t('external'); };",
    "{ const t = other; t('external'); }",
    "t('home');",
  ].join('\n');
  const report = analyze(content);
  assert.deepEqual(report.usedKeys, ['nav-home']);
  assert.deepEqual(report.issues.filter((i) => i.kind === 'missing'), []);
  assert.equal(report.dynamicSites, 4);
  const { sites } = collectCallSites({ path: 'app/page.tsx', content });
  assert.equal(sites.filter((site) => site.namespaceKnown).length, 1);
});

test('immutable translator aliases preserve namespace and recognize leading dollar names', () => {
  const report = analyze([
    "const $t = useTranslations('nav');",
    'const tr = $t;',
    'const $alias = tr;',
    "$alias?.('home');",
    "$t('home');",
    "obj.tr('orphan');",
    "obj.$t('orphan');",
    "other$t('orphan');",
    'const notAlias = tr.rich;',
    "notAlias('orphan');",
    "const called = tr('home');",
    "called('orphan');",
    "const conditional = tr ? other : tr;",
    "conditional('orphan');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['nav-home']);
  assert.deepEqual(report.issues.filter((i) => i.kind !== 'unused'), []);
});

test('a recognized translator with a dynamic namespace still reports dynamic key expressions', () => {
  const report = analyze([
    'const tr = useTranslations(namespace);',
    'tr(key);',
    'const alias = tr;',
    'alias.rich(computeKey());',
  ].join('\n'));
  assert.equal(report.dynamicSites, 2);
  assert.deepEqual(report.issues.filter((i) => i.kind === 'dynamic').map((i) => i.line), [2, 4]);
});

test('ignore directives suppress missing-attributes diagnostics as well as missing keys', () => {
  const report = analyze([
    'const t = useTranslations();',
    '// next-fluent-ignore',
    "t.attrs('hello');",
    "t.attrs('hello');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['hello']);
  assert.deepEqual(report.issues.filter((i) => i.kind === 'missing-attributes').map((i) => i.line), [4]);
});

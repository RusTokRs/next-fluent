import test from 'node:test';
import assert from 'node:assert/strict';
import { jsonToFluent } from '../dist/catalog.js';
import { extractMessagesFromFtl, generateTypeDeclarations } from '../dist/typegen.js';
import { checkCatalogs } from '../dist/check.js';
import { listMessageKeys, pickMessages } from '../dist/pick-messages.js';
import { analyzeUsage } from '../dist/usage.js';

test('literal dotted JSON keys cannot collide with nested message paths', () => {
  for (const catalog of [
    { 'a.b': 'first', a: { b: 'second' } },
    { a: { b: 'first' }, 'a.b': { '': 'second', label: 'Label' } },
    { a: { 'b.c': 'first', b: { c: 'second' } } },
  ]) {
    assert.throws(() => jsonToFluent(catalog), /both map to the Fluent message id/);
    assert.throws(() => generateTypeDeclarations(catalog), /both map to the Fluent message id/);
  }
  assert.equal(jsonToFluent({ 'a.b': 'one', a: { c: 'two' } }), 'a-b = one\na-c = two\n');
});

test('each FTL resource has its own BOM and parser boundary', () => {
  const sources = ['\uFEFFcheckout-title = First', '\uFEFFcheckout-total = { $amount }'];
  assert.deepEqual(extractMessagesFromFtl(sources).map((m) => m.id), ['checkout-title', 'checkout-total']);
  assert.deepEqual(listMessageKeys(sources), ['checkout-title', 'checkout-total']);
  assert.match(pickMessages(sources, 'checkout'), /checkout-total =/);
  assert.match(generateTypeDeclarations(sources), /'checkout-total': \{ 'amount': string \| number \| Date \}/);
  assert.deepEqual(checkCatalogs({ en: sources }).issues, []);
  const split = ['checkout-title = First', '    .label = Orphan'];
  assert.throws(() => extractMessagesFromFtl(split), /Fluent parser cannot read/);
  assert.ok(checkCatalogs({ en: split }).issues.some((issue) => issue.kind === 'parse-error'));
});

test('catalog checks and usage analysis discard attributes removed by overrides', () => {
  const en = ['checkout-title = Old\n    .label = Removed', 'checkout-title = New'];
  const ru = 'checkout-title = Новый\n    .label = Лишний';
  const report = checkCatalogs({ en, ru });
  assert.equal(report.keyCount, 1);
  assert.ok(report.issues.some((issue) => issue.kind === 'duplicate' && issue.key === 'checkout-title'));
  assert.ok(report.issues.some((issue) => issue.kind === 'extra' && issue.key === 'checkout-title.label'));
  assert.deepEqual(listMessageKeys(en), ['checkout-title']);
  const usage = analyzeUsage({ en }, [{ path: 'app/page.tsx', content: "const t = useTranslations('checkout');\nt('title.label');" }]);
  assert.ok(usage.issues.some((issue) => issue.kind === 'missing'));
});

test('pruning follows only effective message and term dependencies', () => {
  const sources = [
    'checkout-title = { old-message }\nold-message = Old\n-brand = Old brand',
    'checkout-title = { new-message } { -brand }\nnew-message = New\n-brand = New brand',
  ];
  const pruned = pickMessages(sources, 'checkout');
  assert.doesNotMatch(pruned, /old-message|Old brand/);
  assert.match(pruned, /new-message = New/);
  assert.match(pruned, /-brand = New brand/);
  assert.equal((pruned.match(/^checkout-title =/gm) ?? []).length, 1);
});

test('typegen keeps the complete last definition across resource arrays', () => {
  const declarations = generateTypeDeclarations([
    ['checkout-title = { $old }\n    .label = { $label }'],
    ['checkout-title = { $current }'],
  ]);
  assert.match(declarations, /'checkout-title': \{ 'current': string \| number \| Date \}/);
  assert.doesNotMatch(declarations, /'old'|'label'|checkout-title\.label/);
  const disjoint = checkCatalogs({ en: ['item = Value', 'item =\n    .label = Label'] });
  assert.equal(disjoint.keyCount, 1);
  assert.ok(disjoint.issues.some((issue) => issue.kind === 'duplicate' && issue.key === 'item'));
});

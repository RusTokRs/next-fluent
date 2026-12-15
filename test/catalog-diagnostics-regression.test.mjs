import assert from 'node:assert/strict';
import { test } from 'node:test';
import { warnAboutDroppedEntries } from '../dist/catalog-integrity.js';

test('different broken entries with the same catalog prefix and length are reported', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const prefix = '# ' + 'x'.repeat(80) + '\n';
  const first = prefix + 'broken-a = {\n';
  const second = prefix + 'broken-b = {\n';
  assert.equal(first.length, second.length);
  warnAboutDroppedEntries('en-diagnostics', first);
  warnAboutDroppedEntries('en-diagnostics', second);
  warnAboutDroppedEntries('en-diagnostics', first);
  assert.equal(warn.mock.callCount(), 2);
  assert.match(warn.mock.calls[0].arguments[0], /broken-a/);
  assert.match(warn.mock.calls[1].arguments[0], /broken-b/);
});

test('a BOM does not hide a broken first entry', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  warnAboutDroppedEntries('en-bom-diagnostics', '\uFEFFbroken-first = {\n');
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /broken-first/);
});

test('catalog checks reject lossy numeric source literals and colliding variants', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  const source = `
unsafe = { 9007199254740993 }
rounded = { NUMBER(1.0000000000000001) }
field = Valid
    .label = { DATETIME(1.0000000000000001) }
-term = { 0.00000000000000000001 }
duplicate = { $n ->
    [1] first
    [1.00] second
   *[other] other
}
zero = { $n ->
    [-0] first
   *[0.0] second
}
literal = The number 9007199254740993
string = { "1.0000000000000001" }
valid = { NUMBER(1.00) }
`;
  const issues = checkCatalogs({ en: source }).issues;
  assert.deepEqual(issues.filter(i => i.kind === 'invalid-number').map(i => i.key).sort(),
    ['-term', 'field.label', 'rounded', 'unsafe']);
  assert.deepEqual(issues.filter(i => i.kind === 'duplicate-variant').map(i => i.key).sort(),
    ['duplicate', 'zero']);
});

test('runtime checks numeric variants on cached and uncached resource paths', async () => {
  const { createFluentBundle } = await import('../dist/bundle.js');
  for (const disableCache of [true, false]) {
    assert.throws(() => createFluentBundle('en', 'value = { 9007199254740993 }', { disableCache }), /Unsafe numeric/);
    assert.throws(() => createFluentBundle('en', 'value = { $n ->\n    [1] first\n   *[1.00] second\n}', { disableCache }), /Duplicate FTL/);
    assert.throws(() => createFluentBundle('en', 'value = { NUMBER(0.00000000000000000001) }', { disableCache }), /Unsafe numeric/);
  }
});

test('numeric select arguments reject unsafe values without losing exact bigint display', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
value = { $n ->
    [one] one
    [1] exact
   *[other] other
}
exact = { $n ->
    [1] exact
   *[other] other
}
display = { $n }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en', source), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const huge = 10n ** 400n;
  for (const n of [9007199254740993n, 9007199254740992, NaN, Infinity, 1.234e-19, huge]) {
    assert.equal(t('value', { n }), 'fallback');
    assert.equal(t('exact', { n }), 'fallback');
  }
  assert.equal(t('display', { n: 9007199254740993n }), '9,007,199,254,740,993');
  assert.equal(t('exact', { n: 1n }), 'exact');
  assert.equal(t('value', { n: 1 }), 'one');
  assert.equal(t('display', { n: huge }), huge.toString());
  assert.equal(errors.length, 12);
});

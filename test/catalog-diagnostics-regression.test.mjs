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

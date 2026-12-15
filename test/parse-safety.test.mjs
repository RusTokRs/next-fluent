import test from 'node:test';
import assert from 'node:assert/strict';

import { parseFtl } from '../dist/ftl-parse.js';
import { jsonToFluent } from '../dist/catalog.js';
import { pseudoLocalizeFtl } from '../dist/pseudo.js';
import { checkCatalogs } from '../dist/check.js';
import { pickMessages } from '../dist/pick-messages.js';

const deepBraces = `{${'{'.repeat(4000)}}`;

test('parseFtl turns the parser stack overflow into an actionable error', () => {
  assert.throws(
    () => parseFtl(`a = ${deepBraces}\n`, 'The catalog'),
    (error) => {
      assert.equal(error.name, 'FluentError');
      assert.match(error.message, /nested too deeply for the FTL parser/);
      assert.ok(error.cause instanceof RangeError, 'the original error is preserved as cause');
      return true;
    }
  );
});

test('every catalog consumer reports depth instead of crashing', () => {
  const catalog = `a = ${deepBraces}\n`;
  for (const [name, call] of [
    ['checkCatalogs', () => checkCatalogs({ en: catalog, ru: 'a = 1' })],
    ['pickMessages', () => pickMessages(catalog, 'a')],
    ['pseudoLocalizeFtl', () => pseudoLocalizeFtl(catalog)],
  ]) {
    assert.throws(call, /nested too deeply for the FTL parser/, `${name} leaked a raw error`);
  }
});

test('a deeply nested JSON catalog is rejected with a clear error', () => {
  let node = { leaf: 'x' };
  for (let i = 0; i < 5000; i++) node = { [`n${i}`]: node };
  assert.throws(() => jsonToFluent(node), /nested more than 32 levels deep/);
});

test('ordinary nesting depth is unaffected', () => {
  let node = { leaf: 'x' };
  for (let i = 0; i < 10; i++) node = { [`n${i}`]: node };
  assert.match(jsonToFluent(node), /n9-n8-n7-n6-n5-n4-n3-n2-n1-n0-leaf = x/);
  assert.ok(parseFtl('a = { $x }\n', 'test').body.length === 1);
});

test('runtime and reference parser reject over-deep FTL before recursive descent', async () => {
  const { createFluentBundle } = await import('../dist/bundle.js');
  const deepCall = 'a = { ' + 'IDENTITY('.repeat(65) + '"x"' + ')'.repeat(65) + ' }';
  const multiline = 'a = {\n' + 'IDENTITY(\n'.repeat(65) + '"x"' + ')'.repeat(65) + ' }';
  for (const source of [deepCall, multiline, 'a = ' + deepBraces]) {
    assert.throws(() => parseFtl(source, 'test'), /nested too deeply/);
    for (const disableCache of [true, false]) {
      assert.throws(() => createFluentBundle('en', source, { disableCache }), /nested too deeply/);
    }
  }
  const prose = '('.repeat(100) + '"'.repeat(100);
  const harmless = '# ' + '{'.repeat(100) + '\na = { $kind ->\n    [a] ' + prose +
    '\n   *[other] { "' + '{'.repeat(100) + '" }\n}\n';
  assert.equal(parseFtl(harmless, 'test').body.filter(e => e.type === 'Message').length, 1);
  assert.ok(createFluentBundle('en', harmless).hasMessage('a'));
});

test('FTL resource envelope is bounded before runtime or tooling parsing', async () => {
  const { createFluentBundle } = await import('../dist/bundle.js');
  const { parseFtlSources } = await import('../dist/ftl-parse.js');
  const { warnAboutDroppedEntries } = await import('../dist/catalog-integrity.js');
  const over = '# ' + 'é'.repeat(2 * 1024 * 1024);
  const many = Array(513).fill('');
  for (const source of [over, many]) {
    for (const action of [
      () => createFluentBundle('en', source),
      () => createFluentBundle('en', source, { disableCache: true }),
      () => parseFtlSources(source, 'test'),
      () => warnAboutDroppedEntries('en', source),
    ]) assert.throws(action, /4194304-byte|512-resource/);
  }
});

test('runtime rejects invalid argument lists instead of silently overwriting named values', async () => {
  const { createFluentBundle } = await import('../dist/bundle.js');
  for (const source of [
    'a = { NUMBER(1, minimumFractionDigits: 1, minimumFractionDigits: 2) }',
    'a = { NUMBER(minimumFractionDigits: 1, 2) }',
    'a = { CALL(' + Array(65).fill('1').join(', ') + ') }',
  ]) assert.throws(() => createFluentBundle('en', source), /Duplicate FTL|Positional FTL|64-argument/);
  assert.ok(createFluentBundle('en', 'a = { NUMBER(1, minimumFractionDigits: 2) }').hasMessage('a'));
});

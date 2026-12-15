import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createFormatter, clearFormatterCache } from '../dist/formatter.js';
import { createDefaultFunctions, unwrapFluentValue } from '../dist/functions.js';
import { jsonToFluent, toFluentSource } from '../dist/catalog.js';

const cli = fileURLToPath(new URL('../bin/next-fluent.mjs', import.meta.url));

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v61-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'messages'));
  fs.writeFileSync(path.join(root, 'messages/en.ftl'), 'hello = Hello\n');
  fs.writeFileSync(path.join(root, 'messages/ru.ftl'), 'hello = Privet\n');
  return {
    root,
    run: (...args) => spawnSync(process.execPath, [cli, ...args], {
      cwd: root,
      encoding: 'utf8',
      timeout: 10000,
    }),
  };
}

test('CLI rejects options belonging to a different command before writing or scanning', (t) => {
  const { root, run } = fixture(t);
  for (const [command, flag, value] of [
    ['check', '--watch'],
    ['check', '--output', 'ignored.d.ts'],
    ['typegen', '--reference', 'ru'],
    ['typegen', '--json'],
    ['typegen', '--usage'],
    ['pseudo', '--watch'],
    ['pseudo', '--reference', 'ru'],
    ['pseudo', '--json'],
    ['pseudo', '--usage'],
  ]) {
    const result = run(command, '--input', 'messages', flag, ...(value === undefined ? [] : [value]));
    assert.equal(result.status, 1, result.stderr || result.stdout);
    assert.ok(result.stderr.includes(flag), result.stderr);
    assert.match(result.stderr, /cannot be used with/);
  }
  assert.equal(fs.existsSync(path.join(root, 'next-fluent.d.ts')), false);
  assert.equal(fs.existsSync(path.join(root, 'ignored.d.ts')), false);
});

test('default usage roots count a physical source file only once', (t) => {
  const { root, run } = fixture(t);
  const app = path.join(root, 'app');
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, 'page.ts'), 'const t = useTranslations();\nt(key);\nt("hello");\n');
  fs.symlinkSync(app, path.join(root, 'src'), process.platform === 'win32' ? 'junction' : 'dir');
  const result = run('check', '--usage', '--json');
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout).usage;
  assert.equal(report.dynamicSites, 1);
  assert.equal(report.issues.filter((issue) => issue.kind === 'dynamic').length, 1);
  assert.deepEqual(report.usedKeys, ['hello']);
});

test('directory-mode pseudo rejects an uppercase FTL output file path before creating it', (t) => {
  const { root, run } = fixture(t);
  const result = run('pseudo', '--input', 'messages', '--output', 'generated.FTL');
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, /--output must be a directory/);
  assert.equal(fs.existsSync(path.join(root, 'generated.FTL')), false);
});

test('formatter bypasses cache-key reflection failures without losing valid Intl options', () => {
  clearFormatterCache();
  const options = new Proxy({ minimumFractionDigits: 2 }, {
    ownKeys() { throw new Error('reflection unavailable'); },
  });
  const formatter = createFormatter('en');
  assert.equal(formatter.number(5, options), new Intl.NumberFormat('en', { minimumFractionDigits: 2 }).format(5));
  assert.equal(formatter.number(5), new Intl.NumberFormat('en').format(5));
});

test('formatter has deterministic fallbacks when Intl refuses values after construction', () => {
  clearFormatterCache();
  const formatter = createFormatter({ locale: 'en', timeZone: 'UTC' });
  class NonCoercibleDate extends Date {
    valueOf() { throw new Error('cannot coerce date'); }
  }
  const instant = new NonCoercibleDate('2026-01-02T03:04:05.000Z');
  // Snapshot the Date's internal instant without calling a hostile valueOf.
  assert.equal(formatter.dateTime(instant), new Intl.DateTimeFormat('en', { timeZone: 'UTC' }).format(new Date('2026-01-02T03:04:05.000Z')));
  assert.equal(formatter.number(Symbol('number')), 'Symbol(number)');
  assert.equal(formatter.relativeTime(2, 'invalid-unit'), '2 invalid-unit');
});

test('Fluent helpers reject invalid operands without coercing hostile valueOf objects', () => {
  const hostile = Object.defineProperty({}, 'valueOf', {
    get() { throw new Error('valueOf getter'); },
  });
  assert.equal(unwrapFluentValue(hostile), hostile);
  const { CURRENCY, PERCENT } = createDefaultFunctions('en');
  assert.throws(() => CURRENCY([Symbol('amount')], {}), TypeError);
  assert.throws(() => PERCENT([Symbol('ratio')], {}), TypeError);
  const invalidDate = { valueOf: () => new Date(NaN) };
  assert.throws(() => PERCENT([invalidDate], {}), TypeError);
  assert.throws(() => PERCENT([hostile], {}), TypeError);
});

test('catalog conversion rejects unsupported nested and top-level input without silently dropping entries', () => {
  assert.throws(() => jsonToFluent({ message: new Date(0) }), /unsupported type/);
  assert.throws(() => jsonToFluent({ message: () => 'text' }), /unsupported type/);
  assert.throws(() => toFluentSource(42), /Catalogs must be FTL text/);
});

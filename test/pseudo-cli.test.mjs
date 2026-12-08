import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const cli = fileURLToPath(new URL('../bin/next-fluent.mjs', import.meta.url));

function runPseudo(input, output, cwd) {
  return spawnSync(process.execPath, [cli, 'pseudo', '--input', input, '--output', output], {
    cwd,
    encoding: 'utf8',
  });
}

test('pseudo refuses JSON and FTL catalogs that map to the same output file', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-pseudo-collision-'));
  try {
    const input = path.join(root, 'messages');
    const output = path.join(root, 'out');
    mkdirSync(input);
    writeFileSync(path.join(input, 'en.json'), JSON.stringify({ hello: 'Hello' }));
    writeFileSync(path.join(input, 'en.ftl'), 'hello = Hello\n');

    const result = runPseudo(input, output, root);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /same pseudo output/);
    assert.equal(existsSync(output), false, 'validation must happen before writing any output');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('pseudo refuses output directories nested inside the input catalog tree', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-pseudo-nested-'));
  try {
    const input = path.join(root, 'messages');
    const output = path.join(input, 'generated');
    mkdirSync(input);
    writeFileSync(path.join(input, 'en.json'), JSON.stringify({ hello: 'Hello' }));

    const result = runPseudo(input, output, root);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /outside the input directory/);
    assert.equal(existsSync(output), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('pseudo still generates catalogs into a separate output directory', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-pseudo-ok-'));
  try {
    const input = path.join(root, 'messages');
    const output = path.join(root, 'pseudo');
    mkdirSync(input);
    writeFileSync(path.join(input, 'en.json'), JSON.stringify({ hello: 'Hello' }));

    const result = runPseudo(input, output, root);
    assert.equal(result.status, 0, result.stderr);
    const generated = path.join(output, 'en.ftl');
    assert.equal(existsSync(generated), true);
    assert.match(readFileSync(generated, 'utf8'), /^hello = /m);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('pseudo refuses an output hard-linked to any input before writing', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-pseudo-hardlink-'));
  try {
    const input = path.join(root, 'messages');
    const output = path.join(root, 'out');
    mkdirSync(input);
    mkdirSync(output);
    const source = path.join(input, 'en.ftl');
    const original = 'hello = Hello\n';
    writeFileSync(source, original);
    writeFileSync(path.join(input, 'ru.ftl'), 'hello = Hi\n');
    // The destination aliases a different source, not its own.
    linkSync(source, path.join(output, 'ru.ftl'));
    const result = runPseudo(input, output, root);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /overwrite an input catalog/);
    assert.equal(readFileSync(source, 'utf8'), original);
    assert.equal(existsSync(path.join(output, 'en.ftl')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('pseudo refuses a nonexistent output beneath an alias of the input directory', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-pseudo-alias-'));
  try {
    const input = path.join(root, 'messages');
    const alias = path.join(root, 'alias');
    mkdirSync(input);
    writeFileSync(path.join(input, 'en.ftl'), 'hello = Hello\n');
    symlinkSync(input, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const result = runPseudo(input, path.join(alias, 'generated'), root);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /outside the input directory/);
    assert.equal(existsSync(path.join(input, 'generated')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('pseudo rejects destinations that are hard links to the same output file', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-pseudo-output-alias-'));
  try {
    const input = path.join(root, 'messages');
    const output = path.join(root, 'out');
    mkdirSync(input);
    mkdirSync(output);
    writeFileSync(path.join(input, 'en.ftl'), 'hello = Hello\n');
    writeFileSync(path.join(input, 'ru.ftl'), 'hello = Hi\n');
    const dest = path.join(output, 'en.ftl');
    writeFileSync(dest, 'unchanged');
    linkSync(dest, path.join(output, 'ru.ftl'));
    const result = runPseudo(input, output, root);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /same pseudo output/);
    assert.equal(readFileSync(dest, 'utf8'), 'unchanged');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('typegen refuses catalog output paths and aliases of input files', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-typegen-output-'));
  try {
    const source = path.join(root, 'en.ftl');
    const alias = path.join(root, 'messages.d.ts');
    const original = 'hello = Hello\n';
    writeFileSync(source, original);
    linkSync(source, alias);
    for (const output of [source, alias]) {
      const result = spawnSync(process.execPath, [cli, 'typegen', '--input', source, '--output', output], {
        cwd: root, encoding: 'utf8',
      });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /must not be a catalog|overwrite an input catalog/);
      assert.equal(readFileSync(source, 'utf8'), original);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI rejects empty equals values and usage-only options without usage analysis', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-cli-options-'));
  try {
    for (const [args, diagnostic] of [
      [['typegen', '--input='], /requires a value/],
      [['typegen', '-o='], /requires a value/],
      [['check', '--strict-usage'], /require "check --usage"/],
      [['check', '--ignore-unused='], /requires a value/],
    ]) {
      const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, diagnostic);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('pseudo requires an .ftl output for a single catalog file', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-pseudo-extension-'));
  try {
    const input = path.join(root, 'en.json');
    const invalidOutput = path.join(root, 'generated.json');
    const validOutput = path.join(root, 'generated.ftl');
    writeFileSync(input, JSON.stringify({ hello: 'Hello' }));

    const invalid = runPseudo(input, invalidOutput, root);
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /must be an \.ftl file when --input is a single catalog file/);
    assert.equal(existsSync(invalidOutput), false, 'invalid extension must be rejected before writing');

    const valid = runPseudo(input, validOutput, root);
    assert.equal(valid.status, 0, valid.stderr);
    assert.match(readFileSync(validOutput, 'utf8'), /^hello = /m);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

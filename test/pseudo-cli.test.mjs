import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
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

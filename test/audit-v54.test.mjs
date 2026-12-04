import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const cli = fileURLToPath(new URL('../bin/next-fluent.mjs', import.meta.url));

test('pseudo rolls back earlier catalog replacements when a later commit fails', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v54-'));
  try {
    const input = path.join(root, 'messages');
    const output = path.join(root, 'pseudo');
    const firstSource = path.join(input, 'a.ftl');
    const secondSource = path.join(input, 'z.ftl');
    const firstOutput = path.join(output, 'a.ftl');
    const secondOutput = path.join(output, 'z.ftl');
    const marker = path.join(root, 'commit-failed');
    const preload = path.join(root, 'inject-commit-failure.mjs');
    const firstOriginal = 'hello = Hello\n';
    const secondOriginal = 'hello = Привет\n';
    const previousOutput = 'previous generated output\n';

    mkdirSync(input);
    mkdirSync(output);
    writeFileSync(firstSource, firstOriginal);
    writeFileSync(secondSource, secondOriginal);
    writeFileSync(secondOutput, previousOutput);
    writeFileSync(preload, `import fs from 'node:fs';
import path from 'node:path';
const target = ${JSON.stringify(secondOutput)};
const marker = ${JSON.stringify(marker)};
const originalRename = fs.renameSync;
let injected = false;
fs.renameSync = (from, to) => {
  if (!injected && to === target && path.basename(from) === 'catalog.tmp') {
    injected = true;
    fs.writeFileSync(marker, 'injected');
    const error = new Error('injected commit failure');
    error.code = 'EIO';
    throw error;
  }
  return originalRename(from, to);
};
`);

    const result = spawnSync(
      process.execPath,
      ['--import', preload, cli, 'pseudo', '--input', input, '--output', output],
      { cwd: root, encoding: 'utf8' }
    );

    assert.notEqual(result.status, 0, 'the injected commit failure must fail the CLI');
    assert.equal(existsSync(marker), true, 'the second output commit must be interrupted');
    assert.equal(existsSync(firstOutput), false, 'the newly created first output must be removed');
    assert.equal(
      readFileSync(secondOutput, 'utf8'),
      previousOutput,
      'the pre-existing second output must be restored'
    );
    assert.equal(readFileSync(firstSource, 'utf8'), firstOriginal);
    assert.equal(readFileSync(secondSource, 'utf8'), secondOriginal);
    assert.deepEqual(
      readdirSync(output).filter((name) => name.startsWith('.next-fluent-pseudo-')),
      [],
      'successful rollback must remove its staging and backup directories'
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

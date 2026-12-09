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
import { fileURLToPath, pathToFileURL } from 'node:url';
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
  // The two output basenames are unique (a.ftl and z.ftl); compare the
  // destination name rather than Windows' short/long temporary-directory paths.
  if (!injected && path.basename(to) === path.basename(target) && path.basename(from) === 'catalog.tmp') {
    injected = true;
    originalRename(from, to);
    fs.writeFileSync(marker, 'injected');
    const error = new Error('injected commit failure after replacement');
    error.code = 'EIO';
    throw error;
  }
  return originalRename(from, to);
};
`);

    const result = spawnSync(
      process.execPath,
      ['--import', pathToFileURL(preload).href, cli, 'pseudo', '--input', input, '--output', output],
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


test('pseudo preserves recovery backups when rollback itself fails', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v54-recovery-'));
  try {
    const input = path.join(root, 'messages');
    const output = path.join(root, 'pseudo');
    const firstSource = path.join(input, 'a.ftl');
    const secondSource = path.join(input, 'z.ftl');
    const firstOutput = path.join(output, 'a.ftl');
    const secondOutput = path.join(output, 'z.ftl');
    const commitMarker = path.join(root, 'commit-failed');
    const rollbackMarker = path.join(root, 'rollback-failed');
    const preload = path.join(root, 'inject-rollback-failure.mjs');
    const firstOriginal = 'hello = Hello\\n';
    const secondOriginal = 'hello = Привет\\n';
    const previousOutput = 'previous generated output\\n';

    mkdirSync(input);
    mkdirSync(output);
    writeFileSync(firstSource, firstOriginal);
    writeFileSync(secondSource, secondOriginal);
    writeFileSync(secondOutput, previousOutput);
    writeFileSync(preload, `import fs from 'node:fs';
import path from 'node:path';
const target = ${JSON.stringify(secondOutput)};
const commitMarker = ${JSON.stringify(commitMarker)};
const rollbackMarker = ${JSON.stringify(rollbackMarker)};
const originalRename = fs.renameSync;
let commitInjected = false;
let rollbackInjected = false;
fs.renameSync = (from, to) => {
  if (!commitInjected && path.basename(to) === path.basename(target) && path.basename(from) === 'catalog.tmp') {
    commitInjected = true;
    originalRename(from, to);
    fs.writeFileSync(commitMarker, 'injected');
    const error = new Error('injected commit failure after replacement');
    error.code = 'EIO';
    throw error;
  }
  if (!rollbackInjected && path.basename(to) === path.basename(target) && path.basename(from) === 'catalog.backup') {
    rollbackInjected = true;
    fs.writeFileSync(rollbackMarker, 'injected');
    const error = new Error('injected rollback failure');
    error.code = 'EIO';
    throw error;
  }
  return originalRename(from, to);
};
`);

    const result = spawnSync(
      process.execPath,
      ['--import', pathToFileURL(preload).href, cli, 'pseudo', '--input', input, '--output', output],
      { cwd: root, encoding: 'utf8' }
    );

    assert.notEqual(result.status, 0);
    assert.equal(existsSync(commitMarker), true);
    assert.equal(existsSync(rollbackMarker), true);
    assert.match(result.stderr, /Rollback was incomplete/);
    assert.equal(existsSync(firstOutput), false);
    // Failed backup rename must leave the installed output in place, not a hole.
    assert.equal(existsSync(secondOutput), true);
    assert.notEqual(readFileSync(secondOutput, 'utf8'), previousOutput);

    const recoveryDirectories = readdirSync(output).filter((name) =>
      name.startsWith('.next-fluent-pseudo-')
    );
    assert.ok(recoveryDirectories.length > 0, 'failed rollback must retain recovery directories');
    const backupFiles = recoveryDirectories
      .map((directory) => path.join(output, directory, 'catalog.backup'))
      .filter(existsSync);
    assert.equal(backupFiles.length, 1, 'the previous output must remain recoverable');
    assert.equal(readFileSync(backupFiles[0], 'utf8'), previousOutput);
    assert.equal(readFileSync(firstSource, 'utf8'), firstOriginal);
    assert.equal(readFileSync(secondSource, 'utf8'), secondOriginal);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

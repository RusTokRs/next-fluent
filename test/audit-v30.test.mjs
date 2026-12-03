import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { watchCatalogs, writeTypeDeclarations } from '../dist/catalog-io.js';

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function waitFor(predicate, timeout = 1500) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(10);
  }
  assert.ok(predicate(), 'timed out waiting for catalog type generation');
}

test('V30-01 a watcher started before its catalog directory exists recovers automatically', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v30-missing-dir-'));
  const input = path.join(root, 'messages');
  const output = path.join(root, 'messages.d.ts');
  fs.writeFileSync(output, 'previous declarations\n');
  const errors = [];
  const updates = [];
  const stop = watchCatalogs(input, output, {
    unref: true,
    intervalMs: 10,
    onError: (error) => errors.push(error.message),
    onUpdate: (result) => updates.push(result),
  });

  try {
    assert.equal(errors.length, 1);
    assert.match(errors[0], /directory is missing or unreadable/);
    fs.mkdirSync(input);
    fs.writeFileSync(path.join(input, 'en.ftl'), 'hello = Restored\n');

    await waitFor(() => fs.readFileSync(output, 'utf8').includes('hello'));
    assert.equal(errors.length, 1, 'recovery should not report the same unavailable state again');
    assert.equal(updates.length, 1);
    assert.match(fs.readFileSync(output, 'utf8'), /hello/);
  } finally {
    stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('V30-02 a watcher accepts and tracks a single FTL catalog file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v30-file-'));
  const input = path.join(root, 'en.ftl');
  const output = path.join(root, 'messages.d.ts');
  fs.writeFileSync(input, 'hello = Before\n');
  writeTypeDeclarations(input, output);
  const updates = [];
  const stop = watchCatalogs(input, output, {
    unref: true,
    intervalMs: 10,
    onUpdate: (result) => updates.push(result),
  });

  try {
    fs.writeFileSync(input, 'hello = After\nworld = Added\n');
    await waitFor(() => fs.readFileSync(output, 'utf8').includes('world'));
    assert.equal(updates.length, 1);
    assert.match(fs.readFileSync(output, 'utf8'), /world/);
  } finally {
    stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('V30-03 a missing single-file catalog is watched until it is created', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v30-missing-file-'));
  const input = path.join(root, 'en.ftl');
  const output = path.join(root, 'messages.d.ts');
  const errors = [];
  const stop = watchCatalogs(input, output, {
    unref: true,
    intervalMs: 10,
    onError: (error) => errors.push(error.message),
  });

  try {
    assert.equal(errors.length, 1);
    fs.writeFileSync(input, 'welcome = Created later\n');
    await waitFor(() => fs.existsSync(output) && fs.readFileSync(output, 'utf8').includes('welcome'));
    assert.equal(errors.length, 1);
  } finally {
    stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('V30-04 the Next plugin starts its watcher even when initial type generation fails', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v30-plugin-'));
  const pluginUrl = new URL('../dist/plugin.js', import.meta.url).href;
  const script = [
    "import fs from 'node:fs';",
    'import { createNextFluentPlugin } from ' + JSON.stringify(pluginUrl) + ';',
    "process.env.NODE_ENV = 'development';",
    "createNextFluentPlugin('./src/i18n/request.ts', { typegen: { input: 'messages', output: 'messages.d.ts' } })({});",
    "setTimeout(() => { fs.mkdirSync('messages', { recursive: true }); fs.writeFileSync('messages/en.ftl', 'hello = Created after startup'); }, 25);",
    "setTimeout(() => { const generated = fs.existsSync('messages.d.ts') && fs.readFileSync('messages.d.ts', 'utf8').includes('hello'); process.exit(generated ? 0 : 1); }, 900);",
  ].join('\n');
  try {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: root,
      encoding: 'utf8',
      timeout: 4000,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

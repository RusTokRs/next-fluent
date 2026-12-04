import test from 'node:test';
import assert from 'node:assert/strict';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { watchCatalogs, writeTypeDeclarations } from '../dist/catalog-io.js';
import { createNextFluentPlugin } from '../dist/plugin.js';

function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v45-'));
  const input = path.join(root, 'messages');
  const source = path.join(input, 'en.ftl');
  mkdirSync(input);
  writeFileSync(source, 'hello = Hello\\n');
  return { root, input, source };
}

async function waitFor(predicate, timeout = 2000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(predicate(), 'timed out waiting for the watcher error');
}

test('writeTypeDeclarations refuses catalog extensions before writing', () => {
  const { root, input, source } = fixture();
  const original = readFileSync(source, 'utf8');
  try {
    for (const extension of ['.ftl', '.json']) {
      const output = path.join(root, 'generated' + extension);
      assert.throws(
        () => writeTypeDeclarations(input, output),
        /must not be a catalog/
      );
    }
    assert.equal(readFileSync(source, 'utf8'), original);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('writeTypeDeclarations refuses a hard link to any input catalog', () => {
  const { root, input, source } = fixture();
  const output = path.join(root, 'generated.d.ts');
  const original = readFileSync(source, 'utf8');
  try {
    linkSync(source, output);
    assert.throws(
      () => writeTypeDeclarations(input, output),
      /would overwrite an input catalog/
    );
    assert.equal(readFileSync(source, 'utf8'), original);
    assert.equal(readFileSync(output, 'utf8'), original);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('writeTypeDeclarations refuses a symlink to an input catalog', (t) => {
  const { root, input, source } = fixture();
  const output = path.join(root, 'generated.d.ts');
  const original = readFileSync(source, 'utf8');
  try {
    try {
      symlinkSync(source, output, 'file');
    } catch {
      t.skip('this platform does not permit creating file symlinks');
      return;
    }
    assert.throws(
      () => writeTypeDeclarations(input, output),
      /would overwrite an input catalog/
    );
    assert.equal(readFileSync(source, 'utf8'), original);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('watcher revalidates the output identity before every regeneration', async () => {
  const { root, input, source } = fixture();
  const output = path.join(root, 'generated.d.ts');
  const changed = 'hello = Changed\\nworld = Added\\n';
  const errors = [];
  try {
    linkSync(source, output);
    const stop = watchCatalogs(input, output, {
      unref: true,
      intervalMs: 10,
      onError: (error) => errors.push(error),
    });
    try {
      writeFileSync(source, changed);
      await waitFor(() => errors.length > 0);
      assert.match(errors[0].message, /would overwrite an input catalog/);
      // The hard-linked source and output must still contain the catalog, not
      // generated declarations.
      assert.equal(readFileSync(source, 'utf8'), changed);
      assert.equal(readFileSync(output, 'utf8'), changed);
      await new Promise((resolve) => setTimeout(resolve, 80));
      assert.equal(errors.length, 1, 'a stable rejected destination is not re-reported');
    } finally {
      stop();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Next plugin startup uses the same protected public writer', () => {
  const { root, input, source } = fixture();
  const output = path.join(root, 'generated.d.ts');
  const original = readFileSync(source, 'utf8');
  const errors = [];
  const previousEnv = process.env.NODE_ENV;
  const previousError = console.error;
  try {
    linkSync(source, output);
    process.env.NODE_ENV = 'development';
    console.error = (...args) => errors.push(args.map(String).join(' '));
    createNextFluentPlugin('./src/i18n/request.ts', {
      typegen: { input, output, watch: false },
    })({});
    assert.equal(readFileSync(source, 'utf8'), original);
  } finally {
    console.error = previousError;
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
    rmSync(root, { recursive: true, force: true });
  }
  assert.ok(errors.some((message) => /would overwrite an input catalog/.test(message)), errors.join('\\n'));
});

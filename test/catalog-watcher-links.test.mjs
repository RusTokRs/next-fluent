import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { watchCatalogs, writeTypeDeclarations } from '../dist/catalog-io.js';

test('directory watcher observes edits through a linked catalog outside the watched tree', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-fluent-watch-link-'));
  const directory = path.join(root, 'messages');
  const source = path.join(root, 'shared.ftl');
  const output = path.join(root, 'types.d.ts');
  fs.mkdirSync(directory);
  fs.writeFileSync(source, 'old = Old\n');
  let stop;
  try {
    try {
      fs.symlinkSync(source, path.join(directory, 'en.ftl'), 'file');
    } catch (error) {
      if (!['EPERM', 'EACCES', 'ENOTSUP', 'UNKNOWN'].includes(error?.code)) throw error;
      // Hard links exercise the same missing native notification on platforms
      // where creating symlinks is restricted.
      fs.linkSync(source, path.join(directory, 'en.ftl'));
    }
    writeTypeDeclarations(directory, output);
    const errors = [];
    stop = watchCatalogs(directory, output, { intervalMs: 25, onError: error => errors.push(error) });
    fs.writeFileSync(source, 'new-message = New text\n');
    const deadline = Date.now() + 5000;
    while (!fs.readFileSync(output, 'utf8').includes("'new-message'") && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.match(fs.readFileSync(output, 'utf8'), /'new-message'/);
    assert.deepEqual(errors, []);
  } finally {
    stop?.();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

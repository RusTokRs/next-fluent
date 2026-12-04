import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { writeTypeDeclarations } from '../dist/catalog-io.js';

test('typegen atomically replaces a destination swapped to a catalog hard link', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v52-'));
  const input = path.join(root, 'messages');
  const catalog = path.join(input, 'en.ftl');
  const output = path.join(root, 'messages.d.ts');
  fs.mkdirSync(input);
  fs.writeFileSync(catalog, 'hello = Hello\n');
  const originalCatalog = fs.readFileSync(catalog, 'utf8');
  const originalRename = fs.renameSync;
  let injected = false;
  let catalogAfter = '';
  let outputAfter = '';
  const canonicalPath = (value) => {
    const absolute = path.resolve(value);
    return path.join(fs.realpathSync.native(path.dirname(absolute)), path.basename(absolute));
  };
  const samePath = (left, right) => {
    const a = canonicalPath(left);
    const b = canonicalPath(right);
    return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  };

  fs.renameSync = (from, to) => {
    if (samePath(to, output)) {
      fs.linkSync(catalog, output);
      injected = true;
    }
    return originalRename(from, to);
  };
  try {
    writeTypeDeclarations(input, output);
    catalogAfter = fs.readFileSync(catalog, 'utf8');
    outputAfter = fs.readFileSync(output, 'utf8');
  } finally {
    fs.renameSync = originalRename;
    fs.rmSync(root, { recursive: true, force: true });
  }

  assert.equal(injected, true, 'the race must occur immediately before replacement');
  assert.equal(catalogAfter, originalCatalog, 'the catalog inode must not be truncated');
  assert.match(outputAfter, /hello/);
});

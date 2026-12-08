import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { readCatalogFromRoot } from '../dist/catalog-reader.js';
import { readCatalogFromRoot as readCatalogFromIo } from '../dist/catalog-io.js';

function temporaryDirectory(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('readCatalogFromRoot reads FTL and JSON catalogs beneath the trusted root', (t) => {
  const root = temporaryDirectory('next-fluent-safe-catalog-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'en.ftl'), '\uFEFFhello = Hello\n');
  fs.writeFileSync(path.join(root, 'de.json'), JSON.stringify({ hello: 'Hallo' }));

  assert.equal(readCatalogFromRoot(root, 'en.ftl'), 'hello = Hello\n');
  assert.equal(readCatalogFromRoot(root, 'de.json'), 'hello = Hallo\n');
  assert.equal(readCatalogFromIo(root, 'en.ftl'), 'hello = Hello\n');
});

test('readCatalogFromRoot rejects traversal, absolute paths and non-catalog extensions', (t) => {
  const root = temporaryDirectory('next-fluent-safe-catalog-path-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'en.ftl'), 'hello = Hello\n');

  const invalidPaths = [
    ['..', 'outside.ftl'],
    ['.', 'en.ftl'],
    ['nested/..', 'outside.ftl'],
    ['nested\\..', 'outside.ftl'],
    ['/tmp/outside.ftl'],
    ['C:\\outside.ftl'],
    ['nested\\en.ftl'],
    ['locale:stream', 'en.ftl'],
    ['.. ', 'en.ftl'],
    ['con', 'en.ftl'],
    [''],
    ['bad\u0000name.ftl'],
    ['notes.md'],
  ];
  for (const segments of invalidPaths) {
    assert.throws(
      () => readCatalogFromRoot(root, ...segments),
      /path components|\.ftl or \.json/
    );
  }

  assert.throws(
    () => readCatalogFromRoot(path.join(root, 'missing'), 'en.ftl'),
    /Catalog root is missing/
  );
});

test('readCatalogFromRoot allows in-root symlinks and rejects external symlinks', (t) => {
  const root = temporaryDirectory('next-fluent-safe-catalog-links-');
  const outside = temporaryDirectory('next-fluent-safe-catalog-outside-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  const internal = path.join(root, 'internal.ftl');
  const external = path.join(outside, 'secret.ftl');
  fs.writeFileSync(internal, 'inside = Safe\n');
  fs.writeFileSync(external, 'secret = Not for this root\n');

  try {
    fs.symlinkSync(internal, path.join(root, 'internal-link.ftl'), 'file');
    fs.symlinkSync(external, path.join(root, 'external-link.ftl'), 'file');
    fs.symlinkSync(outside, path.join(root, 'external-directory'), 'dir');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP', 'UNKNOWN'].includes(error?.code)) {
      t.skip('this platform does not permit creating file symlinks');
      return;
    }
    throw error;
  }

  assert.equal(readCatalogFromRoot(root, 'internal-link.ftl'), 'inside = Safe\n');
  assert.throws(
    () => readCatalogFromRoot(root, 'external-link.ftl'),
    /outside the catalog root/
  );
  assert.throws(
    () => readCatalogFromRoot(root, 'external-directory', 'secret.ftl'),
    /outside the catalog root/
  );
});

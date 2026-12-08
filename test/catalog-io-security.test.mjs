import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { readCatalogFromRoot } from '../dist/catalog-reader.js';
import { readCatalogFromRoot as readCatalogFromIo } from '../dist/catalog-io.js';

function temporaryDirectory(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('readCatalogFromRoot asynchronously reads FTL and JSON catalogs beneath the trusted root', async (t) => {
  const root = temporaryDirectory('next-fluent-safe-catalog-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'en.ftl'), '\uFEFFhello = Hello\n');
  fs.writeFileSync(path.join(root, 'de.json'), JSON.stringify({ hello: 'Hallo' }));

  assert.equal(await readCatalogFromRoot(root, 'en.ftl'), 'hello = Hello\n');
  assert.equal(await readCatalogFromRoot(root, 'de.json'), 'hello = Hallo\n');
  assert.equal(await readCatalogFromIo(root, 'en.ftl'), 'hello = Hello\n');
});

test('readCatalogFromRoot rejects traversal, absolute paths and non-catalog extensions', async (t) => {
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
    await assert.rejects(
      () => readCatalogFromRoot(root, ...segments),
      /path components|\.ftl or \.json/
    );
  }

  await assert.rejects(
    () => readCatalogFromRoot(path.join(root, 'missing'), 'en.ftl'),
    /Catalog root is missing/
  );
});

test('readCatalogFromRoot allows in-root symlinks and rejects external symlinks', async (t) => {
  const root = temporaryDirectory('next-fluent-safe-catalog-links-');
  const outside = temporaryDirectory('next-fluent-safe-catalog-outside-');
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  const internal = path.join(root, 'internal.ftl');
  const external = path.join(outside, 'secret.ftl');
  const ftlAliasSource = path.join(root, 'source.json');
  fs.writeFileSync(internal, 'inside = Safe\n');
  fs.writeFileSync(external, 'secret = Not for this root\n');
  fs.writeFileSync(ftlAliasSource, 'alias = Parsed from requested FTL extension\n');

  try {
    fs.symlinkSync(internal, path.join(root, 'internal-link.ftl'), 'file');
    fs.symlinkSync(external, path.join(root, 'external-link.ftl'), 'file');
    fs.symlinkSync(outside, path.join(root, 'external-directory'), 'dir');
    fs.symlinkSync(ftlAliasSource, path.join(root, 'ftl-alias.ftl'), 'file');
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP', 'UNKNOWN'].includes(error?.code)) {
      t.skip('this platform does not permit creating file symlinks');
      return;
    }
    throw error;
  }

  assert.equal(await readCatalogFromRoot(root, 'internal-link.ftl'), 'inside = Safe\n');
  assert.equal(
    await readCatalogFromRoot(root, 'ftl-alias.ftl'),
    'alias = Parsed from requested FTL extension\n'
  );
  await assert.rejects(
    () => readCatalogFromRoot(root, 'external-link.ftl'),
    /outside the catalog root/
  );
  await assert.rejects(
    () => readCatalogFromRoot(root, 'external-directory', 'secret.ftl'),
    /outside the catalog root/
  );
});

test('readCatalogFromRoot rejects a named pipe without waiting for a writer', (t) => {
  if (process.platform === 'win32') {
    t.skip('POSIX named pipes are not available on Windows');
    return;
  }
  const root = temporaryDirectory('next-fluent-safe-catalog-fifo-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const fifo = spawnSync('mkfifo', [path.join(root, 'pipe.ftl')], { encoding: 'utf8' });
  if (fifo.error?.code === 'ENOENT') {
    t.skip('mkfifo is not installed');
    return;
  }
  assert.ifError(fifo.error);
  assert.equal(fifo.status, 0, fifo.stderr);

  // Isolate the call so a regression cannot hang the main test runner.
  const readerUrl = new URL('../dist/catalog-reader.js', import.meta.url).href;
  const program = `
    import assert from 'node:assert/strict';
    import { readCatalogFromRoot } from ${JSON.stringify(readerUrl)};
    await assert.rejects(
      readCatalogFromRoot(process.argv[1], 'pipe.ftl'),
      /Cannot read catalog file/
    );
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', program, root], {
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

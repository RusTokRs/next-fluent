import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { writeTypeDeclarations } from '../dist/catalog-io.js';
import { createNextFluentPlugin } from '../dist/plugin.js';

test('V28-01 typegen rejects missing and unsupported inputs without overwriting declarations', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v28-typegen-'));
  const output = path.join(root, 'next-fluent.d.ts');
  const missing = path.join(root, 'missing-messages');
  const unsupported = path.join(root, 'messages.txt');
  fs.writeFileSync(output, 'previous declarations\n');
  fs.writeFileSync(unsupported, 'not a catalog');

  try {
    assert.throws(
      () => writeTypeDeclarations(missing, output),
      /Catalog input is missing or unreadable/
    );
    assert.equal(fs.readFileSync(output, 'utf8'), 'previous declarations\n');

    assert.throws(
      () => writeTypeDeclarations(unsupported, output),
      /Catalog input must be a directory or a \.ftl\/\.json file/
    );
    assert.equal(fs.readFileSync(output, 'utf8'), 'previous declarations\n');

    const empty = path.join(root, 'empty');
    fs.mkdirSync(empty);
    const result = writeTypeDeclarations(empty, output);
    assert.equal(result.files.length, 0);
    assert.equal(result.changed, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('V28-02 production plugin fails the build when type generation fails', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v28-plugin-'));
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.throws(
      () => createNextFluentPlugin('./src/i18n/request.ts', {
        typegen: { input: path.join(root, 'missing-messages') },
      })({}),
      /Type generation failed:.*Catalog input is missing or unreadable/
    );
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

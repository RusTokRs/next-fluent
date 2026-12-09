import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  validateCatalogOutputs,
  validateTypegenCatalogOutput,
  writePseudoOutputsTransactionally,
  writeTypegenCatalogOutput,
} from '../dist/catalog-output.js';

function temporaryDirectory(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('catalog output validation rejects directories and hard-linked input aliases', (t) => {
  const root = temporaryDirectory('next-fluent-output-validation-');
  try {
    const input = path.join(root, 'messages.ftl');
    const inputDirectory = path.join(root, 'messages');
    const alias = path.join(root, 'messages-alias.ftl');
    const outputDirectory = path.join(root, 'generated');
    fs.writeFileSync(input, 'hello = Hello\n');
    fs.mkdirSync(inputDirectory);
    fs.mkdirSync(outputDirectory);
    fs.linkSync(input, alias);

    assert.throws(
      () => validateTypegenCatalogOutput([inputDirectory], path.join(root, 'types.d.ts')),
      /Catalog input must be a regular file/
    );
    assert.throws(
      () => validateTypegenCatalogOutput([], outputDirectory),
      /Type generation output must be a regular file/
    );
    assert.throws(
      () => validateCatalogOutputs([input], [input], null, 'pseudo'),
      /would overwrite an input catalog/
    );
    if (fs.statSync(input, { bigint: true }).ino === 0n) {
      t.skip('this filesystem does not expose stable file identities');
      return;
    }
    assert.throws(
      () => validateCatalogOutputs([input], [alias], null, 'pseudo'),
      /would overwrite an input catalog/
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('catalog output validation rejects duplicate destinations by inode identity', (t) => {
  const root = temporaryDirectory('next-fluent-output-duplicates-');
  try {
    const first = path.join(root, 'first.ftl');
    const second = path.join(root, 'second.ftl');
    fs.writeFileSync(first, 'previous output\n');
    if (fs.statSync(first, { bigint: true }).ino === 0n) {
      t.skip('this filesystem does not expose stable file identities');
      return;
    }
    fs.linkSync(first, second);

    assert.throws(
      () => validateCatalogOutputs([], [first, second], null, 'pseudo'),
      /Multiple catalogs map to the same pseudo output/
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('pseudo replacement falls back to a copied backup when hard links are unavailable', () => {
  const root = temporaryDirectory('next-fluent-output-copy-backup-');
  const destination = path.join(root, 'messages.ftl');
  const originalLink = fs.linkSync;
  try {
    fs.writeFileSync(destination, 'previous output\n', { mode: 0o640 });
    fs.linkSync = () => {
      const error = new Error('hard links are not supported');
      error.code = 'EPERM';
      throw error;
    };

    writePseudoOutputsTransactionally([], null, [
      { dest: destination, content: 'new output\n' },
    ]);

    assert.equal(fs.readFileSync(destination, 'utf8'), 'new output\n');
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(destination).mode & 0o777, 0o640);
    }
    assert.deepEqual(
      fs.readdirSync(root).filter((name) => name.startsWith('.next-fluent-pseudo-')),
      []
    );
  } finally {
    fs.linkSync = originalLink;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('pseudo commit refuses to overwrite an output removed after staging', () => {
  const root = temporaryDirectory('next-fluent-output-disappeared-');
  const destination = path.join(root, 'messages.ftl');
  const originalWrite = fs.writeFileSync;
  let removed = false;
  try {
    fs.writeFileSync(destination, 'previous output\n');
    fs.writeFileSync = (target, ...args) => {
      originalWrite(target, ...args);
      if (!removed && path.basename(String(target)) === 'catalog.tmp') {
        removed = true;
        fs.unlinkSync(destination);
      }
    };

    assert.throws(
      () => writePseudoOutputsTransactionally([], null, [
        { dest: destination, content: 'new output\n' },
      ]),
      /Pseudo output changed before commit/
    );
    assert.equal(removed, true);
    assert.equal(fs.existsSync(destination), false);
    assert.deepEqual(
      fs.readdirSync(root).filter((name) => name.startsWith('.next-fluent-pseudo-')),
      []
    );
  } finally {
    fs.writeFileSync = originalWrite;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('pseudo commit refuses to replace an output whose inode changed after staging', (t) => {
  const root = temporaryDirectory('next-fluent-output-replaced-');
  const destination = path.join(root, 'messages.ftl');
  const originalStat = fs.statSync;
  let destinationStats = 0;
  let replaced = false;
  try {
    fs.writeFileSync(destination, 'previous output\n');
    const physicalDestination = path.resolve(fs.realpathSync.native(destination));
    const destinationKey = process.platform === 'win32'
      ? physicalDestination.toLowerCase()
      : physicalDestination;
    if (fs.statSync(destination, { bigint: true }).ino === 0n) {
      t.skip('this filesystem does not expose stable file identities');
      return;
    }
    const replacement = path.join(root, 'external-replacement.tmp');
    fs.writeFileSync(replacement, 'external replacement\n');
    fs.statSync = (target, ...args) => {
      const targetPath = path.resolve(String(target));
      const targetKey = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;
      if (targetKey === destinationKey) {
        destinationStats += 1;
        // The first two identity reads validate destinations; the third captures
        // the staged output's baseline. Replace it during the post-staging validation.
        if (destinationStats === 4) {
          replaced = true;
          fs.unlinkSync(destination);
          fs.renameSync(replacement, destination);
        }
      }
      return originalStat(target, ...args);
    };

    assert.throws(
      () => writePseudoOutputsTransactionally([], null, [
        { dest: destination, content: 'new output\n' },
      ]),
      /Pseudo output was replaced before commit/
    );
    assert.equal(replaced, true);
    assert.equal(fs.readFileSync(destination, 'utf8'), 'external replacement\n');
  } finally {
    fs.statSync = originalStat;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('pseudo cleanup failures warn without hiding a successful replacement', () => {
  const root = temporaryDirectory('next-fluent-output-cleanup-');
  const destination = path.join(root, 'messages.ftl');
  const originalRemove = fs.rmSync;
  const originalWarn = console.warn;
  const warnings = [];
  let cleanupFailed = false;
  try {
    fs.rmSync = (target, ...args) => {
      if (!cleanupFailed && path.basename(String(target)).startsWith('.next-fluent-pseudo-')) {
        cleanupFailed = true;
        throw new Error('injected cleanup failure');
      }
      return originalRemove(target, ...args);
    };
    console.warn = (...args) => warnings.push(args.join(' '));

    writePseudoOutputsTransactionally([], null, [
      { dest: destination, content: 'generated output\n' },
    ]);

    assert.equal(fs.readFileSync(destination, 'utf8'), 'generated output\n');
    assert.equal(cleanupFailed, true);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Could not clean up pseudo transaction files/);
  } finally {
    fs.rmSync = originalRemove;
    console.warn = originalWarn;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('failed typegen staging reports cleanup failure but preserves the original write error', () => {
  const root = temporaryDirectory('next-fluent-typegen-stage-');
  const destination = path.join(root, 'types.d.ts');
  const originalWrite = fs.writeFileSync;
  const originalRemove = fs.rmSync;
  const originalWarn = console.warn;
  const warnings = [];
  let stageWriteFailed = false;
  let cleanupFailed = false;
  try {
    fs.writeFileSync = (target, ...args) => {
      if (!stageWriteFailed && path.basename(String(target)) === 'declarations.tmp') {
        stageWriteFailed = true;
        throw new Error('injected stage write failure');
      }
      return originalWrite(target, ...args);
    };
    fs.rmSync = (target, ...args) => {
      if (!cleanupFailed && path.basename(String(target)).startsWith('.next-fluent-typegen-')) {
        cleanupFailed = true;
        throw new Error('injected staging cleanup failure');
      }
      return originalRemove(target, ...args);
    };
    console.warn = (...args) => warnings.push(args.join(' '));

    assert.throws(
      () => writeTypegenCatalogOutput([], destination, 'export {};\n'),
      /injected stage write failure/
    );
    assert.equal(stageWriteFailed, true);
    assert.equal(cleanupFailed, true);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Could not clean up failed catalog staging directory/);
    assert.equal(fs.existsSync(destination), false);
  } finally {
    fs.writeFileSync = originalWrite;
    fs.rmSync = originalRemove;
    console.warn = originalWarn;
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('pseudo rollback preserves an output replaced by another writer and retains its backup', () => {
  const root = temporaryDirectory('next-fluent-pseudo-concurrent-');
  const first = path.join(root, 'first.ftl');
  const second = path.join(root, 'second.ftl');
  const originalRename = fs.renameSync;
  try {
    fs.writeFileSync(first, 'first original\n');
    fs.writeFileSync(second, 'second original\n');
    fs.renameSync = (source, destination) => {
      if (path.basename(String(source)) === 'catalog.tmp' && path.basename(String(destination)) === 'second.ftl') {
        // Modify the already-installed first file in place, keeping its inode.
        fs.writeFileSync(first, 'external edit\n');
        throw new Error('injected second rename failure');
      }
      return originalRename(source, destination);
    };
    assert.throws(() => writePseudoOutputsTransactionally([], null, [
      { dest: first, content: 'first generated\n' },
      { dest: second, content: 'second generated\n' },
    ]), /Rollback was incomplete:.*changed during rollback.*Recovery data was retained/);
    assert.equal(fs.readFileSync(first, 'utf8'), 'external edit\n');
    assert.equal(fs.readFileSync(second, 'utf8'), 'second original\n');
    const backups = fs.readdirSync(root).filter(name => name.startsWith('.next-fluent-pseudo-'))
      .map(name => path.join(root, name, 'catalog.backup'))
      .filter(file => fs.existsSync(file)).map(file => fs.readFileSync(file, 'utf8'));
    assert.ok(backups.includes('first original\n'));
  } finally {
    fs.renameSync = originalRename;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('typegen cleanup failure never masks the primary rename error', () => {
  const root = temporaryDirectory('next-fluent-typegen-cleanup-');
  const output = path.join(root, 'types.d.ts');
  const originalRename = fs.renameSync;
  const originalRemove = fs.rmSync;
  const originalWarn = console.warn;
  const warnings = [];
  try {
    fs.renameSync = () => { throw new Error('primary rename failure'); };
    fs.rmSync = () => { throw new Error('secondary cleanup failure'); };
    console.warn = (message) => warnings.push(message);
    assert.throws(() => writeTypegenCatalogOutput([], output, 'export {};\n'), /primary rename failure/);
    assert.match(warnings[0], /Could not clean up typegen staging directory/);
    assert.equal(fs.existsSync(output), false);
  } finally {
    fs.renameSync = originalRename;
    fs.rmSync = originalRemove;
    console.warn = originalWarn;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

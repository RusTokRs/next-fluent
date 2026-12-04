import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const cli = fileURLToPath(new URL('../bin/next-fluent.mjs', import.meta.url));

test('pseudo atomically replaces an output swapped to a hard link to an input catalog', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v53-'));
  try {
    const input = path.join(root, 'messages');
    const output = path.join(root, 'pseudo');
    const source = path.join(input, 'en.ftl');
    const destination = path.join(output, 'en.ftl');
    const marker = path.join(root, 'race-injected');
    const preload = path.join(root, 'inject-race.mjs');
    const original = 'hello = Hello\n';
    mkdirSync(input);
    writeFileSync(source, original);
    writeFileSync(preload, `import fs from 'node:fs';
import path from 'node:path';
const source = ${JSON.stringify(source)};
const destination = ${JSON.stringify(destination)};
const marker = ${JSON.stringify(marker)};
const originalRename = fs.renameSync;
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
  if (samePath(to, destination)) {
    fs.linkSync(source, destination);
    fs.writeFileSync(marker, 'injected');
  }
  return originalRename(from, to);
};
`);

    const result = spawnSync(
      process.execPath,
      ['--import', pathToFileURL(preload).href, cli, 'pseudo', '--input', input, '--output', output],
      { cwd: root, encoding: 'utf8' }
    );

    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(existsSync(marker), true, 'the hard-link swap must occur immediately before rename');
    assert.equal(readFileSync(source, 'utf8'), original, 'the source catalog must remain intact');
    assert.notEqual(
      readFileSync(destination, 'utf8'),
      original,
      'the generated output must replace the injected hard link'
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

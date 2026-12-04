import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const cli = fileURLToPath(new URL('../bin/next-fluent.mjs', import.meta.url));

test('pseudo rejects ancestor/descendant output paths before creating the output tree', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v56-overlap-'));
  try {
    const input = path.join(root, 'messages');
    const output = path.join(root, 'pseudo');
    mkdirSync(path.join(input, 'a.ftl'), { recursive: true });
    writeFileSync(path.join(input, 'a.json'), '{"hello":"Hello"}\n');
    writeFileSync(path.join(input, 'a.ftl', 'b.json'), '{"world":"World"}\n');

    const result = spawnSync(
      process.execPath,
      [cli, 'pseudo', '--input', input, '--output', output],
      { cwd: root, encoding: 'utf8' }
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Output paths overlap/);
    assert.equal(
      existsSync(output),
      false,
      'conflicting output paths must be rejected before output directories are created'
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

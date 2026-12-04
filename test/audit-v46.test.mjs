import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { watchCatalogs } from '../dist/catalog-io.js';

test('watchCatalogs rejects polling intervals that Node silently clamps to 1ms', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v46-'));
  const input = path.join(root, 'messages');
  const output = path.join(root, 'messages.d.ts');
  mkdirSync(input);
  writeFileSync(path.join(input, 'en.ftl'), 'hello = Hello\\n');

  try {
    for (const intervalMs of [0, -1, 0.5, NaN, Infinity, -Infinity, 2_147_483_648]) {
      assert.throws(
        () => watchCatalogs(input, output, { unref: true, intervalMs }),
        /intervalMs must be an integer between 1 and 2147483647/,
        'invalid interval: ' + String(intervalMs)
      );
    }

    // Both timer boundaries are accepted; stop immediately so this test does
    // not wait for either the 1ms or maximum-duration poll.
    for (const intervalMs of [1, 300, 2_147_483_647]) {
      const stop = watchCatalogs(input, output, { unref: true, intervalMs });
      stop();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

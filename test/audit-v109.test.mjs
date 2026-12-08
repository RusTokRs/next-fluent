import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectLocalClosure, relativeModuleSpecifiers } from '../scripts/build-graph.mjs';

test('relative module scanner covers imports, re-exports, side effects, dynamic imports and require', () => {
  const source = [
    "import './side-effect';",
    "import { value } from './static';",
    "export { other } from './re-export';",
    "const lazy = import('./dynamic');",
    "const common = require('./common');",
    "import React from 'react';",
  ].join('\n');

  assert.deepEqual(relativeModuleSpecifiers(source), [
    './side-effect',
    './static',
    './re-export',
    './dynamic',
    './common',
  ]);
});

test('CommonJS dependency closure includes modules reached only through dynamic and side-effect imports', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'next-fluent-build-graph-'));
  try {
    await Promise.all([
      writeFile(
        path.join(directory, 'plugin.ts'),
        [
          "import './side-effect';",
          "export { staticValue } from './static';",
          "export async function load() { return import('./dynamic'); }",
        ].join('\n')
      ),
      writeFile(path.join(directory, 'side-effect.ts'), "export { helper } from './helper';\n"),
      writeFile(path.join(directory, 'static.ts'), 'export const staticValue = 1;\n'),
      writeFile(path.join(directory, 'dynamic.ts'), 'export const dynamicValue = 2;\n'),
      writeFile(path.join(directory, 'helper.ts'), "import './plugin';\nexport const helper = true;\n"),
    ]);

    const closure = await collectLocalClosure('plugin', directory);
    assert.deepEqual([...closure].sort(), ['dynamic', 'helper', 'plugin', 'side-effect', 'static']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

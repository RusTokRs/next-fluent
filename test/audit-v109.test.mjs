import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectLocalClosure, relativeModuleSpecifiers, rewriteRelativeModuleSpecifiers } from '../scripts/build-graph.mjs';

test('relative module scanner covers imports, re-exports, side effects, dynamic imports and require', () => {
  const source = [
    "import './side-effect';",
    "import { value } from './static';",
    "export { other } from './re-export';",
    "const lazy = import('./dynamic');",
    "const parent = import('../parent');",
    "const common = require('./common');",
    "import React from 'react';",
  ].join('\n');

  assert.deepEqual(relativeModuleSpecifiers(source), [
    './side-effect',
    './static',
    './re-export',
    './dynamic',
    '../parent',
    './common',
  ]);
});

test('CommonJS dependency closure includes dynamic, side-effect and nested parent-relative imports', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'next-fluent-build-graph-'));
  try {
    await mkdir(path.join(directory, 'nested'), { recursive: true });
    await Promise.all([
      writeFile(
        path.join(directory, 'plugin.ts'),
        [
          "import './nested/side-effect';",
          "export { staticValue } from './static';",
          "export async function load() { return import('./dynamic'); }",
        ].join('\n')
      ),
      writeFile(path.join(directory, 'nested/side-effect.ts'), "export { helper } from '../helper';\n"),
      writeFile(path.join(directory, 'static.ts'), 'export const staticValue = 1;\n'),
      writeFile(path.join(directory, 'dynamic.ts'), 'export const dynamicValue = 2;\n'),
      writeFile(path.join(directory, 'helper.ts'), "import './plugin';\nexport const helper = true;\n"),
    ]);

    const closure = await collectLocalClosure('plugin', directory);
    assert.deepEqual([...closure].sort(), ['dynamic', 'helper', 'nested/side-effect', 'plugin', 'static']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});


test('emitted module rewriting covers every scanned edge in both output formats', () => {
  const source = [
    "import './side-effect';",
    "import { value } from './static.js';",
    "export { other } from './re-export';",
    "const lazy = import('./dynamic');",
    "const common = require('../common.js');",
    "import React from 'react';",
  ].join('\n');

  for (const extension of ['.js', '.cjs']) {
    const rewritten = rewriteRelativeModuleSpecifiers(source, extension);
    assert.deepEqual(relativeModuleSpecifiers(rewritten), [
      './side-effect' + extension,
      './static' + extension,
      './re-export' + extension,
      './dynamic' + extension,
      '../common' + extension,
    ]);
    assert.ok(rewritten.includes("import React from 'react';"));
    assert.equal(rewriteRelativeModuleSpecifiers(rewritten, extension), rewritten);
  }
});

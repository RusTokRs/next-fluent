import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import test from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));

test('the Next 16 integration script is cross-platform', async () => {
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['test:next:16'], 'npm run build && node ./scripts/test-next16.mjs');

  const wrapper = await readFile(path.join(root, 'scripts/test-next16.mjs'), 'utf8');
  assert.match(wrapper, /process\.env\.NEXT_FLUENT_NEXT_VERSION = '16'/);
  assert.match(wrapper, /import\('\.\/test-next-integration\.mjs'\)/);
  assert.doesNotMatch(pkg.scripts['test:next:16'], /[A-Z_]+=16\s+node/);
});

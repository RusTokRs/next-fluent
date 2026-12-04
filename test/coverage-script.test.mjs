import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createMiddlewareSuiteSource } from '../scripts/coverage-suite.mjs';

test('coverage gate parses and loads the middleware probe before dependent suites', () => {
  const script = fileURLToPath(new URL('../scripts/coverage.mjs', import.meta.url));
  const result = spawnSync(process.execPath, ['--check', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);

  assert.equal(
    createMiddlewareSuiteSource(['test/first.test.mjs', 'test/second.test.mjs']),
    "process.env.NODE_ENV = 'development';\nawait import(\"./first.test.mjs\");\nawait import(\"./second.test.mjs\");"
  );
});

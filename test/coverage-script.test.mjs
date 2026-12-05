import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('coverage runner parses and keeps middleware under the same independent coverage floors', () => {
  const script = fileURLToPath(new URL('../scripts/coverage.mjs', import.meta.url));
  const result = spawnSync(process.execPath, ['--check', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);

  const source = readFileSync(script, 'utf8');
  assert.ok(source.includes('--test-coverage-exclude=dist/middleware.js'));
  assert.ok(source.includes('--test-coverage-include=dist/middleware.js'));
  assert.ok(source.includes('NODE_V8_COVERAGE: middlewareCoverageDirectory'));
  assert.ok(source.includes('Uncovered middleware branches:'));
  assert.ok(source.includes('--test-coverage-lines=${FLOORS.lines}'));
  assert.ok(source.includes('--test-coverage-branches=${FLOORS.branches}'));
  assert.ok(source.includes('--test-coverage-functions=${FLOORS.functions}'));
  assert.ok(source.includes('const coverageTestFiles = allTestFiles;'));
  const focusedRun = source.slice(
    source.indexOf('const focusedMiddlewareRun'),
    source.indexOf('const focusedMiddlewareReport')
  );
  assert.ok(!focusedRun.includes("'--test'"));
  assert.ok(focusedRun.includes('--experimental-test-coverage'));
  assert.ok(source.includes("'test/000-middleware-coverage.test.mjs'"));
});

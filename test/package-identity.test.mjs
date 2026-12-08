import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [manifestText, lockText, readme, pluginSource] = await Promise.all([
  readFile(new URL('../package.json', import.meta.url), 'utf8'),
  readFile(new URL('../package-lock.json', import.meta.url), 'utf8'),
  readFile(new URL('../README.md', import.meta.url), 'utf8'),
  readFile(new URL('../src/plugin.ts', import.meta.url), 'utf8'),
]);

const manifest = JSON.parse(manifestText);
const lock = JSON.parse(lockText);

test('npm manifest and lockfile use the confirmed public scope', () => {
  assert.equal(manifest.name, '@rustokrs/next-fluent');
  assert.equal(lock.name, manifest.name);
  assert.equal(lock.packages[''].name, manifest.name);
  assert.equal(manifest.publishConfig?.access, 'public');
});

test('scoped package rename preserves the existing CLI executable', () => {
  assert.equal(manifest.bin?.['next-fluent'], 'bin/next-fluent.mjs');
});

test('installation docs and plugin virtual alias use the scoped package name', () => {
  assert.match(readme, /npm install @rustokrs\/next-fluent/);
  assert.doesNotMatch(readme, /npm install next-fluent(?:\\s|$)/);
  assert.match(readme, /CLI command remains `next-fluent`/);
  assert.match(pluginSource, /'@rustokrs\/next-fluent\/config'/);
  assert.doesNotMatch(pluginSource, /['"]next-fluent\/config['"]/);
});

import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createNextFluentPlugin } from '../dist/plugin.js';

const requestConfigPath = path.resolve(process.cwd(), './src/i18n/request.ts');
const internalAlias = { name: '@rustokrs/next-fluent/config', alias: requestConfigPath };

test('adds the internal alias after a custom hook returns a new config', () => {
  const withNextFluent = createNextFluentPlugin()({
    webpack(config) {
      return {
        ...config,
        resolve: {
          ...config.resolve,
          alias: [{ name: 'existing', alias: '/existing' }],
        },
      };
    },
  });

  const result = withNextFluent.webpack({ resolve: { alias: { before: '/before' } } }, {});
  assert.deepEqual(result.resolve.alias, [
    { name: 'existing', alias: '/existing' },
    internalAlias,
  ]);
});

test('updates an existing array alias instead of adding a duplicate', () => {
  const withNextFluent = createNextFluentPlugin()({});
  const result = withNextFluent.webpack({
    resolve: { alias: [{ name: '@rustokrs/next-fluent/config', alias: '/stale' }] },
  }, {});

  assert.deepEqual(result.resolve.alias, [internalAlias]);
});

test('preserves an in-place custom config when the hook returns void', () => {
  const withNextFluent = createNextFluentPlugin()({
    webpack(config) {
      config.resolve = { alias: { custom: '/custom' } };
    },
  });
  const initial = { resolve: { alias: { before: '/before' } } };
  const result = withNextFluent.webpack(initial, {});

  assert.equal(result, initial);
  assert.deepEqual(result.resolve.alias, {
    custom: '/custom',
    '@rustokrs/next-fluent/config': requestConfigPath,
  });
});

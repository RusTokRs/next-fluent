import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FluentProvider } from '../dist/client.js';
import { computeSourceHash } from '../dist/cache.js';
import {
  createFluentBundle,
  getCachedFluentBundle,
  clearBundleCache,
  getBundleCacheStats,
  FormattedMessage,
} from '../dist/index.js';

test('bundle cache returns identical bundle instance for identical locale and sources', () => {
  clearBundleCache();

  const source = `
hello = Hello
welcome = Welcome, {$name}!
`;

  const bundle1 = getCachedFluentBundle('en', source);
  const bundle2 = getCachedFluentBundle('en', source);

  // Exact same instance from cache
  assert.equal(bundle1, bundle2);

  const stats = getBundleCacheStats();
  assert.equal(stats.bundleCount, 1);
  assert.equal(stats.resourceCount, 1);
});

test('custom function cache invalidates when an entry changes on the same functions object', () => {
  clearBundleCache();

  const functions = { MARKER: () => 'first' };
  const source = 'message = Hello';
  const first = getCachedFluentBundle('en', source, { functions });
  assert.equal(getCachedFluentBundle('en', source, { functions }), first);

  functions.MARKER = () => 'second';
  const updated = getCachedFluentBundle('en', source, { functions });
  assert.notEqual(updated, first);
  assert.equal(getCachedFluentBundle('en', source, { functions }), updated);
});

test('bundle cache isolates different locales and different sources without collision', () => {
  clearBundleCache();

  const sourceEn = 'msg = Hello';
  const sourceRu = 'msg = Привет';

  const bundleEn = getCachedFluentBundle('en', sourceEn);
  const bundleRu = getCachedFluentBundle('ru', sourceRu);

  assert.notEqual(bundleEn, bundleRu);

  const stats = getBundleCacheStats();
  assert.equal(stats.bundleCount, 2);
  assert.equal(stats.resourceCount, 2);
});

test('provider memoization does not trust a colliding 32-bit catalog hash', async () => {
  const sourceA = 'msg = yCdNM3e3';
  const sourceB = 'msg = C9FaoSyP';
  assert.equal(computeSourceHash(sourceA), computeSourceHash(sourceB));

  clearBundleCache();
  const bundleA = createFluentBundle('en', sourceA);
  const bundleB = createFluentBundle('en', sourceB);
  assert.notEqual(bundleA, bundleB);

  const { createTranslator } = await import('../dist/index.js');
  assert.equal(createTranslator(bundleA)('msg'), 'yCdNM3e3');
  assert.equal(createTranslator(bundleB)('msg'), 'C9FaoSyP');

  const implementation = FluentProvider.toString();
  assert.match(implementation, /\[locale,\s*normalizedMessages,\s*stableFunctions,\s*useIsolating,\s*timeZone\]/);
  assert.match(implementation, /\[fallbackLocale,\s*normalizedFallbackMessages,\s*stableFunctions,\s*useIsolating,\s*timeZone\]/);
  assert.doesNotMatch(implementation, /computeSourceHash|bundleIdentity/);
});

test('clearBundleCache resets cache counters and maps', () => {
  clearBundleCache();
  getCachedFluentBundle('en', 'a = 1');
  assert.ok(getBundleCacheStats().bundleCount > 0);

  clearBundleCache();
  assert.equal(getBundleCacheStats().bundleCount, 0);
  assert.equal(getBundleCacheStats().resourceCount, 0);
});

test('FormattedMessage is a React component that depends on createTranslator for formatting', async () => {
  // FormattedMessage is a React component that requires a render tree with FluentProvider.
  // Testing its full behavior requires a React renderer (e.g. react-dom/server or
  // @testing-library/react). Here we verify the underlying translator contract that
  // FormattedMessage delegates to.
  const messages = `
welcome = Welcome, {$name}!
terms = Agree to our terms now.
simple = Plain text
`;

  const bundle = createFluentBundle('en', messages);
  const { createTranslator } = await import('../dist/index.js');
  const t = createTranslator(bundle);

  const stripBidi = (v) => v.replace(/[\u2068\u2069]/g, '');

  assert.equal(stripBidi(t('welcome', { name: 'Alice' })), 'Welcome, Alice!');
  assert.equal(t('simple'), 'Plain text');
  assert.equal(t.has('welcome'), true);
  assert.equal(t.has('nonexistent'), false);

  // Missing key returns the key itself as fallback
  assert.equal(t('nonexistent.key'), 'nonexistent.key');

  // Verify FormattedMessage is exported as a function (React component)
  assert.equal(typeof FormattedMessage, 'function');
});

test('FormattedMessage without FluentProvider context falls through to key names', async () => {
  // Without a React render tree, calling FormattedMessage as a function is not valid
  // React usage (hooks require a renderer). This test documents that the component
  // exists and verifies the default context behavior through createTranslator.
  const { createTranslator } = await import('../dist/index.js');

  // Simulate what happens when FluentProvider is absent: bundle is null
  const t = createTranslator(null);
  assert.equal(t('missing.test.key'), 'missing.test.key');
  assert.equal(t.has('missing.test.key'), false);
});

test('typegen extracts variables inside custom functions and attributes', async () => {
  const { extractMessagesFromFtl } = await import('../dist/index.js');
  const ftl = `
order-total = Total: { CURRENCY($total, currency: "USD") }
order-discount = Discount: { PERCENT($rate) }
cart-count = Items: { NUMBER($count) }
user-profile = Profile
    .aria-label = User profile for {$username}
`;

  const messages = extractMessagesFromFtl(ftl);
  assert.equal(messages.length, 4);

  const totalMsg = messages.find((m) => m.id === 'order-total');
  assert.ok(totalMsg);
  assert.deepEqual(totalMsg.variables, ['total']);

  const discountMsg = messages.find((m) => m.id === 'order-discount');
  assert.ok(discountMsg);
  assert.deepEqual(discountMsg.variables, ['rate']);

  const countMsg = messages.find((m) => m.id === 'cart-count');
  assert.ok(countMsg);
  assert.deepEqual(countMsg.variables, ['count']);

  const profileMsg = messages.find((m) => m.id === 'user-profile');
  assert.ok(profileMsg);
  assert.deepEqual(profileMsg.attributes, ['aria-label']);
  assert.deepEqual(profileMsg.variables, ['username']);
});


test('custom function caches share one LRU budget across live tables', () => {
  clearBundleCache();
  // Keep the tables alive, reproducing many long-lived runtimes.
  const tables = Array.from({ length: 501 }, (_, i) => ({ MARKER: () => String(i) }));
  const source = 'msg = { MARKER() }';
  const first = getCachedFluentBundle('en', source, { functions: tables[0] });
  const second = getCachedFluentBundle('en', source, { functions: tables[1] });
  for (const functions of tables.slice(2, 500)) {
    getCachedFluentBundle('en', source, { functions });
  }
  // Promote the oldest entry before exceeding the shared limit.
  assert.equal(getCachedFluentBundle('en', source, { functions: tables[0] }), first);
  getCachedFluentBundle('en', source, { functions: tables[500] });
  assert.equal(getCachedFluentBundle('en', source, { functions: tables[0] }), first);
  assert.notEqual(getCachedFluentBundle('en', source, { functions: tables[1] }), second);
  clearBundleCache();
  assert.notEqual(getCachedFluentBundle('en', source, { functions: tables[0] }), first);
});

test('low-level bundle cache normalizes locale aliases and snapshots source arrays safely', () => {
  clearBundleCache();
  const sources = ['msg = Original'];
  sources.map = () => { throw new Error('caller map must not run'); };
  const bundle = getCachedFluentBundle('en_US', sources);
  assert.deepEqual(bundle.locales, ['en-US']);
  assert.equal(getCachedFluentBundle('EN-us', ['msg = Original']), bundle);
  sources[0] = 'msg = Changed';
  assert.notEqual(getCachedFluentBundle('en-US', sources), bundle);
  assert.equal(bundle.formatPattern(bundle.getMessage('msg').value), 'Original');

  const inherited = new Array(1);
  Object.setPrototypeOf(inherited, Object.assign(Object.create(Array.prototype), { 0: 'msg = Inherited' }));
  const accessor = [];
  Object.defineProperty(accessor, 0, { get() { throw new Error('getter must not run'); } });
  for (const malformed of [inherited, accessor, [null], new Array(1)]) {
    assert.throws(() => getCachedFluentBundle('en', malformed), /own FTL source strings/);
  }
  assert.throws(() => getCachedFluentBundle('../outside', 'msg = Invalid'), /Invalid Fluent bundle locale/);
});


test('public catalog normalization rejects FTL accessors without invoking them', async () => {
  const { isFluentSourceArray, toFluentSource } = await import('../dist/catalog.js');
  let reads = 0;
  const accessor = [];
  Object.defineProperty(accessor, 0, {
    get() { reads++; return 'title = Unexpected'; },
  });
  assert.equal(isFluentSourceArray(accessor), false);
  assert.throws(() => toFluentSource(accessor), /own FTL source strings/);
  assert.throws(() => createFluentBundle('en', accessor), /own FTL source strings/);
  assert.equal(reads, 0);
  const source = ['title = Original'];
  const snapshot = toFluentSource(source);
  source[0] = 'title = Changed';
  assert.deepEqual(snapshot, ['title = Original']);
});


test('bundle cache captures function-table ownership and cache options once', () => {
  clearBundleCache();
  const firstTable = { MARKER: () => 'first' };
  const secondTable = { MARKER: () => 'second' };
  let tableReads = 0;
  let cacheReads = 0;
  const source = 'marker = { MARKER() }';
  const options = {
    get functions() { return ++tableReads === 1 ? firstTable : secondTable; },
    get disableCache() { cacheReads++; return false; },
  };
  const first = getCachedFluentBundle('en', source, options);
  assert.equal(tableReads, 1);
  assert.equal(cacheReads, 1);
  assert.equal(getCachedFluentBundle('en', source, { functions: firstTable }), first);
  assert.notEqual(getCachedFluentBundle('en', source, { functions: secondTable }), first);
});

test('reentrant callback cache reads and clearing do not mutate active bundles', async () => {
  const { createTranslator } = await import('../dist/index.js');
  clearBundleCache();
  const source = 'safe = Safe\nmarker = { MARKER() }';
  let active;
  let replacement;
  let calls = 0;
  const functions = {
    MARKER: () => {
      calls++;
      assert.equal(getCachedFluentBundle('en', source, { functions }), active);
      assert.equal(createTranslator(active)('safe'), 'Safe');
      // Cache invalidation can happen during a user callback. The current
      // bundle is a snapshot, not an entry that needs to be mutated in place.
      functions.MARKER = () => 'new';
      clearBundleCache();
      replacement = getCachedFluentBundle('en', source, { functions });
      assert.notEqual(replacement, active);
      assert.equal(createTranslator(replacement)('marker'), 'new');
      return 'old';
    },
  };
  try {
    active = getCachedFluentBundle('en', source, { functions });
    const t = createTranslator(active);
    assert.equal(t('marker'), 'old');
    assert.equal(calls, 1);
    assert.equal(t('safe'), 'Safe');
    assert.equal(getCachedFluentBundle('en', source, { functions }), replacement);
    assert.equal(createTranslator(replacement)('marker'), 'new');
  } finally {
    clearBundleCache();
  }
});

test('ordinary catalog and parsed resource caches evict independently at their limits', async () => {
  const { getOrCreateResource } = await import('../dist/cache.js');
  clearBundleCache();
  const source = i => 'value = Catalog ' + i;
  try {
    const first = getCachedFluentBundle('en', source(0));
    const second = getCachedFluentBundle('en', source(1));
    const firstResource = getOrCreateResource(source(0));
    const secondResource = getOrCreateResource(source(1));
    for (let i = 2; i < 500; i++) {
      getCachedFluentBundle('en', source(i));
    }
    assert.deepEqual(getBundleCacheStats(), { bundleCount: 500, resourceCount: 500 });
    assert.equal(getCachedFluentBundle('en', source(0)), first);
    getCachedFluentBundle('en', source(500));
    assert.equal(getCachedFluentBundle('en', source(0)), first);
    assert.notEqual(getCachedFluentBundle('en', source(1)), second);
    // Bundle eviction does not invalidate the independent parsed resource.
    assert.equal(getOrCreateResource(source(1)), secondResource);
    assert.equal(getOrCreateResource(source(0)), firstResource);
    for (let i = 501; i < 1000; i++) {
      getOrCreateResource(source(i));
    }
    assert.equal(getBundleCacheStats().resourceCount, 1000);
    const oldestResource = getOrCreateResource(source(2));
    assert.equal(getOrCreateResource(source(0)), firstResource);
    getOrCreateResource(source(1000));
    assert.equal(getBundleCacheStats().resourceCount, 1000);
    assert.equal(getOrCreateResource(source(0)), firstResource);
    // source(2) was promoted, so it survives the next admission.
    assert.equal(getOrCreateResource(source(2)), oldestResource);
    assert.equal(getBundleCacheStats().bundleCount, 500);
    clearBundleCache();
    assert.deepEqual(getBundleCacheStats(), { bundleCount: 0, resourceCount: 0 });
    // Eviction releases cache ownership, not caller-owned snapshots.
    assert.equal(first.formatPattern(first.getMessage('value').value), 'Catalog 0');
    assert.notEqual(getOrCreateResource(source(0)), firstResource);
  } finally {
    clearBundleCache();
  }
});

test('weighted LRU evicts by total weight and accounts for replacements and clear', async () => {
  const { LRUCache } = await import('../dist/lru.js');
  const cache = new LRUCache(4, 10);
  cache.set('a', 1, 4);
  cache.set('b', 2, 4);
  assert.equal(cache.get('a'), 1);
  cache.set('c', 3, 4);
  assert.equal(cache.has('b'), false);
  cache.set('a', 4, 2);
  cache.set('d', undefined, 4);
  assert.equal(cache.has('d'), true);
  assert.equal(cache.size, 3);
  cache.set('a', 5, 11);
  assert.equal(cache.has('a'), false);
  assert.equal(cache.size, 2);
  cache.delete('c');
  cache.set('e', 6, 6);
  assert.equal(cache.has('d'), true);
  cache.clear();
  cache.set('full', 7, 10);
  assert.equal(cache.size, 1);
});

test('resource and bundle caches share bounded source-byte policies without mutating retained bundles', async () => {
  const { getOrCreateResource } = await import('../dist/cache.js');
  const { createFluentBundle, createTranslator, clearBundleCache, getBundleCacheStats } = await import('../dist/bundle.js');
  // Comments dominate size without creating a huge rendered translation.
  const padding = '# ' + 'x'.repeat(4 * 1024 * 1024 - 64) + '\n';
  const source = index => padding + 'value = Value ' + index;
  clearBundleCache();
  try {
    const firstResource = getOrCreateResource(source(0));
    const firstBundle = createFluentBundle('en', source(0));
    for (let index = 1; index <= 8; index++) createFluentBundle('en', source(index));
    assert.deepEqual(getBundleCacheStats(), { resourceCount: 8, bundleCount: 8 });
    assert.notEqual(getOrCreateResource(source(0)), firstResource);
    assert.notEqual(createFluentBundle('en', source(0)), firstBundle);
    assert.equal(createTranslator(firstBundle)('value'), 'Value 0');

    clearBundleCache();
    const tables = Array.from({ length: 9 }, () => ({ WORD: () => 'word' }));
    const firstCustom = createFluentBundle('en', source(0), { functions: tables[0] });
    for (let index = 1; index <= 8; index++) {
      createFluentBundle('en', source(index), { functions: tables[index] });
    }
    assert.notEqual(createFluentBundle('en', source(0), { functions: tables[0] }), firstCustom);
    assert.equal(createTranslator(firstCustom)('value'), 'Value 0');
  } finally {
    clearBundleCache();
  }
});

test('shared catalog snapshots reject mutations without contaminating other bundles', async () => {
  const { FluentResource } = await import('@fluent/bundle');
  const { getOrCreateResource } = await import('../dist/cache.js');
  const { createTranslator } = await import('../dist/index.js');
  const source = 'value = Hello { $name }\n    .label = Original\nnumber = { NUMBER($n) }';
  clearBundleCache();
  try {
    const en = createFluentBundle('en', source, { useIsolating: false });
    const fr = createFluentBundle('fr', source, { useIsolating: false });
    const resource = getOrCreateResource(source);
    const message = en.getMessage('value');
    assert.throws(() => { message.attributes.label = 'Changed'; }, TypeError);
    assert.throws(() => { message.value[0] = 'Changed '; }, TypeError);
    assert.throws(() => { resource.body[0].value = 'Changed'; }, TypeError);
    assert.throws(() => { resource.body.push(resource.body[0]); }, TypeError);
    assert.throws(() => en.locales.push('de'), TypeError);
    assert.throws(() => { en._functions.NUMBER = () => 'Changed'; }, TypeError);
    assert.throws(() => en.addResource(new FluentResource('value = Changed'), { allowOverrides: true }), /disableCache/);
    assert.equal(createFluentBundle('en', source, { useIsolating: false }), en);
    for (const bundle of [en, fr]) {
      const t = createTranslator(bundle);
      assert.equal(t('value', { name: 'Ada' }), 'Hello Ada');
      assert.equal(t('value.label'), 'Original');
      assert.equal(t('number', { n: 1 }), '1');
      assert.equal(t.plain('value', { name: 'Ada' }), 'Hello Ada');
    }

    const mutable = createFluentBundle('en', source, { disableCache: true, useIsolating: false });
    mutable.addResource(new FluentResource('value = Local'), { allowOverrides: true });
    assert.equal(createTranslator(mutable)('value'), 'Local');
    assert.equal(createTranslator(en)('value', { name: 'Ada' }), 'Hello Ada');
  } finally {
    clearBundleCache();
  }
});

import { FluentBundle, FluentResource, type FluentFunction } from '@fluent/bundle';
import { createDefaultFunctions } from './functions';
import { stripCatalogBom } from './catalog';

export interface CreateFluentBundleOptions {
  useIsolating?: boolean;
  functions?: Record<string, FluentFunction>;
  disableCache?: boolean;
}

import { LRUCache } from './lru';
export { LRUCache };

const MAX_RESOURCE_CACHE = 1000;
const MAX_BUNDLE_CACHE = 500;

/**
 * Fast 32-bit FNV-1a hash without heap allocations (no BigInt).
 *
 * Module-private: it used to be exported, together with a `fnv1a64` alias that
 * ran *this* implementation and so answered a 32-bit hash under a 64-bit name.
 * The package has never been published, so nothing outside could depend on the
 * spelling — but a public function whose name misstates its result is worse than
 * no public function at all.
 */
function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeSourceHash(source: string | readonly string[]): string {
  if (typeof source === 'string') {
    return `${source.length}:${fnv1a32(source)}`;
  }
  let totalLen = 0;
  let combinedHash = 0x811c9dc5;
  for (const item of source) {
    if (!item) continue;
    totalLen += item.length;
    for (let i = 0; i < item.length; i++) {
      combinedHash ^= item.charCodeAt(i);
      combinedHash = Math.imul(combinedHash, 0x01000193);
    }
    // Delimiter step — use a real separator byte so that different array
    // splits of the same concatenated content produce distinct hashes.
    combinedHash ^= 0x1f; // ASCII Unit Separator
    combinedHash = Math.imul(combinedHash, 0x01000193);
  }
  return `${source.length}:${totalLen}:${(combinedHash >>> 0).toString(16).padStart(8, '0')}`;
}

const resourceCache = new LRUCache<{ source: string; resource: FluentResource }>(MAX_RESOURCE_CACHE);
const bundleCache = new LRUCache<{
  source: string | readonly string[];
  bundle: FluentBundle;
}>(MAX_BUNDLE_CACHE);

interface CachedBundle {
  source: string | readonly string[];
  bundle: FluentBundle;
}

/**
 * Cache keyed by the custom-functions object itself.
 *
 * A bundle built with custom Fluent functions cannot join the shared cache (the
 * functions are part of its behavior), but the same functions object is usually
 * reused — a module-level table, or the stable identity `FluentProvider`
 * maintains — and re-parsing the whole catalog on every request is pure waste.
 * A `WeakMap` keyed by that object keeps the isolation without leaking it.
 */
const functionBundleCaches = new WeakMap<object, LRUCache<CachedBundle>>();
const functionIdentities = new WeakMap<FluentFunction, number>();
let nextFunctionIdentity = 0;

function getFunctionSignature(
  functions: Record<string, FluentFunction>
): string | undefined {
  const entries: [string, number][] = [];
  for (const name of Object.keys(functions).sort()) {
    const fn = functions[name];
    if (typeof fn !== 'function') return undefined;
    let identity = functionIdentities.get(fn);
    if (identity === undefined) {
      identity = ++nextFunctionIdentity;
      functionIdentities.set(fn, identity);
    }
    entries.push([name, identity]);
  }
  return JSON.stringify(entries);
}

/**
 * Bumped by `clearBundleCache()`. Per-functions caches cannot be enumerated
 * (that is what makes them leak-free), so a clear invalidates them by changing
 * the keys instead.
 */
let cacheGeneration = 0;

function getFunctionBundleCache(functions: object): LRUCache<CachedBundle> {
  let cache = functionBundleCaches.get(functions);
  if (!cache) {
    cache = new LRUCache<CachedBundle>(MAX_BUNDLE_CACHE);
    functionBundleCaches.set(functions, cache);
  }
  return cache;
}

function sameSource(a: string | readonly string[], b: string | readonly string[]): boolean {
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

export function getOrCreateResource(source: string): FluentResource {
  const normalized = stripCatalogBom(source);
  const hash = `${normalized.length}:${fnv1a32(normalized)}`;
  const cached = resourceCache.get(hash);
  if (cached?.source === normalized) return cached.resource;
  const res = new FluentResource(normalized);
  resourceCache.set(hash, { source: normalized, resource: res });
  return res;
}

export function getCachedFluentBundle(
  locale: string,
  rawSource: string | readonly string[],
  options: CreateFluentBundleOptions = {}
): FluentBundle {
  // A byte-order mark is stripped before hashing so both spellings of the same
  // catalog share one cache entry, and so the first entry survives the parser.
  const ftlSource: string | readonly string[] = typeof rawSource === 'string'
    ? stripCatalogBom(rawSource)
    : rawSource.map(stripCatalogBom);
  const useIsolating = options.useIsolating ?? true;
  // Snapshot the function table once: its object identity can stay stable while
  // callers replace entries, so cache identity must include each current value.
  const customFunctions = options.functions ? { ...options.functions } : undefined;
  const hasCustomFunctions = customFunctions && Object.keys(customFunctions).length > 0;
  const functionSignature = hasCustomFunctions ? getFunctionSignature(customFunctions) : '';

  const sourceHash = computeSourceHash(ftlSource);
  const cacheKey = `${locale}:iso=${useIsolating}:gen=${cacheGeneration}:fn=${functionSignature ?? 'uncacheable'}:${sourceHash}`;
  const cache = options.disableCache || (hasCustomFunctions && functionSignature === undefined)
    ? undefined
    : hasCustomFunctions
      ? getFunctionBundleCache(options.functions as object)
      : bundleCache;

  if (cache) {
    const cached = cache.get(cacheKey);
    if (cached && sameSource(cached.source, ftlSource)) {
      return cached.bundle;
    }
  }

  const defaultFunctions = createDefaultFunctions(locale);
  const bundle = new FluentBundle(locale, {
    useIsolating,
    functions: {
      ...defaultFunctions,
      ...customFunctions,
    },
  });

  const sources = Array.isArray(ftlSource) ? ftlSource : [ftlSource];
  for (const src of sources) {
    if (!src || typeof src !== 'string') continue;
    const resource = options.disableCache
      ? new FluentResource(src)
      : getOrCreateResource(src);
    // `addResource` returns errors only for overrides it *refused*, and
    // `allowOverrides: true` refuses nothing: duplicate ids are resolved
    // last-wins on purpose, and the drop is reported where the catalog is read
    // (`warnAboutDroppedEntries`), not here. The return value is therefore
    // always empty — verified against `@fluent/bundle`, whose only two
    // `errors.push` calls are both guarded by `allowOverrides === false`. A
    // warning that cannot fire is worse than none: it reads like a diagnostic
    // that exists.
    bundle.addResource(resource, { allowOverrides: true });
  }

  if (cache) {
    cache.set(cacheKey, {
      source: typeof ftlSource === 'string' ? ftlSource : [...ftlSource],
      bundle,
    });
  }

  return bundle;
}

export function clearBundleCache(): void {
  cacheGeneration++;
  resourceCache.clear();
  bundleCache.clear();
}

export function getBundleCacheStats(): { resourceCount: number; bundleCount: number } {
  return {
    resourceCount: resourceCache.size,
    bundleCount: bundleCache.size,
  };
}

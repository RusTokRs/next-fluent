import { FluentBundle, FluentResource, FluentNumber, FluentNone, FluentType, type FluentFunction } from '@fluent/bundle';
import { createDefaultFunctions } from './functions';
import { ScopedFluentBundle, SELECT_GUARD, VALUE_GUARD } from './fluent-resolver';
import { stripCatalogBom } from './catalog';
import { checkFtlDepth, checkSourceEnvelope, MAX_FTL_RESOURCES, resourceBytes } from './catalog-limits';
import { canonicalizeLocale } from './utils';
import { isBoundedTimeZone } from './temporal';

export interface CreateFluentBundleOptions {
  useIsolating?: boolean;
  /** Default zone for DATETIME instants in this bundle. */
  timeZone?: string;
  functions?: Record<string, FluentFunction>;
  disableCache?: boolean;
}

import { LRUCache } from './lru';
export { LRUCache };

const MAX_RESOURCE_CACHE = 1000;
const MAX_BUNDLE_CACHE = 500;
// Source bytes are a conservative retention proxy, not a JS heap measurement.
const MAX_CACHED_SOURCE_BYTES = 32 * 1024 * 1024;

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

const resourceCache = new LRUCache<{ source: string; resource: FluentResource }>(MAX_RESOURCE_CACHE, MAX_CACHED_SOURCE_BYTES);
const bundleCache = new LRUCache<{
  source: string | readonly string[];
  bundle: FluentBundle;
}>(MAX_BUNDLE_CACHE, MAX_CACHED_SOURCE_BYTES);

interface CachedBundle {
  source: string | readonly string[];
  bundle: FluentBundle;
  sourceBytes: number;
}

/**
 * The function table owns its cached bundles weakly, while one shared LRU
 * index enforces a global limit across all live tables. The index must not
 * keep a table's cache alive: custom functions can capture request data.
 */
interface FunctionCacheBucket {
  id: number;
  entries: Map<string, CachedBundle>;
}

let functionBundleCaches = new WeakMap<object, FunctionCacheBucket>();
const functionCacheIndex = new Map<string, { bucket: WeakRef<FunctionCacheBucket>; sourceBytes: number }>();
let functionCacheBytes = 0;
let nextBucketIdentity = 0;

const functionIdentities = new WeakMap<FluentFunction, number>();
let nextFunctionIdentity = 0;

function getFunctionSignature(
  functions: Record<string, FluentFunction>
): string | undefined {
  const entries: [string, number][] = [];
  const names = Object.keys(functions);
  if (names.length > 64) return undefined;
  let keyLength = 0;
  for (const name of names.sort()) {
    keyLength += name.length;
    if (keyLength > 4096) return undefined;
    const fn = functions[name];
    if (typeof fn !== 'function') return undefined;
    let identity = functionIdentities.get(fn);
    if (identity === undefined) {
      identity = ++nextFunctionIdentity;
      functionIdentities.set(fn, identity);
    }
    entries.push([name, identity]);
  }
  const signature = JSON.stringify(entries);
  return signature.length <= 4096 ? signature : undefined;
}

function getFunctionBundleCache(functions: object): FunctionCacheBucket {
  let bucket = functionBundleCaches.get(functions);
  if (!bucket) {
    bucket = { id: ++nextBucketIdentity, entries: new Map() };
    functionBundleCaches.set(functions, bucket);
  }
  return bucket;
}

function touchFunctionCache(bucket: FunctionCacheBucket, key: string, sourceBytes: number): void {
  // The global index retains only a weak bucket reference and a byte charge.
  // Replacing a colliding source or touching an existing hit must not double
  // charge the key. Dead weak entries may be charged until evicted or cleared.
  const previous = functionCacheIndex.get(key);
  if (previous) functionCacheBytes -= previous.sourceBytes;
  functionCacheIndex.delete(key);
  functionCacheIndex.set(key, { bucket: new WeakRef(bucket), sourceBytes });
  functionCacheBytes += sourceBytes;
  while (functionCacheIndex.size > MAX_BUNDLE_CACHE ||
         functionCacheBytes > MAX_CACHED_SOURCE_BYTES) {
    const oldest = functionCacheIndex.keys().next().value;
    if (oldest === undefined) break;
    const entry = functionCacheIndex.get(oldest)!;
    entry.bucket.deref()?.entries.delete(oldest);
    functionCacheBytes -= entry.sourceBytes;
    functionCacheIndex.delete(oldest);
  }
}

function normalizeSource(raw: string | readonly string[]): string | readonly string[] {
  if (typeof raw === 'string') return stripCatalogBom(raw);
  if (!Array.isArray(raw)) {
    throw new TypeError('[next-fluent] Bundle sources must be FTL text or arrays of FTL strings.');
  }
  if (raw.length > MAX_FTL_RESOURCES) throw new RangeError('[next-fluent] FTL catalog exceeds the 512-resource limit.');
  const sources: string[] = [];
  for (let index = 0; index < raw.length; index++) {
    // Read each own data property exactly once, without caller array methods,
    // inherited entries, getters or an overridden Symbol.species.
    const descriptor = Object.getOwnPropertyDescriptor(raw, index);
    if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'string') {
      throw new TypeError('[next-fluent] Bundle source arrays must contain only own FTL source strings.');
    }
    sources.push(stripCatalogBom(descriptor.value));
  }
  return sources;
}

function sameSource(a: string | readonly string[], b: string | readonly string[]): boolean {
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

// @fluent/bundle 0.19.1 stores numeric literals as binary64 plus precision,
// unlike the source-preserving CLI parser. Validate the parsed domain and
// guard selection (including nested/term/custom function selectors) without
// adding the full reference parser to browser bundles.
type RuntimePattern = NonNullable<FluentResource['body'][number]['value']>;
type RuntimeExpression = Exclude<Extract<RuntimePattern, unknown[]>[number], string>;

function safeSelectorNumber(value: unknown): boolean {
  if (typeof value !== 'number' || !Number.isFinite(value) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value))) return false;
  // The shortest round-trip spelling can use scientific notation; count
  // the expanded fraction without allocating the expanded decimal.
  const [mantissa, exponent = '0'] = String(value).split('e');
  return Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent)) <= 19;
}

const guardSelector: FluentFunction = ([value]) => {
  if (value instanceof FluentNumber &&
      (!safeSelectorNumber(value.valueOf()) ||
       (value.opts.minimumFractionDigits ?? 0) > 19 ||
       (value.opts.maximumFractionDigits ?? 0) > 19)) {
    throw new RangeError('[next-fluent] Unsafe numeric select argument.');
  }
  return value;
};

// Missing term parameters are allowed as selectors, but not as
// interpolated values or as inputs to arbitrary callbacks. In raw preview
// mode report the error and keep the original placeholder spelling.
class RequiredFluentValue extends FluentNone {
  toString(scope: Parameters<FluentNone['toString']>[0]): string {
    scope.reportError(new ReferenceError('Missing Fluent interpolation value'));
    return super.toString(scope);
  }
}
const guardValue: FluentFunction = ([value]) =>
  value instanceof FluentNone ? new RequiredFluentValue(value.value) : value;

function guardFunction(fn: FluentFunction): FluentFunction {
  return (positional, named) => {
    if (positional.some(value => value instanceof FluentNone) ||
        Object.values(named).some(value => value instanceof FluentNone)) {
      throw new ReferenceError('Unresolved Fluent function argument');
    }
    const result = fn(positional, named);
    if (result instanceof FluentNone ||
        (typeof result !== 'string' && !(result instanceof FluentType))) {
      throw new TypeError('Fluent function did not return a valid value');
    }
    return result;
  };
}

function validatedResource(source: string): FluentResource {
  checkFtlDepth(source);
  const resource = new FluentResource(source);
  const pending: RuntimeExpression[] = [];
  const pushPattern = (pattern: RuntimePattern | null) => {
    if (Array.isArray(pattern)) {
      for (let i = 0; i < pattern.length; i++) {
        const element = pattern[i];
        if (typeof element === 'string') continue;
        pending.push(element);
        if (element.type === 'var') {
          pattern[i] = { type: 'func', name: VALUE_GUARD, args: [element] };
        }
      }
    }
  };
  for (const entry of resource.body) {
    pushPattern(entry.value);
    for (const pattern of Object.values(entry.attributes)) pushPattern(pattern);
  }
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (node.type === 'num') {
      if (!safeSelectorNumber(node.value) || node.precision > 19) {
        throw new RangeError('[next-fluent] Unsafe numeric FTL literal. Run next-fluent check.');
      }
    } else if (node.type === 'select') {
      const keys = new Set<string>();
      for (const variant of node.variants) {
        const key = variant.key.type + ':' + String(variant.key.value);
        if (keys.has(key)) throw new RangeError('[next-fluent] Duplicate FTL select variant. Run next-fluent check.');
        keys.add(key);
        pending.push(variant.key);
        pushPattern(variant.value);
      }
      const original = node.selector;
      pending.push(original);
      // This name cannot be authored in FTL. The resolver's regular function
      // error channel handles rejection; nonnumeric and missing term-local
      // selectors retain their native behavior.
      node.selector = { type: 'func', name: SELECT_GUARD, args: [original] };
    } else if (node.type === 'func' || node.type === 'term') {
      if (node.args.length > 64) throw new RangeError('[next-fluent] FTL call exceeds the 64-argument limit.');
      const names = new Set<string>();
      for (const arg of node.args) {
        if (arg.type === 'narg') {
          if (names.has(arg.name)) throw new RangeError('[next-fluent] Duplicate FTL named argument.');
          names.add(arg.name);
          pending.push(arg.value);
        } else {
          if (names.size > 0) throw new RangeError('[next-fluent] Positional FTL arguments must precede named arguments.');
          pending.push(arg);
        }
      }
    }
  }
  return resource;
}

/** Freeze the parser-owned AST once, after all validation/guard rewrites. */
function freezeCachedResource(resource: FluentResource): void {
  const pending: object[] = [resource];
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (Object.isFrozen(node)) continue;
    for (const child of Object.values(node as Record<string, unknown>)) {
      if (child !== null && typeof child === 'object') pending.push(child);
    }
    Object.freeze(node);
  }
}

export function getOrCreateResource(source: string): FluentResource {
  const normalized = stripCatalogBom(source);
  const sourceBytes = resourceBytes(normalized);
  const hash = `${normalized.length}:${fnv1a32(normalized)}`;
  const cached = resourceCache.get(hash);
  if (cached?.source === normalized) return cached.resource;
  const res = validatedResource(normalized);
  freezeCachedResource(res);
  resourceCache.set(hash, { source: normalized, resource: res }, sourceBytes);
  return res;
}

export function getCachedFluentBundle(
  locale: string,
  rawSource: string | readonly string[],
  options: CreateFluentBundleOptions = {}
): FluentBundle {
  // A byte-order mark is stripped before hashing so both spellings of the same
  // catalog share one cache entry, and so the first entry survives the parser.
  const canonicalLocale = canonicalizeLocale(locale);
  if (!canonicalLocale) throw new Error('[next-fluent] Invalid Fluent bundle locale.');
  const ftlSource = normalizeSource(rawSource);
  const sourceBytes = checkSourceEnvelope(ftlSource);
  const useIsolating = options.useIsolating ?? true;
  const timeZone = options.timeZone;
  if (timeZone !== undefined && typeof timeZone !== 'string') {
    throw new TypeError('[next-fluent] Bundle timeZone must be a string.');
  }
  if (timeZone !== undefined && !isBoundedTimeZone(timeZone)) {
    throw new RangeError('[next-fluent] Bundle timeZone must be a nonempty ASCII identifier of at most 128 bytes.');
  }
  // Snapshot the function table once: its object identity can stay stable while
  // callers replace entries, so cache identity must include each current value.
  const functionTable = options.functions;
  const disableCache = options.disableCache;
  const customFunctions = functionTable ? { ...functionTable } : undefined;
  const hasCustomFunctions = customFunctions && Object.keys(customFunctions).length > 0;
  const functionSignature = hasCustomFunctions ? getFunctionSignature(customFunctions) : '';

  const sourceHash = computeSourceHash(ftlSource);
  const cacheEnabled = !disableCache && functionSignature !== undefined;
  const bucket = cacheEnabled && hasCustomFunctions && functionTable
    ? getFunctionBundleCache(functionTable)
    : undefined;
  const cacheKey = JSON.stringify([bucket?.id ?? 0, canonicalLocale, useIsolating,
    functionSignature ?? 'uncacheable', timeZone, sourceHash]);
  const cached = !cacheEnabled
    ? undefined
    : bucket ? bucket.entries.get(cacheKey) : bundleCache.get(cacheKey);
  if (cached && sameSource(cached.source, ftlSource)) {
    if (bucket) touchFunctionCache(bucket, cacheKey, sourceBytes);
    return cached.bundle;
  }

  const defaultFunctions = createDefaultFunctions(canonicalLocale, timeZone);
  const functions: Record<string, FluentFunction> = {};
  Object.setPrototypeOf(functions, null);
  for (const [name, fn] of Object.entries({ ...defaultFunctions, ...customFunctions })) {
    functions[name] = guardFunction(fn);
  }
  functions[SELECT_GUARD] = guardSelector;
  functions[VALUE_GUARD] = guardValue;
  const bundle = new ScopedFluentBundle(canonicalLocale, { useIsolating, functions });
  // Upstream spreads functions into a regular object. Inherited properties
  // are not registered functions.
  Object.setPrototypeOf(bundle._functions, null);

  const sources = Array.isArray(ftlSource) ? ftlSource : [ftlSource];
  for (const src of sources) {
    if (!src || typeof src !== 'string') continue;
    const resource = disableCache
      ? validatedResource(src)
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

  if (!disableCache) bundle.sealSharedCatalog();

  if (cacheEnabled) {
    const entry = { source: ftlSource, bundle, sourceBytes };
    if (bucket) {
      bucket.entries.set(cacheKey, entry);
      touchFunctionCache(bucket, cacheKey, sourceBytes);
    } else {
      bundleCache.set(cacheKey, entry, sourceBytes);
    }
  }

  return bundle;
}

export function clearBundleCache(): void {
  // Drop the weak ownership map itself, not just its lookup generation.
  // Live function tables must not retain old bundles after a clear.
  functionBundleCaches = new WeakMap();
  functionCacheIndex.clear();
  functionCacheBytes = 0;
  resourceCache.clear();
  bundleCache.clear();
}

export function getBundleCacheStats(): { resourceCount: number; bundleCount: number } {
  return {
    resourceCount: resourceCache.size,
    bundleCount: bundleCache.size,
  };
}

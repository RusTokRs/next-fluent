import { FluentResource, FluentNumber, FluentNone, FluentType } from "@fluent/bundle";
import { createDefaultFunctions } from "./functions.js";
import { ScopedFluentBundle, SELECT_GUARD, VALUE_GUARD } from "./fluent-resolver.js";
import { stripCatalogBom } from "./catalog.js";
import { checkFtlDepth, checkSourceEnvelope, MAX_FTL_RESOURCES, resourceBytes } from "./catalog-limits.js";
import { canonicalizeLocale } from "./utils.js";
import { isBoundedTimeZone } from "./temporal.js";
import { LRUCache } from "./lru.js";
const MAX_RESOURCE_CACHE = 1e3;
const MAX_BUNDLE_CACHE = 500;
const MAX_CACHED_SOURCE_BYTES = 32 * 1024 * 1024;
function fnv1a32(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
function computeSourceHash(source) {
  if (typeof source === "string") {
    return `${source.length}:${fnv1a32(source)}`;
  }
  let totalLen = 0;
  let combinedHash = 2166136261;
  for (const item of source) {
    if (!item) continue;
    totalLen += item.length;
    for (let i = 0; i < item.length; i++) {
      combinedHash ^= item.charCodeAt(i);
      combinedHash = Math.imul(combinedHash, 16777619);
    }
    combinedHash ^= 31;
    combinedHash = Math.imul(combinedHash, 16777619);
  }
  return `${source.length}:${totalLen}:${(combinedHash >>> 0).toString(16).padStart(8, "0")}`;
}
const resourceCache = new LRUCache(MAX_RESOURCE_CACHE, MAX_CACHED_SOURCE_BYTES);
const bundleCache = new LRUCache(MAX_BUNDLE_CACHE, MAX_CACHED_SOURCE_BYTES);
let functionBundleCaches = /* @__PURE__ */ new WeakMap();
const functionCacheIndex = /* @__PURE__ */ new Map();
let functionCacheBytes = 0;
let nextBucketIdentity = 0;
const functionIdentities = /* @__PURE__ */ new WeakMap();
let nextFunctionIdentity = 0;
function getFunctionSignature(functions) {
  const entries = [];
  const names = Object.keys(functions);
  if (names.length > 64) return void 0;
  let keyLength = 0;
  for (const name of names.sort()) {
    keyLength += name.length;
    if (keyLength > 4096) return void 0;
    const fn = functions[name];
    if (typeof fn !== "function") return void 0;
    let identity = functionIdentities.get(fn);
    if (identity === void 0) {
      identity = ++nextFunctionIdentity;
      functionIdentities.set(fn, identity);
    }
    entries.push([name, identity]);
  }
  const signature = JSON.stringify(entries);
  return signature.length <= 4096 ? signature : void 0;
}
function getFunctionBundleCache(functions) {
  let bucket = functionBundleCaches.get(functions);
  if (!bucket) {
    bucket = { id: ++nextBucketIdentity, entries: /* @__PURE__ */ new Map() };
    functionBundleCaches.set(functions, bucket);
  }
  return bucket;
}
function touchFunctionCache(bucket, key, sourceBytes) {
  const previous = functionCacheIndex.get(key);
  if (previous) functionCacheBytes -= previous.sourceBytes;
  functionCacheIndex.delete(key);
  functionCacheIndex.set(key, { bucket: new WeakRef(bucket), sourceBytes });
  functionCacheBytes += sourceBytes;
  while (functionCacheIndex.size > MAX_BUNDLE_CACHE || functionCacheBytes > MAX_CACHED_SOURCE_BYTES) {
    const oldest = functionCacheIndex.keys().next().value;
    if (oldest === void 0) break;
    const entry = functionCacheIndex.get(oldest);
    entry.bucket.deref()?.entries.delete(oldest);
    functionCacheBytes -= entry.sourceBytes;
    functionCacheIndex.delete(oldest);
  }
}
function normalizeSource(raw) {
  if (typeof raw === "string") return stripCatalogBom(raw);
  if (!Array.isArray(raw)) {
    throw new TypeError("[next-fluent] Bundle sources must be FTL text or arrays of FTL strings.");
  }
  if (raw.length > MAX_FTL_RESOURCES) throw new RangeError("[next-fluent] FTL catalog exceeds the 512-resource limit.");
  const sources = [];
  for (let index = 0; index < raw.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, index);
    if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "string") {
      throw new TypeError("[next-fluent] Bundle source arrays must contain only own FTL source strings.");
    }
    sources.push(stripCatalogBom(descriptor.value));
  }
  return sources;
}
function sameSource(a, b) {
  if (typeof a === "string" || typeof b === "string") return a === b;
  return a.length === b.length && a.every((item, index) => item === b[index]);
}
function safeSelectorNumber(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || Number.isInteger(value) && !Number.isSafeInteger(value)) return false;
  const [mantissa, exponent = "0"] = String(value).split("e");
  return Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent)) <= 19;
}
const guardSelector = ([value]) => {
  if (value instanceof FluentNumber && (!safeSelectorNumber(value.valueOf()) || (value.opts.minimumFractionDigits ?? 0) > 19 || (value.opts.maximumFractionDigits ?? 0) > 19)) {
    throw new RangeError("[next-fluent] Unsafe numeric select argument.");
  }
  return value;
};
class RequiredFluentValue extends FluentNone {
  toString(scope) {
    scope.reportError(new ReferenceError("Missing Fluent interpolation value"));
    return super.toString(scope);
  }
}
const guardValue = ([value]) => value instanceof FluentNone ? new RequiredFluentValue(value.value) : value;
function guardFunction(fn) {
  return (positional, named) => {
    if (positional.some((value) => value instanceof FluentNone) || Object.values(named).some((value) => value instanceof FluentNone)) {
      throw new ReferenceError("Unresolved Fluent function argument");
    }
    const result = fn(positional, named);
    if (result instanceof FluentNone || typeof result !== "string" && !(result instanceof FluentType)) {
      throw new TypeError("Fluent function did not return a valid value");
    }
    return result;
  };
}
function validatedResource(source) {
  checkFtlDepth(source);
  const resource = new FluentResource(source);
  const pending = [];
  const pushPattern = (pattern) => {
    if (Array.isArray(pattern)) {
      for (let i = 0; i < pattern.length; i++) {
        const element = pattern[i];
        if (typeof element === "string") continue;
        pending.push(element);
        if (element.type === "var") {
          pattern[i] = { type: "func", name: VALUE_GUARD, args: [element] };
        }
      }
    }
  };
  for (const entry of resource.body) {
    pushPattern(entry.value);
    for (const pattern of Object.values(entry.attributes)) pushPattern(pattern);
  }
  while (pending.length > 0) {
    const node = pending.pop();
    if (node.type === "num") {
      if (!safeSelectorNumber(node.value) || node.precision > 19) {
        throw new RangeError("[next-fluent] Unsafe numeric FTL literal. Run next-fluent check.");
      }
    } else if (node.type === "select") {
      const keys = /* @__PURE__ */ new Set();
      for (const variant of node.variants) {
        const key = variant.key.type + ":" + String(variant.key.value);
        if (keys.has(key)) throw new RangeError("[next-fluent] Duplicate FTL select variant. Run next-fluent check.");
        keys.add(key);
        pending.push(variant.key);
        pushPattern(variant.value);
      }
      const original = node.selector;
      pending.push(original);
      node.selector = { type: "func", name: SELECT_GUARD, args: [original] };
    } else if (node.type === "func" || node.type === "term") {
      if (node.args.length > 64) throw new RangeError("[next-fluent] FTL call exceeds the 64-argument limit.");
      const names = /* @__PURE__ */ new Set();
      for (const arg of node.args) {
        if (arg.type === "narg") {
          if (names.has(arg.name)) throw new RangeError("[next-fluent] Duplicate FTL named argument.");
          names.add(arg.name);
          pending.push(arg.value);
        } else {
          if (names.size > 0) throw new RangeError("[next-fluent] Positional FTL arguments must precede named arguments.");
          pending.push(arg);
        }
      }
    }
  }
  return resource;
}
function freezeCachedResource(resource) {
  const pending = [resource];
  while (pending.length > 0) {
    const node = pending.pop();
    if (Object.isFrozen(node)) continue;
    for (const child of Object.values(node)) {
      if (child !== null && typeof child === "object") pending.push(child);
    }
    Object.freeze(node);
  }
}
function getOrCreateResource(source) {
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
function getCachedFluentBundle(locale, rawSource, options = {}) {
  const canonicalLocale = canonicalizeLocale(locale);
  if (!canonicalLocale) throw new Error("[next-fluent] Invalid Fluent bundle locale.");
  const ftlSource = normalizeSource(rawSource);
  const sourceBytes = checkSourceEnvelope(ftlSource);
  const useIsolating = options.useIsolating ?? true;
  const timeZone = options.timeZone;
  if (timeZone !== void 0 && typeof timeZone !== "string") {
    throw new TypeError("[next-fluent] Bundle timeZone must be a string.");
  }
  if (timeZone !== void 0 && !isBoundedTimeZone(timeZone)) {
    throw new RangeError("[next-fluent] Bundle timeZone must be a nonempty ASCII identifier of at most 128 bytes.");
  }
  const functionTable = options.functions;
  const disableCache = options.disableCache;
  const customFunctions = functionTable ? { ...functionTable } : void 0;
  const hasCustomFunctions = customFunctions && Object.keys(customFunctions).length > 0;
  const functionSignature = hasCustomFunctions ? getFunctionSignature(customFunctions) : "";
  const sourceHash = computeSourceHash(ftlSource);
  const cacheEnabled = !disableCache && functionSignature !== void 0;
  const bucket = cacheEnabled && hasCustomFunctions && functionTable ? getFunctionBundleCache(functionTable) : void 0;
  const cacheKey = JSON.stringify([
    bucket?.id ?? 0,
    canonicalLocale,
    useIsolating,
    functionSignature ?? "uncacheable",
    timeZone,
    sourceHash
  ]);
  const cached = !cacheEnabled ? void 0 : bucket ? bucket.entries.get(cacheKey) : bundleCache.get(cacheKey);
  if (cached && sameSource(cached.source, ftlSource)) {
    if (bucket) touchFunctionCache(bucket, cacheKey, sourceBytes);
    return cached.bundle;
  }
  const defaultFunctions = createDefaultFunctions(canonicalLocale, timeZone);
  const functions = {};
  Object.setPrototypeOf(functions, null);
  for (const [name, fn] of Object.entries({ ...defaultFunctions, ...customFunctions })) {
    functions[name] = guardFunction(fn);
  }
  functions[SELECT_GUARD] = guardSelector;
  functions[VALUE_GUARD] = guardValue;
  const bundle = new ScopedFluentBundle(canonicalLocale, { useIsolating, functions });
  Object.setPrototypeOf(bundle._functions, null);
  const sources = Array.isArray(ftlSource) ? ftlSource : [ftlSource];
  for (const src of sources) {
    if (!src || typeof src !== "string") continue;
    const resource = disableCache ? validatedResource(src) : getOrCreateResource(src);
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
function clearBundleCache() {
  functionBundleCaches = /* @__PURE__ */ new WeakMap();
  functionCacheIndex.clear();
  functionCacheBytes = 0;
  resourceCache.clear();
  bundleCache.clear();
}
function getBundleCacheStats() {
  return {
    resourceCount: resourceCache.size,
    bundleCount: bundleCache.size
  };
}
export {
  LRUCache,
  clearBundleCache,
  computeSourceHash,
  getBundleCacheStats,
  getCachedFluentBundle,
  getOrCreateResource
};

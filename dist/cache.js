import { FluentBundle, FluentResource } from "@fluent/bundle";
import { createDefaultFunctions } from "./functions.js";
import { stripCatalogBom } from "./catalog.js";
import { canonicalizeLocale } from "./utils.js";
import { LRUCache } from "./lru.js";
const MAX_RESOURCE_CACHE = 1e3;
const MAX_BUNDLE_CACHE = 500;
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
const resourceCache = new LRUCache(MAX_RESOURCE_CACHE);
const bundleCache = new LRUCache(MAX_BUNDLE_CACHE);
let functionBundleCaches = /* @__PURE__ */ new WeakMap();
const functionCacheIndex = /* @__PURE__ */ new Map();
let nextBucketIdentity = 0;
const functionIdentities = /* @__PURE__ */ new WeakMap();
let nextFunctionIdentity = 0;
function getFunctionSignature(functions) {
  const entries = [];
  for (const name of Object.keys(functions).sort()) {
    const fn = functions[name];
    if (typeof fn !== "function") return void 0;
    let identity = functionIdentities.get(fn);
    if (identity === void 0) {
      identity = ++nextFunctionIdentity;
      functionIdentities.set(fn, identity);
    }
    entries.push([name, identity]);
  }
  return JSON.stringify(entries);
}
function getFunctionBundleCache(functions) {
  let bucket = functionBundleCaches.get(functions);
  if (!bucket) {
    bucket = { id: ++nextBucketIdentity, entries: /* @__PURE__ */ new Map() };
    functionBundleCaches.set(functions, bucket);
  }
  return bucket;
}
function touchFunctionCache(bucket, key) {
  functionCacheIndex.delete(key);
  functionCacheIndex.set(key, new WeakRef(bucket));
  if (functionCacheIndex.size > MAX_BUNDLE_CACHE) {
    const oldest = functionCacheIndex.keys().next().value;
    if (oldest !== void 0) {
      functionCacheIndex.get(oldest)?.deref()?.entries.delete(oldest);
      functionCacheIndex.delete(oldest);
    }
  }
}
function normalizeSource(raw) {
  if (typeof raw === "string") return stripCatalogBom(raw);
  if (!Array.isArray(raw)) {
    throw new TypeError("[next-fluent] Bundle sources must be FTL text or arrays of FTL strings.");
  }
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
function getOrCreateResource(source) {
  const normalized = stripCatalogBom(source);
  const hash = `${normalized.length}:${fnv1a32(normalized)}`;
  const cached = resourceCache.get(hash);
  if (cached?.source === normalized) return cached.resource;
  const res = new FluentResource(normalized);
  resourceCache.set(hash, { source: normalized, resource: res });
  return res;
}
function getCachedFluentBundle(locale, rawSource, options = {}) {
  const canonicalLocale = canonicalizeLocale(locale);
  if (!canonicalLocale) throw new Error("[next-fluent] Invalid Fluent bundle locale.");
  const ftlSource = normalizeSource(rawSource);
  const useIsolating = options.useIsolating ?? true;
  const timeZone = options.timeZone;
  if (timeZone !== void 0 && typeof timeZone !== "string") {
    throw new TypeError("[next-fluent] Bundle timeZone must be a string.");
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
    if (bucket) touchFunctionCache(bucket, cacheKey);
    return cached.bundle;
  }
  const defaultFunctions = createDefaultFunctions(canonicalLocale, timeZone);
  const bundle = new FluentBundle(canonicalLocale, {
    useIsolating,
    functions: {
      ...defaultFunctions,
      ...customFunctions
    }
  });
  const sources = Array.isArray(ftlSource) ? ftlSource : [ftlSource];
  for (const src of sources) {
    if (!src || typeof src !== "string") continue;
    const resource = disableCache ? new FluentResource(src) : getOrCreateResource(src);
    bundle.addResource(resource, { allowOverrides: true });
  }
  if (cacheEnabled) {
    const entry = { source: ftlSource, bundle };
    if (bucket) {
      bucket.entries.set(cacheKey, entry);
      touchFunctionCache(bucket, cacheKey);
    } else {
      bundleCache.set(cacheKey, entry);
    }
  }
  return bundle;
}
function clearBundleCache() {
  functionBundleCaches = /* @__PURE__ */ new WeakMap();
  functionCacheIndex.clear();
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

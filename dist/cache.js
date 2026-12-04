import { FluentBundle, FluentResource } from "@fluent/bundle";
import { createDefaultFunctions } from "./functions.js";
import { stripCatalogBom } from "./catalog.js";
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
const functionBundleCaches = /* @__PURE__ */ new WeakMap();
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
let cacheGeneration = 0;
function getFunctionBundleCache(functions) {
  let cache = functionBundleCaches.get(functions);
  if (!cache) {
    cache = new LRUCache(MAX_BUNDLE_CACHE);
    functionBundleCaches.set(functions, cache);
  }
  return cache;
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
  const ftlSource = typeof rawSource === "string" ? stripCatalogBom(rawSource) : rawSource.map(stripCatalogBom);
  const useIsolating = options.useIsolating ?? true;
  const customFunctions = options.functions ? { ...options.functions } : void 0;
  const hasCustomFunctions = customFunctions && Object.keys(customFunctions).length > 0;
  const functionSignature = hasCustomFunctions ? getFunctionSignature(customFunctions) : "";
  const sourceHash = computeSourceHash(ftlSource);
  const cacheKey = `${locale}:iso=${useIsolating}:gen=${cacheGeneration}:fn=${functionSignature ?? "uncacheable"}:${sourceHash}`;
  const cache = options.disableCache || hasCustomFunctions && functionSignature === void 0 ? void 0 : hasCustomFunctions ? getFunctionBundleCache(options.functions) : bundleCache;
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
      ...customFunctions
    }
  });
  const sources = Array.isArray(ftlSource) ? ftlSource : [ftlSource];
  for (const src of sources) {
    if (!src || typeof src !== "string") continue;
    const resource = options.disableCache ? new FluentResource(src) : getOrCreateResource(src);
    bundle.addResource(resource, { allowOverrides: true });
  }
  if (cache) {
    cache.set(cacheKey, {
      source: typeof ftlSource === "string" ? ftlSource : [...ftlSource],
      bundle
    });
  }
  return bundle;
}
function clearBundleCache() {
  cacheGeneration++;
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

# Engineering audit V37 — 2026-12-04

## Finding

### V37-01 — P2: Replacing a custom Fluent function on a reused object returned a stale cached bundle

The custom-function cache used a WeakMap keyed by the functions object and a per-object LRU key containing only locale, isolation mode, cache generation, and catalog source. If an application kept the same functions object but replaced one of its entries, the cache returned the old FluentBundle. The new function was silently ignored until the caller created a new object or cleared the cache. This is inconsistent with the mutable Record type exposed by CreateFluentBundleOptions and with the cache's documented promise to preserve current custom function behavior.

Fix: take one shallow snapshot of the custom function table per bundle lookup and include a deterministic signature of sorted function names and weakly assigned function identities in the cache key. The cache remains bounded and keyed by the original object identity, while entry replacement, addition, or removal selects a new bundle. If a runtime-invalid non-function entry is supplied, custom-function caching is bypassed rather than passing it to WeakMap identity tracking.

Regression coverage: reuse one functions object, verify an unchanged table returns the same bundle, replace a function value without replacing the object, and verify a new bundle is created and then reused for the new signature.

## Verification status

- Updated src/cache.ts, generated dist/cache.js, and the bundle cache regression suite.
- No local build, tests, typecheck, or lint commands were run; the repository owner runs local tests.
- GitHub Actions will run the full matrix after this commit. Do not mark this pass closed until build, check-dist, tests, and Next integration are green.

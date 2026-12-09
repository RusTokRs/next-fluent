# Engineering audit V121 — 2026-12-08

## Findings and fixes

- **V121-01 (P1, mutable request-config catalog cache):** React request memoization cached the exact object returned by the application loader. `getMessages()` and `getRequestConfigSnapshot()` exposed its mutable catalog arrays/JSON objects, and a loader retaining the original reference could mutate messages after the first lookup. Snapshot catalogs when the loader resolves and clone them again for each `loadConfig()` consumer, preserving the public FTL-array/JSON shape.
- **V121-02 (P1, shared mutable Intl format presets):** `loadConfig()` stored `formats` by reference in the request store and `getFormats()` returned that same object. A caller or sibling component could silently change named date/number/list presets for the rest of the render. Copy every named preset and its Intl option record on ingress and return defensive copies from `getFormats()` and `getRequestConfigSnapshot()`.
- **V121-03 (P2, mutable request-config Fluent function table):** a request-config loader could retain and mutate the functions object after the first translation. The same React-cached config result was reused, so later translations could change behavior mid-render. Snapshot the table once per request-config cache key and freeze that private table; keep the same function-table identity across consumers so the bounded bundle cache remains effective.
- **V121-04 (P2, mutable per-call Fluent function table):** global and instance `getTranslations()` await locale resolution after receiving caller-owned options. The previous option snapshot omitted `functions`, so a caller could replace a function while locale detection was pending and change the translator built for that already-started call. Snapshot the function map at the public async boundary and preserve that snapshot's identity through nested option snapshots.

## Regression coverage

- Mutate the loader-owned formats object, a returned request snapshot and a value returned by `getFormats()`; verify snapshots, later reads and a named date formatter retain the original preset.
- Mutate an FTL source array and a nested JSON catalog from both loader and consumer references; verify later translators still use the invocation-time messages.
- Mutate a loader-owned custom function table after snapshotting; verify the private copy retains the original function and repeated snapshots preserve its identity for the bounded bundle cache.
- Mutate a per-call `getTranslations({ functions })` table while locale detection is pending; verify the translator uses the function present when the call began.

## Verification

- No local tests were run at the owner's request.
- V120 CI was queued when this pass began; the dependency security audit was in progress. V120's generated distribution artifact and complete CI result remain pending.
- V121 source and regression tests are committed. The generated `dist/` output must be produced by CI and synchronized before the dist freshness gate can pass.


## CI follow-up

The V120 CI run exposed three ESLint errors in the new translation-options helper (an inferred `any[]` return and two unnecessary assertions). Those are corrected in the V121 follow-up; no lint rule or CI gate was weakened.


A follow-up CI run then confirmed the V120 lint errors were gone and the V121 source build passed on Node 22 / Next 15 / Windows. ESLint identified two remaining unsafe-array/prototype flows in the new snapshot helper; those are now corrected without suppressions. The latest full CI rerun is pending.


## Test-harness correction

The repository's Node unit-test harness installs Next's request AsyncLocalStorage but does not install React's Server Component cache dispatcher. Consequently, `cache()` intentionally returns fresh request-store objects in these unit tests. Tests that asserted React request memoization or a shared request store were invalid outside a real RSC render. Replaced those tests with direct tests of the snapshot/resolver helpers and retained the real API-level test for per-call function snapshots before locale awaits. The Next consumer build remains the integration boundary for actual Next request rendering.

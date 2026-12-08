# Engineering audit V122 — 2026-12-08

## Scope

Reviewed the current `main` request-config, server formatter, instance factory, namespace-loading and Next.js integration paths against `AGENTS.md`, the V121 snapshot contract, and the latest GitHub Actions run.

## Findings and fixes

- **V122-01 (P2, instance `getMessages()` leaked loader-owned catalogs):** `createI18n().getMessages()` returned the exact array or JSON object produced by `loadMessages`. A caller could mutate that return value and thereby change the loader's retained source, affecting later `forLocale()` translations. Validate the returned source and return a shape-preserving defensive snapshot.
- **V122-02 (P2, request snapshot namespace race):** `getRequestConfigSnapshot(undefined, namespaceArray)` awaited `getLocale()` before normalizing the namespace selection. A caller could mutate the array while locale detection was pending and cause the loader to receive a different selection from the one supplied at call time. Normalize and freeze the namespace before the first await.
- **V122-03 (P2, formatter time-zone race):** global and instance `getFormatter()` read `options.timeZone` after asynchronous locale/config work. Capture the locale and time-zone values at the public API boundary so mutation after invocation cannot change the in-flight call.
- **V122-04 (P1, stale Next integration expectations):** the existing integration fixture expected mutations of public `getRequestConfigSnapshot()` catalog and custom Fluent function snapshots to change subsequent translations. That contradicted V121's deliberate private-snapshot isolation: catalogs are returned as independent copies, while the private function table is frozen and retains stable identity for bundle caching. Update the integration contract to assert both isolation guarantees and separately retain coverage that explicit per-call catalog changes invalidate the shared bundle cache.
- **V122-05 (P2, audit index omitted a V121 finding):** `ENGINEERING_AUDIT_V121.md` records V121-04, but `docs/AUDITS.md` listed only V121-01 through V121-03. Correct the index.
- **V122-06 (P1, generated distribution was stale):** the latest CI run's `check-dist` step failed because V121 source changes had not been synchronized to tracked `dist/`. Keep generated output sourced from the CI build artifact; do not hand-edit generated files.
- **V122-07 (P1, Next 16 test harness import order):** importing the factory entry in the same test file as the request-storage harness loaded `next/server` before the harness installed its AsyncLocalStorage shim. Next 16 cached its fake storage implementation at module initialization, breaking both the existing request-context tests and the new regressions. Keep factory tests in the separate namespace-loading test file so request-storage setup runs before Next internals are imported.
- **V122-08 (P2, absent optional catch-all consumed search query):** route matching represented an absent optional catch-all as an empty array, but the consumed-query list still included its name. String hrefs therefore lost a same-named query parameter even though it was not used as a path segment. Only mark non-empty route parameter values as consumed.
- **V122-09 (P1, explicit paths bypassed localized-template precedence):** `parameter()` returns `null` for static segments, but the explicit-template check compared its result with `undefined`, so every exact static path entered the shortcut. The shortcut also checked each route's internal and localized templates together, allowing an earlier internal or parameterized match to shadow a later public localized template. Recognize only actual parameterized templates and check all localized public templates before internal fallbacks.
- **V122-10 (P2, prototype property names broke route parameter lookup):** route parameter names such as `constructor` are valid, but `renderTemplate()` read from a normal object without checking ownership. A missing parameter therefore resolved to `Object.prototype.constructor` and caused a secondary TypeError instead of the documented missing-parameter error. Read route parameter values only when the params object owns the key.
- **V122-11 (P2, special named Intl formats were lost during snapshotting):** `snapshotFormatGroup()` copied user-defined format names with assignment to a plain object. An own `__proto__` format name invoked the legacy prototype setter, disappeared from the group and could change its prototype. Define own data properties so all supported named formats survive defensive snapshots.

## Regression coverage

- Mutate FTL-array and nested JSON catalogs returned by `createI18n().getMessages()`; verify both the loader-owned source and subsequent translations remain unchanged.
- Mutate a namespace array immediately after calling `getRequestConfigSnapshot()`; verify the loader receives the original normalized selection.
- Mutate the time-zone option after starting global and instance `getFormatter()`; verify both formatters use the invocation-time zone.
- Update the real Next.js integration fixture to verify public catalog isolation, the frozen custom function table used by fallback bundles, and explicit-source bundle-cache invalidation independently.
- Update the earlier V14 route-engine expectations to require unique consumed parameter names and to leave an empty optional catch-all unconsumed.
- Keep tests that import the Next middleware/factory entry out of the request-storage harness file so Next 16 captures the intended AsyncLocalStorage implementation.
- Verify optional catch-all query preservation, localized public-route precedence over internal fallbacks, safe handling of parameter names that collide with Object.prototype properties, and preservation of special named Intl format keys during request-config cloning.

## Verification

- No local tests or build commands were run, as requested by the repository owner.
- Observed CI run [48155887556](https://github.com/RusTokRs/next-fluent/actions/runs/48155887556): build, ESLint, TypeScript, generated consumer types, consumer contract, edge compatibility and coverage completed; the unit suite failed on two legacy V14 expectations that still required duplicate consumed parameter names and treated an empty optional catch-all as consumed. `check-dist` failed because tracked generated output was stale; the workflow successfully uploaded the exact generated `dist/` artifact.
- No local tests or build commands were run, as requested by the repository owner. The two stale test expectations are being corrected; a follow-up CI run will verify them. A `workflow_run` sync job is being added to copy the build artifact back to tracked `dist/` on `main` without hand-editing generated files. No test result is claimed until the updated workflow reports it.

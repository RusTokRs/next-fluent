# Engineering audit V31 — 2026-12-04

## Findings and fixes

### V31-01 — P1: The server request-config loader was deleted while its callers remained

Commit `b962ccba` removed `isRequestConfigFn`, `resolveConfigFn`, the React request-scoped `runConfigFn`, and `loadConfig` from `src/server.ts`, but left six calls to `loadConfig` in place. The checked-in `dist/server.js` still contained the previous implementation, masking the source regression until the next build.

The current CI run (HEAD `5eebe7ae`, run `47156102723`) failed in all eight matrix jobs during the build. TypeScript 7.1 reported six `TS2304: Cannot find name 'loadConfig'` errors; every later verification step was skipped.

Fix: restored the complete resolver and loader from the immediate parent of the deleting commit, preserving the newer locale/cookie validation changes. The restored path validates request-config results, canonicalizes returned locales, supports the plugin's `next-fluent/config` alias, deduplicates loader calls within a React request scope, and keeps instance-scoped loader values out of the global request store.

### V31-02 — P2: configureServerI18n retained a caller-owned mutable locale array

The function validated `config.locales` and then stored the same array in process-global state. A caller could append a locale after configuration and silently expand the server allow-list without revalidation; later requests could resolve to a locale the configuration had never accepted.

Fix: configuration now copies the supplied locale array before validation and stores a frozen snapshot. The caller's array remains mutable and independent.

### V31-03 — P2: Typed dynamic routes accepted raw template strings without parameters

`NavigationHref` included every route key as a string, including templates such as `/products/[id]`. The route engine interprets that exact string as a template, treats the literal `[id]` as the parameter value, and emits `%5Bid%5D` instead of requiring a concrete id. The object form already required `query.id`, but the string union bypassed that contract (including its `?` and `#` variants).

Fix: the string branch of `NavigationHref` now contains only routes without route parameters. Parameterized routes remain available through `RouteUrlObject`, where every parameter is required. Added negative type assertions for raw dynamic-route and query-string forms.

### V31-04 — P2: TypeScript 7.1 lint errors were hidden behind the build failure

Once the server loader was restored and the build gate passed, ESLint exposed twelve existing source errors across `middleware.ts`, `nav-url.ts`, `route-engine.ts`, and `utils.ts`: three unsafe `Object.getPrototypeOf` assignments, eight control-character regular-expression diagnostics, and one string concatenation where TypeScript 7.1 narrows an invalid string-union branch to `never`.

Fix: explicitly typed prototype values as `unknown`, added narrowly scoped and explained `no-control-regex` suppressions only on the security-validation expressions, and used `String(localePrefix)` for the invalid-configuration diagnostic. The lint rules remain enabled.

### V31-05 — P2: Typed message arguments were widened and FormattedMessage keys were not correlated

Known message argument maps were intersected with `FluentArgs`, whose string index signature allowed arbitrary extra variables. Separately, `FormattedMessageProps` intersected `{ id: Key }` with a distributive argument union, allowing the id and argument shape to be inferred from different keys. CI's generated-consumer type check exposed both defects as unused `@ts-expect-error` directives for missing and unknown `FormattedMessage` arguments.

Fix: known message keys now use their exact generated argument maps without the broad index-signature intersection. `FormattedMessageProps` distributes over each key while keeping its `id` and argument requirement in the same branch. Untyped fallback calls still accept `FluentArgs`. Added a consumer assertion for extra variables on `t()`.

## Verification status

- Added `test/audit-v31.test.mjs` for global and instance-scoped request loaders, server entry points, and immutable server locale configuration.
- Added TypeScript consumer assertions proving dynamic route templates cannot be passed as raw strings or query-string shorthands.
- The pre-fix CI failure was inspected directly: run `47156102723`, all eight jobs failed at the build step with the six missing-`loadConfig` diagnostics.
- No local test suite, typecheck, or lint command was run, per the repository owner's instruction.
- GitHub Actions run `47278469424` completed the build step; its `check-dist` gate identified ten stale generated ESM/CJS artifacts, synchronized in follow-up commit `89d79d6a`.
- GitHub Actions run `47279130921` confirmed build and dist synchronization, then exposed the twelve ESLint diagnostics documented in V31-04.
- After those lint fixes were committed as `1474dc6f`, CI completed build, dist synchronization, lint, and the main typecheck. Its generated-consumer type gate exposed the two `FormattedMessage` contract defects documented in V31-05; the public contract was tightened in commit `06200ec8`.
- The follow-up CI run `47286952217` then exposed a TypeScript 7.1 implementation-only generic narrowing error in `src/client.ts`; it is tracked and fixed in V32.
- Root `AGENTS.md` was added in commit `e1a37613` with repository architecture, TypeScript, testing, runtime-boundary, and release rules.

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

## Verification status

- Added `test/audit-v31.test.mjs` for global and instance-scoped request loaders, server entry points, and immutable server locale configuration.
- Added TypeScript consumer assertions proving dynamic route templates cannot be passed as raw strings or query-string shorthands.
- The pre-fix CI failure was inspected directly: run `47156102723`, all eight jobs failed at the build step with the six missing-`loadConfig` diagnostics.
- No local test suite, typecheck, or lint command was run, per the repository owner's instruction.
- GitHub Actions run `47278469424` successfully completed the build step in the Linux matrix jobs. Its next `check-dist` step identified ten stale generated ESM/CJS artifacts left by earlier source changes; the exact outputs from that successful build were applied to those ten files in this follow-up. A new CI run will verify the synchronized distribution and continue the remaining gates.
- No `AGENTS.md` exists at the repository root or in the recursive file tree.

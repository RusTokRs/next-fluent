# Engineering audit V57 — 2026-12-04

## Scope

Follow-up to V56 and triage of CI run [47356332840](https://github.com/RusTokRs/next-fluent/actions/runs/47356332840) on the pre-pass `main` commit `c055f52`. The initial run passed build, dist synchronization, ESLint, TypeScript, generated consumer types, and the installed-consumer contract, then exposed 12 unit-test failures. Follow-up work corrected the runtime defects, stale test contracts, Windows-only test harness issues, and generated artifacts.

## Findings

- **V57-01 (P2, usage analysis):** `readObjectNamespace()` recognized a bare `namespace` property but not the equally valid bare `locales` property. Consequently `createTranslator(bundle, { locales, namespace }, maybeNamespace)` lost the optional third namespace and `check --usage` could report the wrong keys. Recognize `locales` as a top-level object key and retain runtime precedence.
- **V57-02 (P2, navigation):** `findDomain()` normalized DNS trailing dots and ports, but `resolveLocalizedPathname()` compared the configured domain with raw `options.domain`. A current host such as `example.test.:8443` matched its configured `example.test:8443` entry but was emitted as an absolute cross-domain URL. Compare the resolved source and target domain entries.
- **V57-03 (P3, configuration diagnostics):** `isStringArray()` rejected a dense locale array as soon as one item was not a string, making the later per-locale diagnostic unreachable. Separate sparse/accessor-array rejection from per-entry locale validation so malformed values identify the offending entry without weakening validation.
- **V57-04 (P3, typegen diagnostics):** A typegen destination symlinked to an input catalog was rejected by the resolved target's `.ftl`/`.json` extension before the shared physical-path/inode guard could report the actual input-overwrite collision. Run the shared collision guard before the extension check.
- **V57-05 (P2, forwarded-host normalization):** `normalizeHostForMatching()` stripped a trailing DNS dot only when it was the final character. An authority such as `example.test.:8443` therefore failed to compare equal to `example.test:8443`; middleware could ignore the canonical forwarded host and build redirects using the dotted internal authority. Normalize the hostname portion while preserving the explicit port.

## Test-contract drift and portability

The initial CI run exposed eight assertions that still described superseded contracts rather than implementation defects:

- The Webpack hook test returned a string and expected the alias before the custom hook; Next's hook contract requires a configuration object, and the plugin applies its alias after the custom hook.
- The single-file watcher test expected an error even though V30 added supported single-file polling.
- The missing-directory watcher test expected obsolete `not a directory` wording rather than the current missing/unreadable diagnostic.
- Production middleware probes omitted the now-required `trustedHosts` allow-list.
- The URL-port test expected the old `port must be numeric` diagnostic instead of the bounded-port diagnostic.
- The prefix-map test expected language/parent fallback, contrary to exact canonical routing-locale identity introduced in V42.

Windows CI then exposed test-harness portability problems in V52–V54: raw Windows paths passed to Node's `--import` option were interpreted as URL schemes, and temporary paths could differ between short and canonical parent-directory spellings. The fixtures now use `pathToFileURL()` and compare canonical parent paths or unique output basenames. No production behavior was changed to accommodate the test harness.

## Changes

- Fix the usage analyzer's top-level `locales` property detection.
- Compare normalized source/target domain entries when deciding whether navigation must emit an absolute URL.
- Preserve sparse-array protection while allowing non-string locale entries to reach the actionable invalid-locale diagnostic.
- Check physical-path and file-identity collisions before rejecting catalog output extensions.
- Normalize forwarded DNS hostnames independently of their optional ports.
- Remove obsolete local physical-path helpers left in `catalog-io.ts` after V56 centralized them in `catalog-output.ts`.
- Update stale test expectations and Windows-specific test fixtures. No CI gate is disabled and no public export is added.
- Regenerate the affected `dist/` files from the CI build artifact and verify them with `check-dist`.
- Update `CHANGELOG.md` and register this pass in `docs/AUDITS.md`.

## Outstanding verification finding

- **V57-06 (P1, coverage gate):** All 805 unit tests pass in the full eight-cell CI matrix, but the `Verify coverage floor` step still fails in every cell. The configured floors are 97% lines, 93% branches, and 96.5% functions. The last detailed coverage table available in this CI sequence measured 93.07% lines, 90.15% branches, and 96.34% functions. This is coverage debt, not a failing behavioral test. Do not lower the thresholds to make CI green; add focused tests for the under-covered middleware, server, rich rendering, catalog output/IO, and usage paths in a dedicated pass.

## Verification

- Latest full matrix: [CI run 47362936444](https://github.com/RusTokRs/next-fluent/actions/runs/47362936444), Node 22/24 × Next 15/16 × Ubuntu/Windows.
- In all eight cells, build, `check-dist`, ESLint, TypeScript, consumer type/contract checks, edge-runtime compatibility, and the 805-test unit suite passed. The only failing step was `Verify coverage floor`.
- The generated `dist/` changes were taken from the actual CI build artifact; the subsequent `check-dist` passed.
- No tests or build were run locally in this pass, per the repository owner's instruction. CI performed the automated checks described above.

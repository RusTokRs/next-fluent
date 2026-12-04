# Engineering audit V57 — 2026-12-04

## Scope

Follow-up to V56 and triage of CI run [47356332840](https://github.com/RusTokRs/next-fluent/actions/runs/47356332840) on the pre-pass `main` commit `c055f52`. The run built the package and passed dist synchronization, ESLint, TypeScript, generated consumer types, and the installed-consumer contract, then failed 12 assertions in the unit suite on every matrix cell.

## Findings

- **V57-01 (P2, usage analysis):** `readObjectNamespace()` recognized a bare `namespace` property but not the equally valid bare `locales` property. Consequently `createTranslator(bundle, { locales, namespace }, maybeNamespace)` was treated as an explicit namespace object even though `locales` identifies the fallback-bundle options form; the optional third namespace was lost and `check --usage` could report the wrong keys. Recognize `locales` as a top-level object key and retain the runtime precedence.
- **V57-02 (P2, navigation):** `findDomain()` normalized DNS trailing dots and ports, but `resolveLocalizedPathname()` later compared the configured domain with the raw `options.domain` string. A current host such as `example.test.:8443` therefore matched its configured `example.test:8443` entry and was still emitted as an absolute cross-domain URL. Compare the resolved source and target domain entries instead.
- **V57-03 (P3, configuration diagnostics):** `isStringArray()` rejected a dense locale array as soon as one item was not a string, making the later per-locale diagnostic unreachable. Separate sparse/accessor-array rejection from per-entry locale validation so malformed values identify the offending entry without weakening validation.
- **V57-04 (P3, typegen diagnostics):** A typegen destination symlinked to an input catalog was rejected by the resolved target's `.ftl`/`.json` extension before the shared physical-path/inode guard could report the actual input-overwrite collision. Run the shared collision guard before the extension check.

## Test-contract drift

The same CI run exposed eight assertions that still described superseded contracts rather than implementation defects:

- The Webpack hook test returned a string and expected the alias to be present before the custom hook; Next's hook contract requires a configuration object, and the plugin deliberately applies its alias after the custom hook.
- The single-file watcher test expected an error even though V30 added supported single-file polling.
- The missing-directory watcher test expected the obsolete `not a directory` wording rather than the current missing/unreadable diagnostic.
- Production middleware probes omitted the now-required `trustedHosts` allow-list.
- The URL-port test expected the old `port must be numeric` diagnostic instead of the current bounded-port diagnostic.
- The prefix-map test expected language/parent fallback, contrary to the exact canonical routing-locale identity introduced in V42.

## Changes

- Fix the usage analyzer's top-level `locales` property detection.
- Compare normalized source/target domain entries when deciding whether navigation must emit an absolute URL.
- Preserve sparse-array protection while allowing non-string locale entries to reach the bounded invalid-locale diagnostic.
- Check physical-path and file-identity collisions before rejecting catalog output extensions.
- Remove obsolete local physical-path helpers left in `catalog-io.ts` after V56 centralized them in `catalog-output.ts`.
- Update the eight stale test contracts; no CI gate is disabled and no public export is added.
- Update `CHANGELOG.md` and register this pass in `docs/AUDITS.md`.

## Verification

- Observed the existing CI run: build, `check-dist`, ESLint, TypeScript, generated consumer types, and consumer contract passed; `npm test` reported 792 passing and 12 failing tests out of 804. The same test step failed on all eight matrix cells.
- No tests or build were run locally in this pass, per the repository owner's instruction. The new source changes require a fresh build and generated `dist/` synchronization before the complete CI matrix can be considered verified.

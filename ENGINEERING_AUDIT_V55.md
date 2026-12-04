# Engineering audit V55 — 2026-12-04

## Scope

Triage of the CI run for V54 and follow-up checks around formatter fallbacks, CLI diagnostics, route validation messages, and catalog watcher tests.

## Findings

- V55-01 (P1, verification): The catalog watcher now intentionally supports a single `.ftl`/`.json` file and reports unavailable targets with a shared actionable diagnostic. The older V23 tests still expected file inputs to be rejected and expected the previous error wording. Their assertions failed before calling the returned stop function, leaving referenced polling intervals alive. The entire test suite consequently remained open until GitHub Actions' 30-minute test-step timeout on every matrix cell.
- V55-02 (P2, contract drift): Several regression assertions described superseded diagnostics: pseudo output protection now reports an input-catalog collision, route parameter validation identifies both names and kinds, and locale-prefix validation explicitly says "plain object". The pseudo CLI also lacked the remediation hint expected by its directory-output scenario.
- V55-03 (P2, behavior): `createFormatter().list()` returned an empty string for every non-iterable value, discarding useful primitive values such as `123` instead of using the established string fallback. Access to a hostile `Symbol.iterator` getter could also escape the intended fallback path.

## Changes

- Update watcher regressions to cover the supported single-file mode and the current unavailable-target message. Ensure every watcher is stopped in `finally`, and use unref'd polling in tests so an assertion failure cannot keep the process alive.
- Align the locale-prefix regression with the plain-object contract and align pseudo/route assertions with the current diagnostics.
- Add an actionable pseudo CLI hint that distinguishes a different output directory from a different output file path.
- Restore a safe string fallback for non-iterable formatter-list inputs; nullish values remain empty, and both iterator-property access and fallback string conversion are guarded.
- Keep the existing route diagnostic's stable "Route parameters differ for …" prefix while retaining the names/kinds explanation.

## Verification

- Observed the V54 GitHub Actions matrix: build, `check-dist`, ESLint, TypeScript, generated consumer types, and consumer contract passed; `npm test` failed on stale assertions and then timed out because failed watcher assertions leaked polling intervals.
- Security audit for V54 passed.
- No tests or build were run locally by this agent, per the owner's instruction. A new CI run is required to verify this pass and execute the V54 transaction regressions.
# Engineering audit V59 — 2026-12-08

## Scope

Follow-up to V58 on `main` at `63dc8f50a5f4d0b9ff506aa3eaadece7adfbbd52`. Reviewed middleware URL construction, rewrite-pass signaling, the focused middleware coverage probe, and the latest completed push CI run.

## Findings and fixes

- **V59-01 (P1, routing correctness):** `requestUrl()` resolved its input against the full request URL. When a localized pathname canonicalized to `/`, callers passed an empty path (or a query-only path), which WHATWG URL resolution interpreted relative to the current pathname. A request such as `/welcome?tab=1` could therefore redirect to itself instead of the site root and loop. Resolve middleware targets against `requestOrigin.origin` while retaining the same-origin guard. Regression coverage exercises both `never` and `as-needed` modes and preserves the query string.

- **V59-02 (P2, edge security):** The rewrite-pass token used `Math.random()` when `crypto.randomUUID()` was unavailable, despite the token being the proof that a second middleware pass came from this process. A predictable token weakens the guard against a forged rewrite signal. Use `crypto.getRandomValues()` as the fallback and fail explicitly if Web Crypto is unavailable. A child-process regression removes `randomUUID` while retaining `getRandomValues`.

- **V59-03 (P2, CI coverage):** The latest main push passed build, generated-output synchronization, lint, typecheck, generated consumer types, consumer contract, unit tests, and edge-runtime checks, but failed the independent middleware branch-coverage floor at 91.35% versus 93%. Added root-path probes across `never`, `as-needed`, `always`, custom prefixes, and domain redirects, and registered them with the coverage runner. Coverage thresholds remain unchanged.

## Verification

- Tests and local build were not run, per the repository owner's instruction.
- The pre-change main CI run is the observed baseline: all steps through edge-runtime compatibility passed; the only failing gate was middleware branch coverage (91.35%).
- The source, regression tests, changelog, and audit registry are committed directly to `main`. CI-generated `dist/` synchronization and the post-change CI result are tracked as follow-up verification; no green result is claimed before those checks complete.

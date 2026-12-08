# Engineering audit V120 — 2026-12-08

## Findings and fixes

- **V120-01 (P1, request-locale race):** `getLocale()` checked the React request store before awaiting `next/headers` and `cookies`, then wrote a detected header/cookie locale without checking the store again. A sibling component could call `setRequestLocale('ru')` while that await was in flight, only for the older detection to overwrite it with `en`. Re-check the same request store after both asynchronous reads and return the explicit stored locale before negotiation. Keep the re-check outside the catch for unavailable Next request APIs so a conflicting per-call allow-list still throws.
- **V120-02 (P2, mutable translation input race):** global and instance `getTranslations()` await locale resolution before calling `forLocale()`; `forLocale()` awaits the request-config loader before using fallback catalogs and default translation values. Caller mutation during either await could change the translator built for an already-started call. Snapshot fallback locale arrays, normalize JSON catalogs to FTL, copy FTL source arrays, and copy default translation values at each public async boundary.
- **V120-03 (P2, mutable Date inside request defaults):** request-config default translation values can contain Date values accepted by Fluent. The request store and `getRequestConfigSnapshot()` previously retained/exposed those same Date objects, so mutating either the loader's Date or a returned snapshot could change formatting observed by sibling components. Clone Date-valued defaults on request-store ingress, snapshot egress, and caller-option capture.

## Regression coverage

- Start `getLocale()` with an English request header, call `setRequestLocale('ru')` while the dynamic Next request import is pending, and verify that the explicit route locale wins.
- Verify that a concurrently stored locale outside a per-call allow-list still rejects instead of being swallowed by the request-API fallback.
- Mutate a fallback FTL source array and default translation values while a request-config loader is suspended; verify that `forLocale()` uses the values present at invocation.
- Repeat the mutation scenario through `createI18n().getTranslations()`, which first awaits locale detection.
- Mutate both the original Date returned by request config and a Date in `getRequestConfigSnapshot()`; verify that the translator still formats the original request instant.

## Verification

- No local tests were run at the owner's request.
- V119's dependency security audit passed. Its main CI matrix passed build, lint, typecheck, unit tests, edge compatibility, coverage, consumer contract, Next integration and size checks in seven completed matrix cells; the eighth was cancelled during teardown after tests and edge compatibility. All completed cells failed only at the final `check-dist` gate because generated output had not yet been committed. Artifact `generated-dist` was produced as run artifact #16205610619.
- V120 CI and its generated-dist artifact are pending. The source tree is not considered release-ready until that artifact is synchronized and the post-sync CI run is green.

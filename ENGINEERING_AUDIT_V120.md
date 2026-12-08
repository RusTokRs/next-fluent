# Engineering audit V120 — 2026-12-08

## Findings and fixes

- **V120-01 (P1, request-locale race):** `getLocale()` checked the React request store before awaiting `next/headers` and `cookies`, then wrote a detected header/cookie locale without checking the store again. A sibling component could call `setRequestLocale('ru')` while that await was in flight, only for the older detection to overwrite it with `en`. Re-check the same request store after both asynchronous reads and return the explicit stored locale before negotiation.
- **V120-02 (P2, mutable translation input race):** global and instance `getTranslations()` await locale resolution before calling `forLocale()`; `forLocale()` awaits the request-config loader before using fallback catalogs and default translation values. Caller mutation during either await could change the translator built for an already-started call. Snapshot fallback locale arrays, normalize JSON catalogs to FTL, copy FTL source arrays, and copy default translation values at each public async boundary.

## Regression coverage

- Start `getLocale()` with an English request header, call `setRequestLocale('ru')` while the dynamic Next request import is pending, and verify that the explicit route locale wins.
- Mutate a fallback FTL source array and default translation values while a request-config loader is suspended; verify that `forLocale()` uses the values present at invocation.
- Repeat the mutation scenario through `createI18n().getTranslations()`, which first awaits locale detection.

## Verification

- No local tests were run at the owner's request.
- V119's dependency security audit passed. Its main CI matrix was still in progress when V120 was prepared; three completed matrix cells had passed build, lint, typecheck, consumer contract and tests through the final `check-dist` step, where they failed only because tracked `dist/` had not yet been regenerated and committed.
- The V120 CI run will produce a fresh `generated-dist` artifact on the designated Ubuntu Node 22 / Next 15 matrix cell. The artifact must be synchronized in a follow-up commit; `dist/` is not hand-edited.


### Follow-up correction

The post-await request-store check is intentionally outside the catch used for unavailable Next request APIs. This preserves the existing fail-closed behavior when a concurrently stored explicit locale conflicts with a per-call allow-list; a regression test covers that case.


- **V120-03 (P2, mutable Date inside request defaults):** request-config default translation values can contain Date values accepted by Fluent. The request store and getRequestConfigSnapshot() previously retained/exposed those same Date objects, so mutating either the loader's Date or a returned snapshot could change formatting observed by sibling components. Clone Date-valued defaults on request-store ingress, snapshot egress, and caller-option capture.

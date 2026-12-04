# Engineering audit V50 — 2026-12-04

## Findings

- V50-01 (P2): The usage analyzer returned the raw source slice of a JavaScript string literal instead of its runtime value. Escaped keys such as `t('checkout\\u002dtitle')`, `t("checkout\\x2dtitle")`, or a static template literal were reported as different/missing keys even though JavaScript evaluates them to `checkout-title`.

## Changes

- Decode common JavaScript string escapes (`\\n`, `\\r`, `\\t`, `\\xNN`, `\\uNNNN`, `\\u{…}`, quotes, backslashes and line continuations) before catalog lookup.
- Treat unsupported or legacy escape forms as dynamic rather than inventing a key.
- Add regressions for single-quoted, double-quoted and static template literals.

## Verification

- Regression test added in `test/audit-v50.test.mjs`; it has not yet been executed.
- Build output in `dist/` remains pending synchronization through the generated-dist CI artifact.
- CI remains intentionally ignored while queued; this finding is not marked closed until build and tests are observed passing.

# Engineering audit V47 — 2026-12-04

## Findings

- V47-01 (P2): `splitPreservedTokens()` recognized HTML-like Fluent overlay tags with a regular expression that stopped at the first `>`, even when it appeared inside a quoted attribute value. Pseudo-localization then treated the remainder of the opening tag as translatable text, changing attributes and potentially corrupting the markup.

## Changes

- Replaced the tag regex with a small scanner that tracks single- and double-quoted attribute values.
- Preserve the complete tag through the first unquoted `>`; malformed or incomplete tags remain ordinary text.
- Added regressions for both quote styles and for the full FTL pseudo-localization path.

## Verification

- Regression tests added in `test/audit-v47.test.mjs`; they have not yet been executed.
- Build output in `dist/` remains pending synchronization through the generated-dist CI artifact.
- CI remains intentionally ignored while queued; this finding is not marked closed until build and tests are observed passing.

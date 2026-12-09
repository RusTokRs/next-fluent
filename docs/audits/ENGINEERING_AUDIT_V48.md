# Engineering audit V48 — 2026-12-04

## Findings

- V48-01 (P2): `pseudoLocalizeFtl()` accepted arbitrary custom prefix/suffix strings and inserted them directly as Fluent `TextElement` nodes. A brace could start a placeable and change message semantics or make the output unparsable; a line break could change pattern indentation and structure.

## Changes

- Validate custom pseudo delimiters before parsing or transforming the catalog.
- Reject non-string values, Fluent braces, and CR/LF in the FTL-producing API with an actionable error.
- Keep `pseudoLocalizeText()` unrestricted because it returns plain text rather than FTL.
- Add regressions for both braces, both line-break forms, and valid custom delimiters.

## Verification

- Regression tests added in `test/audit-v48.test.mjs`; they have not yet been executed.
- Build output in `dist/` remains pending synchronization through the generated-dist CI artifact.
- CI remains intentionally ignored while queued; this finding is not marked closed until build and tests are observed passing.

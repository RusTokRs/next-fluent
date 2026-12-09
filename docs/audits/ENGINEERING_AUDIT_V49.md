# Engineering audit V49 — 2026-12-04

## Findings

- V49-01 (P2): The usage analyzer accepted any argument tail beginning with `as` or `satisfies` as type-only syntax. Runtime expressions such as `t('hello' as string + suffix)` were therefore misread as the literal key `hello`, hiding the actual dynamic call and potentially making `check --usage --strict-usage` report a false clean result.

## Changes

- Recognize only complete, simple type-only suffixes: `as const`, simple identifier/dotted type assertions, and simple `satisfies Type` forms (including `as const satisfies Type`).
- Treat complex or expression-bearing suffixes as dynamic rather than guessing their runtime value.
- Add regressions proving type assertions remain statically analyzable while concatenations remain dynamic.

## Verification

- Regression test added in `test/audit-v49.test.mjs`; it has not yet been executed.
- Build output in `dist/` remains pending synchronization through the generated-dist CI artifact.
- CI remains intentionally ignored while queued; this finding is not marked closed until build and tests are observed passing.

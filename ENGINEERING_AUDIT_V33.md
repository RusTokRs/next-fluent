# Engineering audit V33 — 2026-12-04

## Finding

### V33-01 — P2: Localized route validation compared parameter names but ignored parameter cardinality

`validatePathnames()` extracted and sorted only parameter names. As a result, configurations such as internal `/docs/[id]` mapped to external `/docs/[...id]` passed validation because both templates contained a parameter named `id`.

The runtime representations are not interchangeable: a single segment produces a string, a required catch-all produces a string array, and an optional catch-all may produce an empty array. Rewriting an external catch-all match into an internal single-segment template reaches `renderTemplate()` with an array and throws. The reverse mapping can fail when a required or optional target parameter has no corresponding value.

Fix: compare sorted `name:kind` signatures instead of names alone. This rejects single/catch-all/optional-catch-all mismatches while preserving the supported behavior where named parameters are reordered between localized templates. Added regression coverage across `defineRouting`, `createNavigation`, `createI18nMiddleware`, and `createI18n`, plus a positive reordered-parameter case.

## Verification status

- Added a regression test for four incompatible parameter-kind mappings and one valid reordered mapping.
- Updated the source implementation and generated `dist/route-engine.js`.
- No local tests, typecheck, or lint commands were run; the repository owner runs local tests.
- GitHub Actions will run the full matrix after this commit; do not mark this pass closed until its result is observed.

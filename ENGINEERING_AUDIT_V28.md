# Engineering audit V28 — 2026-12-03

## Findings and fixes

### V28-01 — P1: Missing type-generation input was treated as an empty catalog

collectCatalogFiles intentionally returns an empty list when a path does not exist. writeTypeDeclarations used that helper without checking the input, so a typo or deleted messages directory could replace a valid generated declaration file with an empty one. Unsupported input files were also treated as empty catalogs.

Fix: writeTypeDeclarations now requires an existing directory or an existing .ftl/.json file, checks the path again after the catalog walk to catch deletion races, and fails before touching the output when the input is invalid. A real empty directory remains a valid empty catalog.

### V28-02 — P1: Production builds swallowed type-generation failures

The Next plugin caught every type-generation error, logged it, and continued even during next build. The comment says declarations must exist before TypeScript compiles, but the production build could continue with stale or missing declarations.

Fix: development still reports the error to the console so the dev server can start, while production rethrows with a contextual error and aborts the build.

## Verification status

- Added test/audit-v28.test.mjs for missing/unsupported input preservation, valid empty directories, and production plugin fail-fast behavior.
- Tests, typecheck, lint, and build were not run in this pass, per the repository owner's instruction.

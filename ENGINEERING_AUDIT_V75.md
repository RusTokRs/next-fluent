# Engineering audit V75 — 2026-12-08

## Finding and change

- **V75-01:** The client bundle size check reports a significant overage (fixture: 61,850 B minified / 20,441 B gzip against 53,760 B / 18,432 B; own code: 50,761 B / 16,790 B against 42,752 B / 14,848 B; ceiling: 65,092 B / 21,740 B against 56,832 B / 19,456 B). The budget had not been reached in earlier CI because the stale-dist gate short-circuited the job. Add esbuild metafile attribution so the next run identifies the modules responsible. No budgets are raised.

## Verification

The diagnostic-only script change is committed. CI will report top minified contributors for each over-budget bundle. Existing size limits remain unchanged.

# Engineering audit V70 — 2026-12-08

## Findings and changes

- **V70-01:** CI ran `check-dist` immediately after build and stopped the job before lint, TypeScript, unit tests, edge checks, coverage and integration checks. Move the unchanged mandatory gate to the end of the job so the same commit reports independent validation failures even when generated files are stale.
- **V70-02:** Align `npm run ci` with the workflow order so local CI runs do not short-circuit on dist freshness before tests and typechecks.

## Verification

The `check-dist` gate remains mandatory and unchanged; only its order changes. The workflow and package script were updated. The next CI run should exercise the test matrix even if `dist/usage.js` remains unsynchronized. No tests were run locally.

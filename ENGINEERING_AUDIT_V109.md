# Engineering audit V109 — 2026-12-08

## Finding

- **V109-01 (P2, CommonJS build dependency graph):** The plugin's CommonJS build computed its local dependency closure by matching only `from './module'` clauses. Side-effect imports (`import './module'`) and dynamic imports (`import('./module')`) were not traversed. The emitted-output validation used a similarly narrow pattern, so these edges were not consistently verified. A plugin dependency reachable only through one of these forms could be omitted from `dist/cjs/`, leaving a CommonJS `next.config.js` consumer with a missing module at runtime.

## Fix

- Add one shared relative-module scanner covering import declarations, re-exports, side-effect imports, dynamic imports, `require()` and nested `../` references inside `src/`; paths escaping `src/` fail with an explicit diagnostic.
- Use the scanner both when collecting the plugin's CommonJS dependency closure and when verifying emitted relative imports.
- Add regression tests for all supported import forms, nested parent-relative traversal, recursive closure traversal and cycles.

## Verification

- Static inspection confirmed that the previous closure and output-validation expressions did not cover all local import forms.
- The V108 generated `dist/` synchronization is already present on `main`; this pass changes build scripts, tests and audit documentation only.
- No local tests or build were run, per the repository owner's instruction. The follow-up GitHub Actions run must verify the new build-graph tests and the full CI matrix.

# Engineering audit V68 — 2026-12-08

## Findings and changes

- **V68-01 — reassignment range lookup:** Parameter/default and destructuring exclusion ranges were checked linearly for every assignment. Merge overlapping ranges once and use binary search to keep the mutation scan scalable on files with many functions.
- **V68-02 — template regex context:** Template interpolation entry/exit did not update lexical expression context. Update the scanner's previous-token state at the interpolation boundary so regex literals at expression starts are masked correctly; the argument parser can then ignore commas inside those regex literals.

## Verification

Two regression tests added, including a 250-function range case and a regex-with-comma nested template. Tests were not run locally. Generated `dist/usage.js` remains unsynchronized; the last CI build passed but stopped at `check-dist`. Full typecheck/test matrix remains unverified.

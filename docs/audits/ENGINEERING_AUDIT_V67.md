# Engineering audit V67 — 2026-12-08

## Findings and changes

- **V67-01:** Simple object/array destructured local declarations were not indexed as local shadows. Calls such as `const { t } = props; t('key')` could be attributed to an outer translator named `t`. Add names from simple object/array patterns to the current lexical scope.
- **V67-02:** Default expressions inside destructured declarations may contain assignment operators. Exclude the full binding-pattern/type range from reassignment scanning so an expression such as `{ value = t = fallback }` cannot invalidate an outer translator.

## Verification and limits

Two focused regression tests added. Local tests were not run at the owner's request. V66 build passed, but CI stopped at `check-dist` because generated `dist/usage.js` was not synchronized. V67 also requires a build and generated output sync before the full CI matrix can proceed. Deeply nested TS type syntax and destructuring with complex computed properties remain conservative.

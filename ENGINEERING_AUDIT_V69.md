# Engineering audit V69 — 2026-12-08

## Findings and changes

- **V69-01:** V68 excluded every assignment inside a parameter/destructuring range. That incorrectly ignored real writes to an outer mutable translator, for example `function f(other = t = fallback)`. Exclusion ranges now carry their bound names; only assignments to names introduced by the pattern are skipped.
- **V69-02:** Keep ranges sorted and use binary search to find candidate ranges, while checking overlapping ranges individually so nested destructuring defaults remain correct.
- **V69-03:** Correct V65/V67/V68 regressions to distinguish a parameter's own default assignment from an assignment to an outer translator. Add coverage for outer writes in both parameter and destructuring defaults.

## Verification

Tests were not run locally. The source still requires generated `dist/usage.js` synchronization before CI can reach the test matrix. No tests or coverage gates were weakened.

# Engineering audit V65 — 2026-12-08

## Findings and changes

- **V65-01:** The first V64 patch emitted double-escaped character classes in the assignment scanner, so reassignment operators were not matched as intended. Corrected the regex literals and qualified-factory normalization.
- **V65-02:** Assignment-like default expressions inside function parameters could be mistaken for writes to an enclosing translator. Record parameter source ranges and exclude them from mutation tracking. Tightened the destructured-parameter regression to verify that a local prop does not inherit the enclosing namespace.

## Verification

A focused regression now covers nested destructuring, typed parameters and assignment-like default expressions. Tests were not run locally at the owner's request. V64 CI still needs its generated `dist/usage.js` synchronized before test jobs can run. No thresholds or existing tests were weakened.

# Engineering audit V66 — 2026-12-08

## Findings and changes

- **V66-01:** esbuild rejected the assignment-operator regex's nested negative lookahead alternative. The scanner now matches the single `=` token and explicitly skips it when followed by `=` or `>`, avoiding equality and arrow syntax without relying on the rejected pattern.
- **V66-02:** Replaced the V64 destructuring assertion with one that verifies a parameter-provided translator does not inherit the enclosing translator's namespace, while still allowing dynamic-key reporting for a prop translator backed by same-file evidence.

## Verification

Source and tests updated. No local tests were run. CI must rebuild and synchronize `dist/usage.js` before the test matrix can proceed. No checks or coverage thresholds were weakened.

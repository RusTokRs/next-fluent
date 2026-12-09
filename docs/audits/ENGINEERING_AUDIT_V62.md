# Engineering audit V62 — 2026-12-08

## Findings and changes

- **V62-01:** File-wide positional namespace lookup could borrow a sibling function's namespace or lose the enclosing translator after a nested block. Index enclosing brace scopes, search the parent chain, recognize simple ordinary declaration and parameter shadows, and treat unavailable/forward bindings conservatively.
- **V62-02:** Direct immutable aliases were invisible; leading-dollar identifiers and unrelated member calls could produce missed or false usage. Follow simple const-to-const aliases at statement boundaries, use complete identifier matching, and reject member calls.
- **V62-03:** A recognized factory with a dynamic namespace silently dropped dynamic key calls. Track translator recognition separately from namespace knowledge.
- **V62-04:** An ignore directive failed to suppress the missing-attributes diagnostic for a resolved message. Respect the directive while still marking the key used.

## Verification and limits

Six focused regression tests added. Local tests were not run at the owner's request. The GitHub-only connection does not provide a local dependency installation/build environment; generated dist must be rebuilt from source and synchronized (including usage.js) before this pass is fully verified. No coverage gate was weakened, no public API or runtime dependency was added.

The scanner remains heuristic: it handles simple brace scopes and simple parameter/const alias forms, not full JavaScript/TypeScript symbol binding, complex/destructured parameters, import aliases, reassignment, or all TS/JSX syntax. A full parser migration is a separate improvement requiring a dependency/packaging decision and broader compatibility verification.

# Engineering audit V71 — 2026-12-08

## Finding and change

- **V71-01:** CI's ESLint step flagged an unnecessary escape in the destructuring-declaration opener character class (`no-useless-escape`). Replace it with explicit hexadecimal escapes for the literal opening brace/bracket; matching semantics are unchanged.

## Verification

The lint correction is committed. CI was able to build the V70 source but stopped at ESLint; tests and typecheck had not yet run. No local tests were run.

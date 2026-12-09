# Engineering audit V77 — 2026-12-08

## Finding and change

- **V77-01:** The Next integration harness used `/[\\u2068\\u2069]/g` for the fallback-function probe. In a regex literal, the doubled backslashes match literal backslash/u/digit characters, stripping every `u`, `2`, `0`, `6`, `8` and `9` from HTML attributes. This corrupted marker names such as `data-probe-fallback-function-after` before the assertion, producing a false runtime failure. Use the same correct `/[\u2068\u2069]/g` pattern as the other probes.

## Verification

This is a test-harness-only correction; runtime code is unchanged. The next CI run should reveal the actual fallback-function result. No tests or gates were weakened.

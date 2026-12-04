# Engineering audit V34 — 2026-12-04

## Finding

### V34-01 — P2: Dynamic route values could normalize into parent or empty URL segments

`renderTemplate()` used `encodeURIComponent()` for every dynamic parameter. That does not encode the literal `.` or `..` segments. WHATWG URL parsers normalize those segments even when they appear in a generated URL, so a value of `..` can remove the preceding route segment and a value of `.` or an empty string can collapse the intended dynamic segment. Catch-all arrays had the same issue for individual entries.

Fix: validate every rendered dynamic segment before encoding. Empty strings, literal dot segments, and C0/DEL control characters now produce a clear route-parameter error. Required catch-all arrays still reject an empty array, optional catch-all arrays still allow an empty array, and ordinary values such as `a/b` continue to be percent-encoded as one segment. Added regressions for single and catch-all values.

## Verification status

- Added tests for empty, `.`, and `..` values in single-segment and catch-all route parameters.
- Updated the source implementation and generated `dist/route-engine.js`.
- No local tests, typecheck, or lint commands were run; the repository owner runs local tests.
- GitHub Actions will run the full matrix after this commit; do not mark this pass closed until its result is observed.

# Engineering audit V80 — 2026-12-08

## Finding

- **V80-01 (security):** V79 consolidated path-segment validation, but the intentional `allowEncodedSlash` path accepted a decoded segment such as `%2F..%2Fadmin`. Because the decoded slash was allowed, the embedded `..` was not compared as a complete segment. A later decode/split stage could therefore observe traversal that the original validation missed.

## Fix

- After decoding each encoded path segment once, inspect every decoded subsegment for exact `.` and `..` values. Keep the existing encoded-slash exception for harmless values such as `%2Fprivate`; continue rejecting encoded slashes in APIs that do not allow them.
- Add regression cases for encoded slash + parent traversal, encoded parent traversal, and encoded current-directory segments. Retain the positive case for a harmless encoded slash.

## Verification

- Source and regression tests committed. Local tests were intentionally not run; the repository owner runs them. CI must verify the fix.
- Existing CI also reports an outdated generated `dist/` tree and a client bundle-size budget overrun. Neither gate is weakened in this pass.

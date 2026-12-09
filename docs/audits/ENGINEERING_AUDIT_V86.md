# Engineering audit V86 — 2026-12-08

## Finding

- **V86-01:** V85 recognized explicit route templates only when the raw pathname string exactly equaled the template. The route matcher intentionally ignores empty path segments, so a template followed by a trailing slash or containing repeated separators could still fall through to ordinary matching and capture the literal placeholder as a parameter value.

## Fix

- Compare normalized segment arrays for exact template recognition while preserving raw segment contents. This catches trailing/repeated separators without treating an encoded literal such as `%5Bid%5D` as a route-template placeholder.
- Add regression cases for trailing and repeated separators on an internal dynamic template.

## Verification

- Source and regression tests committed. Local tests were not run, per the repository owner's instruction; CI will run them.
- Generated `dist/` freshness remains outstanding.

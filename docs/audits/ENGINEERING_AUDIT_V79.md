# Engineering audit V79 — 2026-12-08

## Finding and change

- **V79-01:** `nav-url.ts`, `route-engine.ts` and `utils.ts` each implemented nearly identical per-segment decoding and traversal/control-byte checks. Move the shared segment predicate to an internal `path-safety.ts` module, retaining the distinct caller-level rules: leading/repeated separators, query/hash delimiters, trailing slash, empty segments, and whether an encoded slash is permitted. Remove redundant one-line array type guards in the two navigation modules.

## Verification

Existing navigation and route-engine tests exercise encoded separators, dot segments, backslashes, controls, and the intentional encoded-slash exception. CI will run the full suite and size gate. The change is an internal refactor; no public export is added and no validation rule is relaxed.

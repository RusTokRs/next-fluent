# Engineering audit V85 — 2026-12-08

## Finding

- **V85-01 (routing correctness):** The explicit-template branch of `findInternalPath` matched an internal template against itself. For `/docs/[id]`, this produced `params: { id: '[id]' }`; `renderTemplate` then percent-encoded the placeholder as a literal route segment (`%5Bid%5D`). This contradicted the repository invariant that dynamic parameters must be supplied explicitly. Exact localized templates had the same risk through the ordinary matching pass.

## Fix

- Recognize internal and localized parameterized templates by their path segments before normal route matching, including harmless trailing or repeated separators that the route matcher otherwise normalizes.
- Return an empty parameter map for a template match. Required parameters now fail with the existing actionable `Missing route parameter` error unless supplied through the URL object's query/parameter object. Optional catch-all parameters remain optional.
- Add regression tests for internal and localized templates, trailing and repeated separators, and retain the positive case with an explicitly supplied `id`.

## Verification

- Source and regression tests committed. Local tests were not run, per the repository owner's instruction; CI will run them.
- Generated `dist/` freshness remains outstanding.

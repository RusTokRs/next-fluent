# Engineering audit V83 — 2026-12-08

## Finding

- **V83-01 (path safety):** `assertValidRouteParameterSegment` rejected empty values, dot segments and control characters, but accepted a backslash. `renderTemplate` percent-encoded it as `%5C`, even though the shared path-safety policy rejects decoded backslashes. This made generated dynamic routes inconsistent with validation of equivalent incoming hrefs and left a separator-confusion edge case for downstream URL decoders.

## Fix

- Reject backslashes in dynamic route parameter values before encoding.
- Add regression assertions for both single parameters and catch-all array items. Keep forward slashes supported as encoded data (`%2F`), as required by the existing navigation contract.

## Verification

- Source and regression assertions committed. Local tests were not run, per the repository owner's instruction; CI will run them.
- Generated `dist/` synchronization remains outstanding.

# Engineering audit V104 — 2026-12-08

## Finding

- **V104-01 (P2, fallback locale compatibility):** The V99 validation change rejected `null` and empty-string entries in `fallbackLocales`. An existing regression test documents that these placeholders are intentionally ignored so callers can build optional fallback lists without filtering them first. The stricter check broke that documented behavior; CI surfaced the regression in the Next.js 16 / Windows matrix.

## Fix

- Read the caller-owned `fallbackLocales` property once and snapshot the array synchronously.
- Continue rejecting sparse arrays, non-string values other than the established `null` placeholder, and malformed non-empty locale tags.
- Ignore `null` and empty-string placeholders, preserving the existing fallback-chain behavior.
- Retain the existing regression test that verifies `[null, '', 'en']` resolves through `en`, and the V99 test that malformed non-empty tags are rejected before invoking the loader.

## Verification

- Source, audit correction, changelog, and audit index committed directly to `main`.
- CI on the preceding commit found exactly one unit-test regression (the documented placeholder behavior); the other newly added V100–V103 regression tests passed on the Windows matrix.
- The full matrix must rerun on this fix, and generated `dist/` must be synchronized from the CI build artifact.
- No local tests were run.

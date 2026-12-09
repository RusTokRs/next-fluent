# Engineering audit V124 — 2026-12-09

## Scope

Targeted review of server namespace normalization, explicit locale arrays, and ESM/CommonJS module graph generation following V123.

## Findings and fixes

- **V124-01 (P2):** Namespace validation happened after trimming, so leading/trailing control characters disappeared and a control-only namespace was treated as an omitted selection. Reject control characters before normalization in the shared selection helper and validate the raw translator input before trimming. Keep surrounding ordinary spaces supported.
- **V124-02 (P2):** `setRequestLocale()` trusted a caller-provided allow-list without the server locale snapshot checks; `getStaticParams()` accepted malformed lists and invoked a caller's array map method. Copy own entries and validate locale identities before matching or mapping. Preserve the existing empty-array fallback in static params.
- **V124-03 (P2):** The build graph scanner recognized side-effect imports and dynamic imports, but the ESM and CommonJS suffix rewriting covered different subsets. A future valid side-effect dependency or retained CommonJS dynamic import could fail emitted-output validation or resolution. Use the same scanner for rewriting both module formats, including explicitly suffixed local TypeScript dependencies.

## Regression coverage and verification

Regression cases added in `test/namespace-loading.test.mjs`, `test/server-request-scope.test.mjs`, and `test/audit-v109.test.mjs`. No local tests were run at the owner's request. Local checkout failed because github.com could not be resolved from the execution environment. Generated dist is not hand-edited; the existing CI build-artifact sync must regenerate it. Full CI verification is pending. This pass is targeted, not an exhaustive audit of the repository.

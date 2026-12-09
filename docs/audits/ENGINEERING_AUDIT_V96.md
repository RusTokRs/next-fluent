# Engineering audit V96 — 2026-12-08

## Finding

- **V96-01 (P2, locale negotiation):** `resolveAcceptLanguage()` used `matchSupportedLocale()` for `q=0` exclusions. That helper performs CLDR/structural lookup in the request-to-parent direction, not HTTP language-range filtering. Consequently `en;q=0,*;q=1` did not refuse a configured `en-US` locale, while `en-US;q=0,*;q=1` incorrectly refused a generic `en` catalog by falling back to its parent. The wildcard could therefore select a language the client had explicitly rejected, or suppress a broader language the client had not rejected.

## Fix

- Match a refused canonical range against configured locales in the correct direction: exact tag or a subtag-boundary descendant (`range-…`).
- Keep structural/CLDR lookup for positive preferences unchanged, preserving the existing script and regional fallback contract.
- Add regression cases for broad-range exclusion, specific-range non-exclusion of a parent, Unicode-extension descendants, and canonical aliases.

## Verification

- Reproduced both directions against the CI-built package artifact before changing the implementation.
- CI run 48058425674 completed all eight Node 22/24 × Next 15/16 × Linux/Windows matrix cells. ESLint, TypeScript, consumer contracts, unit/integration tests, Edge compatibility, coverage, real Next.js builds, multi-domain browser routing and bundle-size checks passed in every cell. Each job failed only at the final check-dist gate because dist/utils.js and dist/cjs/utils.cjs were stale.
- Synchronized the two changed files from CI artifact 16167590526 and committed the complete verified tree directly to main as 2bedcb3613e3b389065d0094160d3ef0c3d568cf.
- The CI run on that main commit completed all eight Node 22/24 × Next 15/16 × Linux/Windows matrix cells successfully. No npm publication was performed.

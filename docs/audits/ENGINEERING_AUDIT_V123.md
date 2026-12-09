# Engineering audit V123 — 2026-12-09

## Scope

Reviewed server locale negotiation, instance and global translation options, request-config snapshots and namespace selection against AGENTS.md and V122.

## Findings and fixes

- **V123-01 (P2):** Explicit null locale arguments in global getMessages(), getTranslations(), getFormatter() and getRequestConfigSnapshot() were treated as omitted arguments by nullish coalescing. Preserve explicit invalid input so the existing locale boundary rejects it before any application loader runs.
- **V123-02 (P2):** snapshotTranslationOptions() called the caller's slice() on fallbackLocales before validating own entries. This could materialize inherited values from a sparse array or invoke a custom array method/species. Validate and copy own entries at the first public boundary; preserve null and empty-string placeholders and fallback priority.
- **V123-03 (P2):** configureServerI18n() spread arbitrary iterable locale collections before validation, accepting a Set or inherited array entries. Reuse the existing server locale snapshot validator before mutating global state.
- **V123-04 (P2):** Translator options could pass namespace arrays through the provider-oriented namespace validation and subsequently fail when constructing a translation key. Require a single string for translators and consistently reject colon and control characters in namespace path components before invoking loaders.

## Verification

Focused regression cases added in test/server-coverage.test.mjs and test/namespace-loading.test.mjs. No local tests were run at the owner's request. Local repository checkout and dependency installation are unavailable in this environment. Generated dist is intentionally not hand-edited; the existing CI generated-dist artifact sync must rebuild and update it. Full CI verification is pending.

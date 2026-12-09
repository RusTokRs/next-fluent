# Engineering audit V112 — 2026-12-08

## Finding

- **V112-01 (P2, namespace-aware loading and RSC payload size):** `getTranslations('namespace')` used the namespace only for key lookup; the request loader still received only `{ locale }`. `I18nConfig.loadMessages` likewise accepted only the locale. `FluentServerProvider` always serialized the complete primary and fallback catalogs, even though the package already had `pickMessages` to prune a catalog and preserve transitive Fluent message references and shared terms. Applications therefore had to hand-wire namespace selection and pruning, and loaders could not avoid reading unrelated catalog files through the public API.

## Fix

- Add optional `namespace` to `RequestConfigParams` and pass it through `loadConfig` for the primary and fallback locales. Include the normalized selection in React request-cache identity so different namespace requests cannot reuse the wrong catalog, while equivalent arrays deduplicate.
- Extend `I18nConfig.loadMessages(locale, namespace?)` with a backwards-compatible optional second argument.
- Add `namespace` to `FluentServerProvider`; pass it to the request snapshot loader and prune primary and fallback messages before they cross the RSC boundary.
- Extend `pickMessages` to accept one or more namespaces in one pass, retaining transitive message references and shared terms.
- Dynamically import the catalog-pruning parser only when the provider receives a namespace selection, keeping the default provider dependency graph lean.
- Preserve existing behavior when namespace is omitted. Existing one-argument `loadMessages` callbacks remain valid.

## Verification

- Added unit coverage for multiple namespace selection, duplicate/sparse/empty namespace inputs, transitive references, primary and fallback loader arguments, provider payload pruning, and `createI18n` loader propagation.
- Local tests were not run per the repository owner's instruction. GitHub Actions run `48105788825` passed all 8 Node 22/24 × Next 15/16 × Ubuntu/Windows matrix jobs; generated `dist/` synchronization passed.

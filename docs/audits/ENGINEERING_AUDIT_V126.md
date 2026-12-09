# Engineering audit V126 — 2026-12-09

## Findings

- **V126-01 (P1):** `defaultLocale` was used for request negotiation but was not automatically attached to server translation config. A partially translated locale could therefore return a raw key even though the application's default catalog contained the message. Global server loaders use the configured global default; `createI18n()` instances with their own `loadMessages` callback or explicit catalogs use the instance's `defaultLocale`. Explicit `fallbackLocale` and direct `fallbackMessages` retain precedence; explicit `fallbackLocales` follow the first fallback.
- **V126-02 (P2):** `t.attrs()` returned the attributes from the first bundle containing any attributes. Individual `t('message.attribute')` lookups already fell through to later locales, so the aggregate API lost translated attributes from partial catalogs. It now resolves each attribute independently, keeps the first/highest-priority value, and fills only missing attributes from later bundles. Formatting errors remain terminal.
- **V126-03 (P2):** Client `FluentProvider` discarded `fallbackMessages` whenever `fallbackBundles` was also supplied, despite the translator supporting both. It now composes the direct fallback first and appends distinct additional bundles.

## Regression coverage

Added cases for global and instance default-locale fallback, explicit fallback override, merged attributes, and client fallback bundle composition. No tests or builds were run at the owner's request. Generated `dist/` is left to the repository's CI sync workflow.

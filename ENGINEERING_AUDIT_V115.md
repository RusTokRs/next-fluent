# Engineering audit V115 — 2026-12-08

## Findings

- **V115-01 (P1, instance message loading bypassed locale validation):** `createI18n().getMessages(locale)` called the application `loadMessages` callback directly, unlike `loadConfig`, which validates locale input first. A loader that constructs catalog paths from the locale could receive path-like input and escape its catalog root.
- **V115-02 (P2, dotted namespaces were pruned as empty):** `pickMessages` compared the requested namespace literally with Fluent IDs, while translator namespace resolution maps dots to hyphens. For example, `pickMessages(source, 'app.nav')` omitted valid `app-nav-*` messages.
- **V115-03 (P2, superseded malformed declarations caused false errors):** the pruner rejected every `Junk` declaration matching a selected namespace, even when a complete message or term with the same ID existed. Fluent ignores the malformed node and retains the complete declaration, so the pruning pass rejected catalogs the runtime could otherwise use.
- **V115-04 (P2, explicit null default locale silently fell back):** `getLocale` used nullish coalescing for `defaultLocale`; an explicit `null` was treated as if the option were omitted and the global default was used instead of validation rejecting it.
- **V115-05 (P2, fallback locale arrays could change during locale resolution):** both global and instance `getTranslations` awaited `getLocale` before passing the options to `forLocale`. A caller could mutate `fallbackLocales` during that await, changing the fallback catalogs selected by an in-flight call despite `forLocale`'s own snapshot.

## Fixes

- Validate explicit locales in `createI18n().getMessages()` before invoking the instance loader, using the same BCP 47 boundary as server request configuration.
- Normalize namespace whitespace and map dotted namespace paths to the kebab-case IDs used by translator lookup.
- Determine whether malformed declarations are fatal from the final complete message/term maps, while preserving fail-closed behavior for malformed selected entries and transitive dependencies.
- Preserve explicit `null` in `getLocale` options so `validateI18nConfig` can reject it.
- Snapshot the options object and `fallbackLocales` array before either `getTranslations` wrapper awaits locale resolution.

## Regression coverage

- Added six focused tests covering dotted and whitespace-padded namespaces, malformed duplicate overrides, invalid instance-loader locales, explicit null default locales, and mutable fallback arrays in both global and instance-scoped translation APIs.

## Verification

- Local tests were not run, per the repository owner's instruction. The push-triggered CI matrix #48126079723 completed all eight jobs: every test-suite and coverage-floor step passed; the Ubuntu Node 24 / Next 15 job recorded 935/935 tests.
- The first matrix run failed only at the expected generated-`dist` synchronization gate, before generated output was committed.
- Generated `dist/` was recovered from CI artifact #16197017625 and committed in `4aa0d1d`. The four changed generated-file blob SHAs match the artifact exactly.
- Post-sync GitHub Actions run `48127887646` completed successfully across all 8 Node 22/24 × Next 15/16 × Ubuntu/Windows matrix jobs.

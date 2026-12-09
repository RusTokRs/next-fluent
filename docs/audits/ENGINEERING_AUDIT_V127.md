# Engineering audit V127 — 2026-12-09

## Findings

- **V127-01:** Regional parent lookup did not consider all equivalent script spellings. For example, `en-GB` skipped `en-Latn-001`, and `zh-Hant-MO` skipped `zh-HK`. Parent lookup now probes equivalent spellings before broader catalogs, while retaining the existing priority and explicit-script safeguards.
- **V127-02:** Writing direction relied exclusively on the optional `Intl.Locale.textInfo` property. Runtimes without that property returned LTR for RTL languages. Explicit script direction and region-dependent scripts are now resolved using CLDR 48 script metadata and `Intl.Locale.maximize()`. Unknown or invalid tags remain LTR; explicit RTL scripts remain RTL even with an undetermined language.

## Verification

Regression cases cover parent aliases, exact match priority, script conflicts, RTL/LTR variants, and malformed tags. Tests and generated dist were not run or rebuilt in this pass; the owner retains test responsibility. No changes were made to main.

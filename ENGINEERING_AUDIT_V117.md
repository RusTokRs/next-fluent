# Engineering audit V117 — 2026-12-08

## Findings

- **V117-01 (P1, instance APIs bypassed the configured locale allow-list):** `createI18n().getLocale()` negotiates against `config.locales`, but explicit locale arguments to `getMessages`, `getTranslations`, `forLocale`, and `getFormatter` were only checked for syntactic BCP 47 validity (or not checked on the direct message-loader path). A valid but unsupported locale could therefore reach application code and select a catalog the instance does not advertise.
- **V117-02 (P2, accepted aliases were passed to loaders without resolving configured spelling):** `canonicalizeLocale` was used as a boolean guard, then the original string was forwarded. Inputs such as `en_us`, `en-us`, or surrounding whitespace could be accepted but still reach a loader as a non-configured path/name.
- **V117-03 (P2, explicit null was treated as omission):** nullish coalescing made JavaScript callers passing `null` silently fall back to request locale instead of rejecting an invalid explicit locale.

## Fixes

- Add one instance-local locale resolver that validates BCP 47 syntax and matches against the immutable `config.locales` snapshot.
- Use the resolver for explicit locales in `getMessages`, `getTranslations`, `forLocale`, and `getFormatter`; omitted locales still use request negotiation.
- Pass the exact configured locale spelling to loaders and formatters, and reject null/non-string/unsupported explicit values before invoking application code.

## Regression coverage

- Add tests proving unsupported explicit locales are rejected across all four instance APIs without calling the loader.
- Add tests proving underscore, casing and whitespace aliases resolve to the configured spelling before message loading and formatter creation.
- Add tests proving explicit null is rejected rather than silently interpreted as an omitted locale.

## Verification

- Tests were not run locally, per the repository owner's instruction.
- The pre-sync CI matrix #48134419471 completed all eight configurations: every lint, test-suite and coverage-floor step passed. The only failure in each job was the expected generated-`dist` synchronization gate.
- Generated output was committed from CI artifact #16200582777 in commit `0b7af2940b86033db151cbfc8bea80b207f426d6`; the generated files were not hand-edited.
- A post-sync CI run is pending and will verify the committed output against a fresh build.

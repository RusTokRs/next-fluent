# Engineering audit V32 — 2026-12-04

## Scope

Follow-up to V31-05, which tightened the public translation argument contract and made `FormattedMessage` keep each message key correlated with its own required arguments.

## Findings and fixes

### V32-01 — P1: The strict public props type exposed an unresolved generic key inside FormattedMessage

After V31-05, the component's public `FormattedMessageProps<Key, ArgsMap>` correctly rejects missing, unknown, and cross-message arguments. However, the implementation cast the translator to `Translations<Key, ArgsMap>` and passed the destructured `id` into `has()` and `rich()`. Under the pinned TypeScript 7.1 compiler, the distributive conditional props type remains unresolved inside the generic implementation, so `id` is observed as `string` rather than `Key`. Both calls failed with TS2345.

Evidence: GitHub Actions run `47286952217` failed the build step in all eight Node/Next/OS matrix jobs at `src/client.ts:402` and `src/client.ts:411`. The failure was reproduced in both Node 22 and Node 24 jobs and both Next 15 and Next 16 profiles.

Fix: keep the public generic props unchanged and strictly correlated, but widen the private runtime lookup surface to `Translations<string, ArgsMap>`. The component boundary has already checked the supplied key and argument pair; the implementation's `has()` and `rich()` calls only need a string key. This is an implementation-only widening and does not relax the exported component contract. Added a consumer type assertion proving that arguments belonging to `app-hello` cannot be supplied with `app-title`.

## Verification status

- The failing CI run is `47286952217`; its eight matrix jobs all stopped at build with the two TS2345 diagnostics above.
- No local tests, typecheck, or lint commands were run; the repository owner runs local tests.
- A new CI run is triggered by the fix commit. Its result must be checked before this pass is marked closed.

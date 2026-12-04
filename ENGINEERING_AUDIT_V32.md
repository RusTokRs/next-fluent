# Engineering audit V32 — 2026-12-04

## Scope

Follow-up to V31-05, which tightened the public translation argument contract and made `FormattedMessage` keep each message key correlated with its own required arguments.

## Findings and fixes

### V32-01 — P1: The strict public props type exposed an unresolved generic key inside FormattedMessage

After V31-05, the component's public `FormattedMessageProps<Key, ArgsMap>` correctly rejects missing, unknown, and cross-message arguments. However, the implementation cast the translator to `Translations<Key, ArgsMap>` and passed the destructured `id` into `has()` and `rich()`. Under the pinned TypeScript 7.1 compiler, the distributive conditional props type remains unresolved inside the generic implementation, so `id` is observed as `string` rather than `Key`. Both calls failed with TS2345.

Evidence: GitHub Actions run `47286952217` failed the build step in all eight Node/Next/OS matrix jobs at `src/client.ts:402` and `src/client.ts:411`. The failure was reproduced in both Node 22 and Node 24 jobs and both Next 15 and Next 16 profiles.

The first follow-up widened only the private runtime lookup to `Translations<string, ArgsMap>`, which cleared the build and main typecheck. CI run `47291629724` then exposed a second issue at the generated consumer gate: the generic component function itself was not assignable to React's `FunctionComponent<P>` for the distributive union props. Valid `createElement(FormattedMessage, ...)` calls failed with TS2769.

Final fix: expose `FormattedMessage` as a concrete component whose parameter is the default `FormattedMessageProps` union (backed by the consumer's global `FluentMessages` augmentation). Keep the generic `FormattedMessageProps<Key, ArgsMap>` type exported for explicit type-level use. The implementation's private translator remains string-keyed because the public props union has already validated the key/argument pair. This keeps the strict key-to-arguments correlation while making the component assignable to React's component type.

The consumer regression assertions cover missing required arguments, unknown arguments, unknown keys, and arguments paired with the wrong message key.

## Verification status

- CI run `47286952217`: all eight matrix jobs stopped at build with the two TS2345 diagnostics described above.
- CI run `47291629724`: build, dist freshness, ESLint, and main typecheck passed in the completed jobs; the generated consumer type gate failed with TS2769 for valid `createElement(FormattedMessage, ...)` calls. Two matrix jobs were still running when the failure was inspected.
- CI run `47292161818` confirms the concrete-component source builds. The completed jobs passed build; the first completed Ubuntu/Next 15 jobs then failed only at `check-dist` because the generated `dist/client.d.ts` still described the old generic component signature. The exact declaration output was synchronized in commit `1e933183`.
- CI run `47292385256` passed build and `check-dist` in the completed jobs, then ESLint reported one unnecessary type assertion on the internal translator. The assertion is removed; the package's unaugmented source types already infer the string-keyed translator, while the emitted public props continue to reference the consumer-augmented `FluentMessages` interface.
- No local tests, typecheck, or lint commands were run; the repository owner runs local tests.
- A new CI run is triggered by this lint correction. Its result must be checked before this pass is marked closed.

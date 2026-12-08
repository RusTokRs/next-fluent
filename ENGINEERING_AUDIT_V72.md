# Engineering audit V72 — 2026-12-08

## Findings and changes

- **V72-01:** CI found that the scanner had stopped counting a conventional static call such as `const t = 'x'; t('alpha')`, and consequently undercounted a legacy dynamic-site test. Restore static literal analysis for conventional `t`/`translate` names even when a local non-translator binding shadows the name. Keep dynamic expressions conservative and distinguish bindings explicitly invalidated by reassignment so stale translator keys are never counted.
- **V72-02:** The backwards range scan stopped at the first expired inner interval, even if an earlier enclosing interval still covered the assignment. Add prefix maximum end indices to safely bound the backwards scan over overlapping parameter/destructuring ranges.

## Verification

The two failures reported by V71 CI are addressed without changing their expected assertions. The complete CI matrix should rerun. No local tests were run.

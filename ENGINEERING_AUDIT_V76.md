# Engineering audit V76 — 2026-12-08

## Findings and changes

- **V76-01:** V75 looked for `bytesInOutput` on `metafile.inputs`, but esbuild reports that attribution on each `metafile.outputs[].inputs` record. The diagnostic therefore printed empty contributor lists. Aggregate output-level contributions and print the largest modules.
- **V76-02:** A size-budget failure still prevented browser integration and the final dist check from running. Move the size gate after integration and make the final mandatory dist check run with `always()`, preserving all gates while surfacing independent failures in one CI run.

## Verification

No budgets or test thresholds changed. CI will report module attribution and continue through browser integration and the dist freshness check when the size gate fails.

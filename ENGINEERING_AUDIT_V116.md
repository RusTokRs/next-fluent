# Engineering audit V116 — 2026-12-08

## Findings

- **V116-01 (P2, unresolved Fluent references escaped catalog validation):** `checkCatalogs` compared public message keys but did not inspect semantic references in message and term patterns. Missing message/term IDs, missing referenced message attributes, and references to valueless messages could reach runtime formatting without a build-time diagnostic.
- **V116-02 (P2, namespace pruning silently dropped missing dependencies):** `pickMessages` followed references that existed but ignored genuinely missing message/term targets and missing attributes. A pruned client catalog could therefore contain unresolved placeables.
- **V116-03 (P2, cyclic references were deferred to runtime):** Fluent reports `Cyclic reference` only when the affected pattern is formatted. The checker and pruner previously accepted cyclic message/term graphs, including direct self-references.
- **V116-04 (P2, duplicate Fluent terms were omitted from catalog checks):** duplicate message IDs were reported, but duplicate term IDs were not included in the same diagnostic.

## Fixes

- Parse the effective message and term definitions and collect semantic references with the Fluent AST visitor.
- Report missing message/term references, missing referenced message attributes, valueless message references, and cyclic dependency graphs from `checkCatalogs`.
- Make `pickMessages` reject invalid references and cycles reachable from selected namespaces while continuing to prune unrelated malformed namespaces and preserving the explicit `keepTerms: false` opt-out.
- Include duplicate term IDs in catalog consistency reports.
- Preserve the V115 fixes for dotted namespace normalization, malformed duplicate overrides, locale validation, and fallback-option snapshots.

## Regression coverage

- Added coverage for missing message/term references in every locale, missing message attributes, valueless messages, cross-resource references, effective overrides, duplicate terms, malformed targets, dotted namespaces, reachable/unrelated cycles, self-references, and the term opt-out.

## Verification

- No local tests were run, per repository-owner instruction.
- Generated `dist/` is produced by the CI build and must pass the repository's dist-freshness gate before this PR is considered ready.
- This audit is intentionally kept on a separate branch and is not merged.

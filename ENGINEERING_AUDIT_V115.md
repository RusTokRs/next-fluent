# Engineering audit V115 — 2026-12-08

## Finding

- **V115-01 (P2, unresolved Fluent references escaped catalog validation):** Fluent syntax accepts references to message IDs, term IDs, and message attributes that do not exist. `checkCatalogs` compared only public message keys and never inspected these semantic references. `pickMessages` followed existing IDs but silently ignored genuinely missing targets, and its ID-only collector could not detect a missing referenced attribute or a message that existed only to expose attributes. Those cases reached runtime formatting as unresolved placeables. The checker also did not report duplicate term IDs.
- **V115-02 (P2, dotted namespaces were not pruned using runtime key normalization):** translator key resolution converts dotted namespaces to kebab IDs (`app.nav` → `app-nav`), but `pickMessages` matched the raw namespace string against Fluent IDs. A valid dotted namespace therefore produced an empty client catalog even though the same translator could resolve its messages.
- **V115-03 (P2, cyclic references were deferred to runtime):** Fluent's resolver reports a `Cyclic reference` error only when the affected pattern is formatted. The catalog checker and namespace pruner previously accepted cyclic message/term graphs, including direct self-references, so a page could ship a dependency cycle and fail only for the input that exercised it.

## Fix

- Add one shared AST reference analyzer for message and term references, including message-attribute and valueless-message checks.
- Validate every effective entry in `checkCatalogs`, including the reference locale; preserve last-definition-wins behavior across independently parsed resource arrays.
- Report duplicate term IDs, while keeping terms out of the public translation-key comparison.
- Make `pickMessages` fail closed for missing references in the selected namespace's transitive dependency graph. Respect the explicit `keepTerms: false` opt-out.
- Suppress missing-reference cascades when a referenced declaration is already a parser `Junk` entry; the actionable parse error remains the root diagnostic.
- Normalize dotted namespace selections with the same helper used by translator resolution.
- Detect cycles across effective message/term dependencies, including direct self-references, and fail namespace pruning only when a cycle is reachable from the selected namespace.
- Add regression coverage for missing references, message attributes, valueless messages, cross-resource references, overrides, duplicate terms, malformed targets, dotted namespaces, cycles and the term opt-out.

## Verification

- Source, regression tests, README, changelog and audit index committed to `audit/fluent-reference-integrity`.
- No local tests or build were run, per the repository owner's instruction. Generated `dist/` must be rebuilt from source; CI verification is pending.

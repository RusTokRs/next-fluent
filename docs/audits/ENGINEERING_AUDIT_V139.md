# Engineering audit V139 — 2026-12-09

- V139-01: V138 CI 48306724949 failed all eight test steps on the old V54 failed-rollback expectation (verified Linux job 148312923677). The new direct backup rename intentionally leaves the installed file present on failed restoration. Update the assertion while preserving checks of retained backup data, original inputs and rollback of earlier outputs. Dependency audit passed.
- V139-02: Usage analysis did not follow FTL dependencies and falsely classified shared messages as unused. Traverse exact value/attribute message and term references from recognized live roots across effective definitions, with cycle protection; do not make dead dependencies live. Term IDs remain internal and attribute-only owners are not public value keys.
- V139-03: Nested owner aliases and aggregate attribute lookup could disagree with runtime. Resolve the last-dot owner through the kebab alias and consider all known candidate attribute owners in precedence order. Unknown namespaces and dynamic calls remain heuristic; unused findings are not deletion guarantees.
- V139-04: CLI grouped locale aliases canonically but required exact spelling for --reference. Normalize aliases once for both reports, preserving exact raw names.

Added focused usage and CLI regressions. No agent tests/build run. Main updated directly, generated dist left to CI. V138 and V139 require CI confirmation.

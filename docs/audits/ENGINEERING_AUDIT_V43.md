# Engineering audit V43 — 2026-12-04

## Findings

- V43-01 (P2): JSON message IDs were checked against a display path joined by dots. A literal dotted key and a nested key can have the same display path and normalize to the same Fluent ID, so a duplicate was silently emitted. Reject every repeated emitted ID and explain identical displayed paths.
- V43-02 (P1): Several AST tools concatenated arrays of FTL resources before parsing. The runtime parses each resource independently, so a BOM in a later resource or a continuation crossing a resource boundary could produce different results. Introduce a shared per-resource AST parser for typegen, check, usage and namespace pruning. The no-namespace pickMessages passthrough continues to join text, stripping each resource's leading BOM.
- V43-03 (P2): Catalog check and usage analysis accumulated keys across message overrides, keeping attributes removed by the last definition; namespace pruning also traversed dependencies of obsolete definitions and emitted duplicate messages/terms. Index effective messages and retain only the last definition when pruning. Detect duplicate message IDs even if their values/attributes do not overlap.
- V43-04 (P2): Typegen merged duplicate definitions with a Set plus a linear findIndex lookup for each replacement. A Map replaces that quadratic merge with one pass, followed by the existing deterministic sort.

## Verification

Five focused regressions cover dotted JSON keys, per-resource BOMs and parser boundaries, override-aware checking/usage, pruning references and last-wins declaration arguments. Source changes only; no local tests, lint or typecheck were run at the owner's request. Official build and generated dist synchronization remain outstanding from earlier passes. CI was queued when this pass started. Do not mark the audit closed until the build, check-dist and matrix are confirmed.

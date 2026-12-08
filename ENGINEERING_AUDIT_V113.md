# Engineering audit V113 — 2026-12-08

## Finding

- **V113-01 (P2, incomplete namespace pruning on malformed dependencies):** `pickMessages` rejected unreadable entries only when their IDs directly matched a selected namespace. A valid selected message could reference a malformed message or term in another namespace; the parser represented that dependency as `Junk`, the pruning pass silently omitted it, and the client received a catalog with an unresolved placeable. In addition, `junkEntries` did not recognize malformed term declarations because its identifier pattern required a leading letter.

## Fix

- Index rejected FTL declarations by their message/term IDs and fail pruning when a selected message's transitive reference reaches one of them.
- Recognize leading-hyphen term IDs in parser diagnostics while preserving the existing behavior that unrelated malformed namespaces can be pruned.
- Add regression tests for malformed cross-namespace message and term dependencies, plus a negative control for unrelated malformed entries.

## Verification

- Source, regression tests, generated output, changelog and audit index committed.
- No local tests were run; the repository owner runs tests. CI must verify build, dist freshness, lint, type declarations, unit tests, Edge Runtime, consumer contract, coverage, bundle size and Next.js 15/16 integration.

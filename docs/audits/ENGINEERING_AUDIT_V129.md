# Engineering audit V129 — 2026-12-09

- V129-01: Each long-lived custom-function table previously owned a separate 500-entry LRU, so aggregate retained bundles were unbounded. A shared 500-entry LRU index now evicts entries across all tables; weak references preserve weak ownership and avoid retaining dead tables or their closures. Exact source equality and per-function identities remain required.
- V129-02: Clearing the bundle cache previously changed a generation key but left old custom bundles retained inside live table caches until eviction. Replace the weak ownership map and clear the shared index immediately.
- V129-03: The public low-level bundle cache previously used raw locale spelling and caller-controlled array map/species, potentially caching different catalog content than requested. Canonicalize locale aliases and copy own FTL string data properties without executing array methods or accessors.

V128 CI (48271359368) reported only generated-dist freshness failures across its eight jobs; the subsequent automatic sync commit was 3f0effb. Added focused regression cases for cross-table LRU, clear, canonical aliases, source mutation and malformed arrays. Tests/build not run by the agent. Generated dist awaits CI. Main updated directly; no release or history rewrite.

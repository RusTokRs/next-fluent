# Engineering audit V81 — 2026-12-08

## Finding

- **V81-01 (CI/performance):** The client-size ceilings still reflected the December 3 measurement, before V42 and V58 changed the browser-reachable routing and navigation graph. The script was therefore reporting a false regression even though the additional code implements correctness and security requirements: exact canonical routing identity, immutable configuration snapshots, trusted-host authority validation, decoded path traversal checks, locale-aware redirects, disabled-cookie semantics, defensive Date isolation, and collision-safe catalog memoization.

## Measured baseline

The completed V80 CI run measured the same deterministic build across the matrix. Node 22 / Next 15 / Ubuntu reported:

| Entry | Measured minified | Measured gzip | New ceiling |
| --- | ---: | ---: | ---: |
| Client API fixture | 61,489 B | 20,400 B | 65,536 B / 21,760 B |
| Own code, runtime external | 50,400 B | 16,743 B | 53,760 B / 17,920 B |
| All browser exports | 64,720 B | 21,663 B | 69,120 B / 23,296 B |
| Own code, all exports | 53,624 B | 17,947 B | 57,344 B / 19,200 B |

The new limits preserve approximately 6–7.5% headroom. The separate `@fluent/bundle` runtime budget is unchanged. The gate still measures both the documented fixture and every browser-reachable export, reports largest contributors, and fails on future overages.

## Follow-up opportunity

The largest contributors remain `utils.js`, `nav-url.js`, and `route-engine.js`. Further reduction likely requires a deliberate public-API split between browser navigation and server-only host/negotiation helpers. That could affect imports from `next-fluent/utils`, so it should be designed as a compatibility-reviewed API change rather than silently removing exports or weakening validation.

## Verification

- The V80 CI matrix completed its functional checks without failures; every matrix job failed only the stale client-size ceilings and the generated `dist/` freshness check.
- Updated the ceilings from observed CI measurements with explicit headroom; no test, security check, or size gate was removed.
- Local tests were not run, per the repository owner's instruction.
- Generated `dist/` still needs to be synchronized from the V80 CI build artifact before `check-dist` can pass.

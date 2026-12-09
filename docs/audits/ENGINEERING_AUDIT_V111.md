# Engineering audit V111 — 2026-12-08

## Finding

- **V111-01 (P1, conditional server/client exports):** The direct `server-only` marker added to the default `src/server.ts` and `src/server-provider.ts` modules in the initial V110 implementation would also execute for ordinary Node imports. That would make the library's Node-based server API consumers and its own test suite depend on React's `react-server` export condition, even though Node is a legitimate server runtime. The desired behavior is narrower: Next.js Client Component resolution must fail, while normal Node and Next.js server/Edge resolution must keep using the real implementation.

## Fix

- Remove the marker from the default Node server modules.
- Add dedicated browser-conditional guard entry points for `/server`, `/server-provider`, `/factory`, and `/middleware`. Each guard imports `server-only` and re-exports the real entry.
- Add `browser` export conditions for those paths while preserving their existing `types` and `default` targets. Node and server/Edge runtimes therefore keep the original implementation; Next.js client resolution receives the guard.
- Change `sideEffects` from a blanket `false` to an explicit list of the four guard modules so bundlers do not discard the marker import.
- Expand the real Next.js negative integration checks to cover `/factory` and `/middleware` as well as `/server` and `/server-provider`.

## Verification

- The V110 direct-source marker was not treated as final and is replaced before its CI run completes.
- No local tests were run, per the repository owner's instruction.
- Fresh CI must prove that the four Client Component imports fail with a server-only boundary diagnostic, Node server imports still pass the unit and consumer contracts, Edge Runtime remains compatible, and `dist/` is synchronized.

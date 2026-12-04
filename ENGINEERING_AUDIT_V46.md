# Engineering audit V46 — 2026-12-04

## Findings

- V46-01 (P2): `watchCatalogs()` accepted arbitrary `intervalMs` values and passed them to Node's `setInterval()`. Node clamps delays below 1 ms, non-finite values and values above 2,147,483,647 ms to a 1 ms timer. A configuration typo such as `intervalMs: 0` or `Infinity` therefore turns the catalog watcher into a near-continuous poller and can consume a CPU core.

## Changes

- Validate the polling interval synchronously before creating any watcher or timer.
- Accept only safe integer milliseconds from 1 through 2,147,483,647.
- Reuse the validated value for the poller and document the supported range.
- Add regression coverage for zero, negative, fractional, NaN, infinities, overflow, and both valid boundaries.

## Verification

- Regression test added in `test/audit-v46.test.mjs`; it has not yet been executed.
- Build output in `dist/` remains pending synchronization through the generated-dist CI artifact.
- CI remains intentionally ignored while queued; this finding is not marked closed until build and tests are observed passing.

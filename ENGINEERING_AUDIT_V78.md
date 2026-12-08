# Engineering audit V78 — 2026-12-08

## Finding and change

- **V78-01:** The final `check-dist` diff showed duplicate adjacent JSDoc comments before `collectCallSites` in `src/usage.ts`. The duplicate propagated into `dist/usage.d.ts` even though the public declaration signature was unchanged. Remove the duplicate source comment so generated declarations remain clean.

## Verification

Source correction committed. The generated JS still needs synchronization; the next CI check will verify both usage outputs. No API signature changed.

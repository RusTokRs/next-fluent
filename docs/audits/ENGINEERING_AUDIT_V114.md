# Engineering audit V114 — 2026-12-08

## Finding

- **V114-01 (P2, mutable namespace selection across an asynchronous provider boundary):** `FluentServerProvider` passed the caller's namespace array to `getRequestConfigSnapshot`, awaited the request loader, and only then reused the original array for catalog pruning. The loader's cache key had already snapshotted the original selection, but a caller mutation during the await could make pruning select a different namespace. The serialized messages could therefore disagree with the selection used to load them.

## Fix

- Normalize and freeze the namespace selection at the start of `FluentServerProvider`, before its first await.
- Reuse that exact snapshot for the primary loader, fallback loader, and both catalog-pruning passes.
- Add a deferred-loader regression test that mutates the caller-owned array while the provider is awaiting it.

## Verification

- Source, regression test, generated output, changelog and audit index committed.
- Local tests were not run per the repository owner's instruction. GitHub Actions run `48112911728` passed all 8 Node 22/24 × Next 15/16 × Ubuntu/Windows matrix jobs, including the deferred-loader regression, 929/929 tests on Ubuntu and generated `dist/` synchronization.

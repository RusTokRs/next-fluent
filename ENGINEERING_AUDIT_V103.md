# Engineering audit V103 — 2026-12-08

## Finding

- **V103-01 (P2, catalog discovery):** `collectCatalogFiles()` followed file symlinks, but swallowed every `statSync()` error. A broken link is legitimately absent and can be skipped; a link whose target cannot be inspected because of permissions or an I/O failure is different. Silently dropping that catalog can produce incomplete catalog comparisons and generated declarations without explaining which input was omitted.

## Fix

- Skip only broken/non-resolvable symlinks (`ENOENT`, `ENOTDIR`, `ELOOP`).
- Surface other inspection failures with the catalog symlink path and original cause.
- Add a regression test that injects `EACCES` for a valid file symlink and asserts catalog discovery fails rather than returning an incomplete list.
- Document the catalog symlink behavior in the README and changelog.

## Verification

- Source, regression test, README, changelog, and audit index committed directly to `main`.
- Tests were not run here, per the repository owner's instruction that they run tests themselves.
- CI must rebuild and synchronize the generated `dist/` artifacts before the pass can be considered verified.

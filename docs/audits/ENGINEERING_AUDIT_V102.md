# Engineering audit V102 — 2026-12-08

## Finding

- **V102-01 (P2, catalog usage analysis):** `collectSourceFiles()` swallowed every `readdirSync()`, `statSync()`, and `realpathSync()` failure while walking source trees. If a nested source directory was unreadable, `check --usage` silently omitted its call sites and reported the associated live translation keys as unused. Those warnings are advertised as safe-delete candidates, so acting on an incomplete scan could remove translations still used by the application.

## Fix

- Fail the scan with the affected path when a source directory cannot be read.
- Propagate path-resolution and permission errors instead of treating them as an empty subtree; only skip broken symlinks and symlink loops that cannot contain readable source files.
- Add a regression test that injects an `EACCES` failure for a nested source directory and asserts the scanner fails instead of returning a partial file list.
- Document the fail-closed behavior.

## Verification

- Source, regression test, README, changelog, and audit index committed directly to `main`.
- Tests were not run here, per the repository owner's instruction that they run tests themselves.
- CI must rebuild and synchronize the generated `dist/` artifacts before the pass can be considered verified.

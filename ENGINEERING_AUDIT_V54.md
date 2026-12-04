# Engineering audit V54 — 2026-12-04

## Scope

Follow-up to the pseudo output hardening in V53. This pass covers failures during a multi-catalog write, after all catalog content has already been generated.

## Findings

- V54-01 (P1): The CLI generated all pseudo-localized content in memory, but then replaced destination files one at a time without retaining previous versions. If a later write/rename failed (for example, due to an I/O or permission error), earlier catalogs remained updated while later catalogs remained old. The output tree was left in a mixed state.

## Changes

- Create missing output parent directories, resolve and validate every destination, and stage every generated catalog in a private same-filesystem temporary directory before committing any output.
- Keep each pre-existing destination as a same-filesystem hard-link backup (with a copy fallback when hard links are unavailable) until every replacement succeeds; preserve its permission bits on the staged replacement.
- Replace each destination directly with a same-filesystem rename so readers do not observe a missing-file gap. If a commit operation fails, walk attempted replacements in reverse order, remove newly installed outputs, and restore previous files.
- If rollback itself fails, preserve the transaction directories and include their locations in the CLI error so recovery data is not silently deleted.
- Add child-process failure-injection regressions proving that a later rename failure removes an earlier newly created output and restores a previous destination, and that a failed rollback retains the original backup for manual recovery.

## Limitations

- Each individual replacement is atomic on its filesystem, and ordinary reported commit failures trigger best-effort rollback. A set of independent filesystem paths cannot be made crash-atomic by sequential renames: a process or machine crash during commit may expose a partially installed set. Durable crash recovery would require a persistent transaction journal and a recovery command, which are not introduced here.

## Verification

- Regressions added in `test/audit-v54.test.mjs` for both successful rollback and failed-rollback recovery preservation; they have not been run locally by this agent, per the owner's instruction.
- The current CI run is already executing against the preceding commit and does not include this change. A fresh CI run will be triggered by this commit; no test result is claimed here.
- `dist/` does not need a manual edit for this CLI-only change. The source-of-truth CLI file is `bin/next-fluent.mjs`.

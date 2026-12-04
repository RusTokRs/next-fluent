# Engineering audit V52 — 2026-12-04

## Findings

- V52-01 (P1): The shared typegen writer validated the output path and then called `writeFileSync()` directly. A concurrent process could replace that path with a hard link to an input catalog between validation and the open/truncate operation, causing the catalog inode to be truncated despite the guard.

## Changes

- Write declarations to a unique temporary file in the resolved destination directory, then atomically rename it over the destination entry.
- Revalidate the resolved destination immediately before staging the write; rename replaces a late symlink/hard-link entry instead of following it.
- Preserve existing destination permission bits when replacing a file.
- Add a race-injection regression that swaps the destination to a hard link immediately before rename and verifies the catalog remains intact.

## Verification

- Regression test added in `test/audit-v52.test.mjs`; it has not yet been executed.
- Build output in `dist/` remains pending synchronization through the generated-dist CI artifact.
- CI remains intentionally ignored while queued; this finding is not marked closed until build and tests are observed passing.

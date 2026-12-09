# Engineering audit V45 — 2026-12-04

## Findings

- V45-01 (P1): V44 protected the CLI's initial typegen command, but the shared public `writeTypeDeclarations()` writer did not validate its output. Direct API calls, Next plugin startup and watcher regenerations could write declaration text through a symlink or hard link to an input `.ftl`/`.json` catalog, or target a catalog extension directly. This left the destructive path reachable outside the CLI.

## Changes

- Added a shared guard inside `writeTypeDeclarations()` and revalidate again immediately before the write, so direct API calls, plugin startup and watcher regenerations receive the same protection.
- Reject `.ftl` and `.json` output extensions.
- Resolve existing symlinks (including parent-directory symlinks), reject dangling output symlinks, and compare both physical paths and device/inode identities to catch hard links.
- Reject non-regular output targets.
- Added regressions for direct API calls, hard-link and symlink aliases, watcher regeneration, and Next plugin startup.

## Verification

- Regression tests added in `test/audit-v45.test.mjs`; they have not yet been executed.
- The local environment has no repository clone and cannot resolve GitHub for a clone, so the required build and generated `dist/` synchronization cannot be run locally.
- CI is intentionally not being used as a blocker while its runs remain queued. The workflow captures the generated `dist/` from the designated Ubuntu matrix job so the exact build output can be committed once a runner executes.
- Do not mark V45 closed until the build output is synchronized and the relevant tests pass.

# Engineering audit V56 — 2026-12-04

## Scope

Follow-up to the V52–V54 catalog-output hardening. This pass consolidates the typegen and pseudo filesystem write paths after identifying duplicated path validation, staging, permission preservation, rename, and cleanup logic.

## Findings

- V56-01 (P2): The public typegen writer in `catalog-io.ts` and the `pseudo` CLI independently implemented physical-path resolution, hard-link identity checks, temporary-file creation, permission copying, same-filesystem rename, and cleanup. V52, V53, and V54 had to harden these separate implementations in successive passes. The duplication made future security fixes easy to apply to one path but miss the other.
- V56-02 (P2): Pseudo preflight rejected exact duplicate destinations but not ancestor/descendant destination pairs. A source file such as `a.json` and a nested catalog under a source directory named `a.ftl/` can map to both `pseudo/a.ftl` and `pseudo/a.ftl/b.ftl`. The writer eventually failed when the parent path became a directory, but only after creating part of the output tree.

## Changes

- Add an internal Node-only `catalog-output.ts` module. It centralizes physical path resolution, conservative path comparison, file identity checks, duplicate/overlapping-output detection, and input-tree protection for both typegen and pseudo.
- Reject ancestor/descendant output path conflicts during preflight, before creating any output directories; add a CLI regression for the file-versus-nested-directory mapping.
- Share the staged-output primitive between typegen and pseudo: exclusive temporary-file creation in the destination directory, previous permission preservation, same-filesystem rename, and temporary-directory cleanup.
- Move the pseudo multi-file transaction into the shared module while retaining its all-files staging, hard-link/copy backups, reverse-order rollback, and recovery-directory preservation when rollback fails.
- Make `catalog-io.ts` and the CLI consume the internal helper module. No new public package export is added.
- Keep the V52/V53/V54 failure-injection behavior intact: the same filesystem methods remain the replacement boundary, and pseudo staging/backup filenames remain stable for the regression harness.

## Verification

- Source and test changes are committed; no tests or build were run locally by this agent, per the owner's instruction.
- The previous CI run exposed an ESLint `no-base-to-string` failure in the V55 formatter fallback. The fallback has been narrowed to primitive values, and hostile iterator access is checked through `Reflect.get`; the current refactor still requires a fresh build, generated `dist/` synchronization, and the complete CI matrix.
- Multi-file pseudo writes remain rollback-capable for reported filesystem errors, not crash-atomic across process or machine failure.
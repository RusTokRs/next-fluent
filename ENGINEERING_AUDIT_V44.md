# Engineering audit V44 — 2026-12-04

## Findings

- V44-01 (P1): Pseudo-localization checked lexical paths and compared each output only with its own source. A directory junction/symlink or hard link could overwrite an input catalog (including a different input) or collapse distinct outputs into one inode. Preflight all destinations against all physical input paths and file identities; reject output aliases, nested physical output directories and dangling links before writes.
- V44-02 (P1): CLI typegen could overwrite its own source catalog or an existing file alias. Reject catalog output extensions and input aliases at startup. The lower-level public writeTypeDeclarations and plugin/watch regeneration still need equivalent per-write validation; this pass deliberately does not change src or generated dist without the required build.
- V44-03 (P2): Empty equals-form option values silently selected defaults; usage-specific options could be ignored without check --usage. Reject both and document the repeatable ignore flag in help.

## Verification and limitations

Five regression tests added to the CLI suite; not run at the owner's request. This is a focused CLI pass, not an exhaustive audit. The official build cannot be run in the available environment (repository clone DNS failure). No generated artifacts were manually edited. Earlier dist synchronization remains outstanding. The preflight is not a filesystem transaction and does not protect against concurrent path replacement after validation. Do not mark the audit closed until verification is complete.

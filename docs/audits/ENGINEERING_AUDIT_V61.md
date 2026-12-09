# Engineering audit V61 — 2026-12-08

## Scope

Follow-up to V60 on main at `935f137c314564e83b80609ad74326177762cdd6`. Reviewed the CLI command dispatcher, source discovery, input/output path handling, prior coverage diagnostics, and selected formatter/catalog error paths.

## Findings

- **V61-01 (P2):** Command-incompatible options were parsed successfully and ignored. For example, `check --watch` performed only a one-off check, and `typegen --usage` generated declarations without checking usage. Reject unsupported combinations before filesystem operations; retain the existing `check --usage` dependency checks.
- **V61-02 (P2):** `collectSourceFiles` deduplicated a real path within one directory walk, but the CLI concatenated results across default roots. An app exposed via another root (such as a symlink from `src` to `app`) duplicated diagnostic entries and dynamic-site counts. Deduplicate real paths across roots; preserve the first reported path and report read failures instead of an unhandled exception.
- **V61-03 (P2/P3):** CLI collection and stat failures could escape the guarded error path; special filesystem nodes were accepted by input discovery. Validate the resolved input as a regular file or directory and guard collection/usage reads. Directory pseudo generation also accepted uppercase `.FTL` output paths despite rejecting lowercase `.ftl`; apply the same check case-insensitively.
- **V61-04 (coverage):** Add focused regression and boundary assertions for the CLI and existing Intl/Fluent/catalog fallback contracts. The observed V59 CI run (47996671564) passed the independent middleware coverage gate and unit suite, but global coverage was 96.80% lines / 92.88% branches / 98.65% functions versus 97% / 93% / 96.5%. No coverage threshold or CI gate was changed.

## Verification

- Tests were added but not run locally, per the repository owner's instruction. No post-change coverage number is claimed.
- Changes are confined to the shipped CLI, tests, and documentation; no generated runtime modules or declaration files were changed in this pass, so it does not introduce dist changes. Any pending V60 artifact synchronization is a separate matter.
- A full green CI result and comprehensive repository-wide correctness remain unverified. Suggested follow-up: strengthen usage analysis's dynamic-site and identifier handling in a separately verified runtime change.

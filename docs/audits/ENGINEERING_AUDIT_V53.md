# Engineering audit V53 — 2026-12-04

## Scope

Focused follow-up to the CLI output preflight in V44 and the atomic typegen writer in V52.

## Findings

- V53-01 (P1): The `pseudo` CLI validated every output path once, generated all content, and then wrote each destination with `writeFileSync()`. A concurrent process could replace an output with a symlink or hard link to an input catalog after preflight but before the open/truncate operation. The earlier typegen fix did not cover this separate CLI writer.

## Changes

- Resolve each destination to its physical path and revalidate the complete output set against every input catalog and against other destinations immediately before staging that file.
- Write to a unique temporary file in a private subdirectory under the destination directory (on the same filesystem) and atomically rename it over the resolved destination. A late symlink/hard-link substitution is replaced as a directory entry instead of being followed.
- Preserve the existing regular file's permission bits when replacing a generated output.
- Add a child-process regression that injects a hard link to the source catalog at the exact `renameSync()` boundary and verifies the source remains unchanged.

## Verification

- Regression added in `test/audit-v53.test.mjs`; it has not been executed at the owner's request.
- Generated `dist/` artifacts were synchronized from the CI build artifact in commit `6ba3d59739cf0249a0bba8a2f805f8266be6d5ef`. The subsequent CI run passed build, `check-dist`, ESLint, TypeScript, generated consumer types, and consumer contract before entering the test suite. This agent did not run tests locally, per the owner's instruction.
- The finding is implemented; the audit remains open pending completion of the CI test and integration matrix.

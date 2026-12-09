# Engineering audit V35 — 2026-12-04

## Finding

### V35-01 — P2: The documented Next 16 integration command used a POSIX-only environment assignment

The `test:next:16` npm script was defined as `NEXT_FLUENT_NEXT_VERSION=16 node ...`. POSIX shells accept this syntax, but Windows `cmd.exe` treats the assignment as a command name. The repository's CI matrix tests Next 16 on Windows by installing the major in a separate workflow step, so the matrix did not exercise the documented local `npm run check` path on Windows. The README promises that `npm run check` runs the integration fixture against both Next 15 and 16, but that command was not portable to Windows.

Fix: move the environment assignment into `scripts/test-next16.mjs`, which sets `process.env.NEXT_FLUENT_NEXT_VERSION` and imports the existing integration harness. The npm script now invokes Node directly and is shell-independent. Added a regression test that guards the package script and wrapper contract. No dependency was added.

## Verification status

- Added `test/audit-v35.test.mjs` for the cross-platform npm script contract.
- No local tests, typecheck, or lint commands were run; the repository owner runs local tests.
- GitHub Actions will run the full matrix after this commit; do not mark this pass closed until its result is observed.

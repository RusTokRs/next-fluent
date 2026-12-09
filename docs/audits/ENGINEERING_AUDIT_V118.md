# Engineering audit V118 — 2026-12-08

## Findings and fixes

- **V118-01 (P2, truncated CLI reports):** `next-fluent check` called `process.exit()` immediately after printing its report. When stdout is a pipe, Node can still have pending asynchronous writes, truncating large reports and invalidating JSON. Set `process.exitCode` instead and let the process drain naturally, preserving the existing exit status contract.
- **V118-02 (P2, ambiguous release ref):** the manual publication guard compared only `GITHUB_REF_NAME` with `main`. GitHub allows a tag and branch to share a name; a tag called `main` could pass that check. Require `GITHUB_REF_TYPE=branch` as well. Dry runs remain available for other refs.

## Regression coverage

- Capture a large JSON and human-readable catalog report through piped stdout; verify every missing key, the final summary and the failure exit code.
- Reject same-named tags and missing ref types for real manual publishes, while preserving main-branch publishing and tag dry runs.

## Verification

- No local tests were run at the owner's request.
- Local cloning was unavailable because the execution environment could not resolve github.com. Changes were applied through the GitHub connector.
- No changes to src/ or generated dist/ were needed. No publication or release was initiated.
- CI verification remains pending. This pass is scoped to the CLI and release preflight, not a claim that the entire library is defect-free.

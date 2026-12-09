# Engineering audit V106 — 2026-12-08

## Finding

- **V106-01 (P1, npm release provenance):** The Publish workflow accepted a GitHub Release whenever its tag name matched `v<package.json version>`. A release event identifies a tag, not the branch that contains its commit; the preflight compared the tag name and `GITHUB_REF_NAME` but never checked whether the tagged commit was reachable from `main`. A correctly named tag created on an unmerged feature branch could therefore pass the release preflight and publish an unreviewed tree.

## Fix

- Fetch full Git history in the Publish workflow so the ancestry check has both the release tag and `origin/main`.
- Before publishing a GitHub Release, require `HEAD` (the checked-out tag commit) to be an ancestor of `refs/remotes/origin/main`.
- Keep manual publication behavior unchanged: real manual publishes must run from `main`, and dry-runs may run from other refs.
- Extend release-preflight tests with a temporary Git repository: a tag on main history is accepted, while a correctly named tag on an unmerged feature branch is rejected.

## Verification

- Release preflight, Publish workflow, regression tests, and audit index committed directly to `main`.
- Tests were not run locally, per the repository owner's instruction.
- The CI unit-test job and publish-time `npm run check` will verify the new release ancestry gate.

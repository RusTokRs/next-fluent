# Engineering audit V92 — 2026-12-08

## Finding

- **V92-01 (P1, release safety):** The Publish workflow accepted any published GitHub Release tag and would publish the version in `package.json` without checking that the tag matched it. A manually dispatched real publish could also be run from a non-main ref, despite the repository's documented release-from-main policy. This could produce a release whose GitHub tag, release notes and npm version disagree, or publish code that never landed on main.

## Fix

- Add a preflight that requires release tag `v<package.json version>` and checks the event ref matches that tag.
- Require manual non-dry-run publication to use `main`; dry-runs remain available from feature branches.
- Add subprocess regression tests for matching/mismatching release tags, manual branch publication and feature-branch dry-runs.

## Verification

- Static review only; tests and workflow dispatch were not run.
- CI will execute the preflight tests. No npm publish or GitHub Release was created.

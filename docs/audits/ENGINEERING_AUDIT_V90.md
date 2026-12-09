# Engineering audit V90 — 2026-12-08

## Finding

- **V90-01 (P2, CI maintenance and supply-chain hardening):** The repository's workflows referenced `actions/checkout@v4`, `actions/setup-node@v4`, and `actions/upload-artifact@v4`. GitHub's runner log now warns that these action releases target the deprecated Node 20 runtime and are being forced onto Node 24. Mutable major tags also do not pin the exact action implementation used by a release workflow.

## Fix

- Upgrade checkout to v7.0.1 (`3d3c42e5aac5ba805825da76410c181273ba90b1`), setup-node to v7.2.0 (`8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`) and upload-artifact to v7.0.2 (`cf430e030ddbb5b0abf93d22962f4752f3646cd9`), pinned to their immutable commit SHAs in all workflows.
- Pin npm 11.6.2 in the dependency security audit workflow, matching CI and Publish.
- Keep Dependabot's GitHub Actions ecosystem enabled so immutable references can be updated through reviewable PRs.

## Verification

- Verified each pinned SHA against the corresponding public GitHub release tag and confirmed all three action manifests use Node 24.
- No tests or builds were run. The next CI run will validate the action upgrades on Ubuntu and Windows.

# Engineering audit V107 — 2026-12-08

## Finding

- **V107-01 (P1, npm package identity / release blocker):** The repository currently declares the unscoped package name `next-fluent`, but that name is already registered in the public npm ecosystem by a different project/maintainer. The npm.io registry index currently reports `next-fluent@0.3.1`, published three years ago, marked deprecated, with author Gioele De Vitti / maintainer `devgioele`; its linked source repository is `devgioele/next-fluent`. The current repository is a separate repository owned by `RusTokRs`, not a GitHub fork of that source. Publishing this package under the same unscoped name is therefore not available without control/transfer from the existing npm owner.

## Recommendation

- Do not attempt `npm publish` with the current `name: "next-fluent"`.
- Choose a new unscoped name or an organization/user scope, or obtain package ownership/access from the existing maintainer.
- After the owner confirms the final name, update `package.json`, `package-lock.json`, package self-reference checks, documentation, and release workflow as needed; then rerun the packed-consumer contract and release dry-run.
- No package rename was made in this pass because the final public name is an owner decision.

## Verification

- Public npm package index and its linked GitHub repository inspected on 2026-12-08.
- Repository metadata confirms `RusTokRs/next-fluent` is not marked as a fork and has a different owner.
- No package was published and no release was created.

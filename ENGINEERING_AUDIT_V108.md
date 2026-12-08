# Engineering audit V108 — 2026-12-08

## Decision

The repository owner confirmed the public package identity:

- npm package: `@rustokrs/next-fluent`
- project / GitHub repository name: `next-fluent`
- CLI executable: `next-fluent`

## Changes

- Update `package.json` and both package-name fields in lockfile v3.
- Change all current consumer-facing import examples and integration fixtures to `@rustokrs/next-fluent` and its subpaths.
- Change the plugin's virtual self-reference from `next-fluent/config` to `@rustokrs/next-fluent/config` for Webpack and Turbopack.
- Update the installed-consumer contract, Server/Client negative-build checks, both Next.js fixture symlinks, static usage-analyzer module recognition, size-budget entrypoints, historical regression fixtures, README, migration guide, contributor instructions, and changelog.
- Add a package-identity regression test and make release preflight reject any manifest name other than `@rustokrs/next-fluent` or a non-public scoped publish configuration.
- Preserve the executable name `next-fluent`, GitHub repository URL, product branding, and existing routing/header names. They are not npm package specifiers.

## Release requirements still outstanding

- Rebuild and synchronize tracked `dist/` from the updated source; generated files must not be edited by hand.
- Confirm the npm account or organization controls the `@rustokrs` scope.
- Configure npm Trusted Publishing for the exact package `@rustokrs/next-fluent` (or provide an authorized token).
- Run the full CI and the publish workflow dry-run against the scoped package.

## Verification

- Manifest, lockfile, source alias, consumer contract, README, migration guide, and all current Next.js fixture imports were inspected after the rename.
- No current unscoped package import specifiers remain in the inspected source, scripts, tests, docs, consumer harness, or fixtures. Historical changelog and audit entries retain the package name that was in use when those records were written.
- The first GitHub CI pass exposed two rename omissions: the server's virtual-config dynamic import and the consumer harness temp-directory prefix. It also exposed old package specifiers in the usage analyzer, size budget, and historical regression fixtures. These have now been updated.
- On Node 24 / Next.js 15 / Ubuntu, the scoped consumer contract, full unit suite, coverage floor, Edge Runtime check, real Next.js consumer build, and client bundle budgets all passed. The only failure in that run was the expected stale generated `dist/` check; its exact CI-generated diff was applied to the tracked files. A fresh CI run after that sync is pending.
- No local tests were run, per the repository owner's instruction.
- No npm package was published and no release was created.
- The tracked `dist/` files were synchronized from the exact output diff produced by the successful CI build for the scoped source. A fresh full CI run on the synchronized commit must still pass `check-dist` and the complete matrix.

# Engineering audit V94 — 2026-12-08

## Finding

- **V94-01 (P2, package export contract):** The consumer contract verified the default root entry and explicit `next-fluent/server` subpath, but never exercised the conditional root `react-server` export. A broken `exports` condition or stale `index-server.d.ts` could therefore ship while all current consumer checks remained green. It also did not assert that server-only APIs stay out of the default/browser root facade.

## Fix

- Add a negative type assertion that `getMessages` is not exported by the default root entry.
- Add a bundler-resolution consumer typecheck with `customConditions: ['react-server']`, matching Next.js's application resolver that imports `getMessages`, `getTranslations`, and `FluentServerProvider` from the package root.
- Keep both checks against the actual packed-and-installed npm tarball introduced in V88.

## Verification

- Static inspection only; tests and build were not run.
- The full CI consumer contract will verify both condition branches on the next run.

# Engineering audit V89 — 2026-12-08

## Finding

- **V89-01 (P1, release reproducibility):** Publish used the npm version bundled with Node 22.x rather than the pinned npm 11.6.2 used by CI. This leaves the documented OIDC path dependent on the runner's default npm version (trusted publishing requires npm 11.5.1 or later).

## Fix

- Pin npm 11.6.2 in Publish before `npm ci`; remove the shared npm cache from the privileged release job. Retain the full check, lifecycle gates and provenance.

## Verification

- Static inspection and npm trusted-publisher documentation only. No tests, builds, workflow dispatch or publish operations were performed.
- The ownership and availability of the npm package name remain to be verified against the registry by the owner; an existing unrelated GitHub project uses the same name.

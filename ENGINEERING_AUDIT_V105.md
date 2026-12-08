# Engineering audit V105 — 2026-12-08

## Finding

- **V105-01 (P2, Server/Client module boundary coverage):** The package verifies that the default `next-fluent` root does not expose server-only APIs, and its real Next.js fixture uses `next-fluent/server` and `next-fluent/server-provider` only from Server Components. However, no integration test attempted to import either explicit server subpath from a `'use client'` module. That left a distinct consumer-facing boundary unverified: the export-map type assertion alone cannot prove that Next's client compiler rejects those dependency graphs.

## Fix

- Add a negative integration build for `next-fluent/server` imported from a Client Component.
- Add a second negative integration build for `next-fluent/server-provider` imported from a Client Component.
- Require the build to fail for a Server/Client boundary diagnostic, not merely for an arbitrary build error.
- Run the additional negative builds once per CI run (Ubuntu, Node 22, Next.js 16) to avoid multiplying integration-build time across the full matrix.
- Enable the same check in `npm run check` through the Next.js 16 integration wrapper, so the publish workflow cannot bypass this boundary gate.
- Restore the original valid fixture source after the negative checks.

## Verification

- Integration script and CI workflow updated directly on `main`.
- Tests were not run locally, per the repository owner's instruction.
- The CI matrix will execute the negative builds on its designated Next.js 16 Ubuntu job; the result determines whether Next.js already rejects both explicit subpaths or whether an implementation-level poison-pill boundary is still required.

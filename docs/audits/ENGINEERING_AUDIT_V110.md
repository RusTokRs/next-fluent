# Engineering audit V110 — 2026-12-08

## Finding

- **V110-01 (P1, Server/Client boundary):** The explicit `@rustokrs/next-fluent/server` and `@rustokrs/next-fluent/server-provider` subpaths were not marked server-only. The designated Next.js 16 / Node 22 / Ubuntu integration check imported each from a `'use client'` module; the first negative build unexpectedly succeeded, allowing server request APIs and an async Server Component into the client module graph. The existing negative integration test correctly failed the CI job.

## Fix

- Add `import 'server-only'` to `src/server.ts` and `src/server-provider.ts`. Next.js handles this marker at compile time and emits a build-time boundary error when either server entry is pulled into a Client Component.
- Preserve the root browser-safe export and the `react-server` conditional export; the guard applies to the explicit server subpaths and their transitive consumers.
- Document the supported server/client entry-point boundary in the README and changelog.
- Keep both real Next.js negative integration builds in the CI gate; do not weaken the assertion.

## Verification

- CI run `48091529192` passed build, lint, typecheck, generated types, consumer contract, unit tests, Edge Runtime, coverage and `check-dist` in the completed matrix jobs. The designated Node 22 / Next.js 16 / Ubuntu integration job failed only because the explicit server subpath unexpectedly compiled in a Client Component; this is the defect fixed here.
- No local tests were run, per the repository owner's instruction.
- A fresh CI run must verify both negative builds now fail with the Server/Client boundary diagnostic across the supported Next.js 16 integration path and complete the remaining matrix.

# Engineering audit V105 — 2026-12-08

## Finding

- **V105-01 (P2, Server/Client module boundary):** The package verified that the default root is browser-safe and that the real fixture uses explicit server subpaths from Server Components, but it did not enforce those explicit subpaths as server-only. The first designated Next.js 16 Ubuntu integration run confirmed the defect: importing either `@rustokrs/next-fluent/server` or `@rustokrs/next-fluent/server-provider` from a `'use client'` module could still build successfully. The negative integration check correctly failed the job rather than accepting this boundary leak.

## Fix

- Add a negative integration build for `next-fluent/server` imported from a Client Component.
- Add a second negative integration build for `next-fluent/server-provider` imported from a Client Component.
- Require the build to fail for a Server/Client boundary diagnostic, not merely for an arbitrary build error.
- When the first CI run showed that both subpaths still built successfully, add browser-conditional guard entry points containing the Next.js `server-only` marker. Keep the marker out of the default Node server modules so direct Node server consumers and the library's own Node tests remain usable. See V111.
- When the first CI run showed that both subpaths still built successfully, add the Next.js `server-only` marker to `src/server.ts` and `src/server-provider.ts`. See V110.
- Run the additional negative builds once per CI run (Ubuntu, Node 22, Next.js 16) to avoid multiplying integration-build time across the full matrix.
- Enable the same check in `npm run check` through the Next.js 16 integration wrapper, so the publish workflow cannot bypass this boundary gate.
- Restore the original valid fixture source after the negative checks.

## Verification

- Integration script and CI workflow updated directly on `main`.
- Tests were not run locally, per the repository owner's instruction.
- CI run `48091529192` proved the negative checks were necessary: the Node 22 / Next.js 16 / Ubuntu consumer build accepted the unmarked server subpaths and correctly failed the integration gate. The V110 marker fix is committed; a fresh matrix must verify that both negative builds now fail for the intended diagnostic.

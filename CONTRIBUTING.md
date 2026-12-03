# Contributing to next-fluent

## Development setup

```bash
npm ci
npm run build     # transpiles src/*.ts → dist/*.js (committed, see below)
npm test          # node:test suite
```

`npm run check` runs the core build, dist sync, lint, both typechecks, edge-runtime
check, unit tests, coverage, size budgets, generated consumer types and production
Next.js fixture builds against Next 15 and 16. CI additionally runs the multi-domain
browser regression and separate full/production dependency audits.

Useful subsets:

| Command | What it verifies |
| --- | --- |
| `npm run lint` | ESLint, including `react-hooks/rules-of-hooks` as an error |
| `npm run typecheck` | TypeScript 7 `tsc --noEmit` over `src/` |
| `npm run typecheck:ts6` | TypeScript 6 compatibility typecheck used by `typescript-eslint` |
| `npm run test:types` | `next-fluent typegen` over a real catalog + `tsc` on a consumer file |
| `npm run test:edge` | the middleware graph contains no Node-only code and runs on a Web `Request` |
| `npm run size` | minified/gzip budgets for the client entries |
| `npm run test:next` | builds and boots the fixture app, asserts the prerender manifest and response headers |
| `npm run test:next:browser` | the same, plus hydration in Chromium (requires `npx playwright install chromium`) |
| `npm run test:next:domains` | Chromium against three HTTPS domains: prefix strategies, custom prefixes, basePath, locale cookies, route precedence, Link/router navigation and hreflang |

### Multi-domain browser regression

Requires OpenSSL and Chromium (on Linux: `npx playwright install --with-deps chromium`).
Run `npm run test:next:domains`, or
`NEXT_FLUENT_NEXT_VERSION=16 npm run test:next:domains` to install and test a
separate Next.js major in the disposable fixture. CI runs this on Linux/Node 22
against both Next 15 and 16. It is separate from `npm run check` so non-browser
checks do not require downloading Chromium.

The harness overlays `test/fixtures/domain-app` onto the standard fixture,
builds a production app, and runs a local TLS reverse proxy on a random port.
Chromium resolves `*.next-fluent.test` locally via a resolver rule; no DNS or
`/etc/hosts` changes are needed. Temporary certificates, builds, browser contexts
and servers are cleaned up on success or failure. `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`
can select an already-installed compatible Chromium in restricted environments.

### CI matrix and dependency security

CI verifies Node.js 22 and 24, Next.js 15 and 16, on both Ubuntu and Windows.
The multi-domain Chromium regression runs on Ubuntu for both supported Next.js
majors. A separate CI job runs `npm audit` for the full dependency tree and
`npm audit --omit=dev` for production dependencies; either audit must be clean.

Dependabot groups major, minor and patch updates for npm and GitHub Actions.
Major updates still require the compatibility matrix and peer-dependency review
before they are merged.

### TypeScript toolchain

The development typecheck uses TypeScript 7.0.2 through the `@typescript/native`
package alias (`tsc`). TypeScript 6.0.2 is installed under the `typescript` alias
and exposed as `tsc6` only for the compiler API consumed by `typescript-eslint`;
the parser does not yet support the TypeScript 7.0 API. CI pins npm 11.6.2 on
Node.js 22 and 24 so npm's lockfile resolution is identical across the matrix.
Both compilers are checked in CI: `npm run typecheck` uses TypeScript 7 and
`npm run typecheck:ts6` verifies the compatibility compiler used by ESLint.
The generated consumer types are also checked with TypeScript 7.

## `dist/` is committed

`dist/` is checked in so the package can be consumed straight from the
repository, and CI fails when it drifts (`git diff --exit-code dist/`).
After changing `src/`, run `npm run build` and commit the result.

## Writing tests

- Tests live in `test/*.test.mjs` and import from `../dist/*.js` — they exercise
  the shipped build, not the sources.
- Prefer the public entry points (`dist/server.js`, `dist/client.js`,
  `dist/middleware.js`) over internals.
- Client paths that need React are rendered with `react-dom/server`
  (`renderToStaticMarkup`), which keeps the suite runnable without a browser.
- Every fix gets a regression test that fails without the fix. When the failure
  mode is a silent fallback, assert on the reported error
  (`onError` / `FluentErrorCode`), not just on the returned string.

## Architecture notes that are easy to break

- **Module boundaries are load-bearing.** `src/index-browser.ts` must stay free
  of `node:*` imports and of `@fluent/syntax` (used by `pseudo.ts`, `typegen.ts`,
  `pick-messages.ts`, `check.ts`, `catalog-io.ts`). `npm run size` and
  `npm run test:edge` guard this.
- **One module instance per realm.** `scripts/build.mjs` transpiles each file
  separately instead of bundling, so caches and the request-config global are
  shared across entry points. Do not switch to a bundled build.
- **Routing definitions are snapshots.** `defineRouting()` copies and freezes
  supported nested configuration, but never freezes caller-owned containers.
  Regression tests mutate the original data after configuration; keep that
  isolation and the readonly return types when adding settings. The browser
  fixture also mutates its source prefix/pathname dictionaries before use.
- **Public prefixes are not `[locale]` values.** `/lang/ru/o-nas` must rewrite
  to `/ru/about`, not `/lang/ru/about`. Rewrites use the original Next request
  origin, while redirects and alternates use the public host. NextRequest keeps
  `basePath` separately from `nextUrl.pathname`.
- **The middleware runs twice per rewritten request.** The rewrite signal header
  is what stops the second pass from canonicalizing its own rewrite target; it
  is only honoured where a loop is otherwise possible.
- **Bidi isolation marks.** Fluent inserts U+2068/U+2069 around placeables.
  Tests that compare strings should strip them (`value.replace(/[\u2068\u2069]/g, '')`)
  rather than disabling `useIsolating`, so the default path stays covered.

## Release checklist

1. `npm run check` passes locally.
2. Update `CHANGELOG.md`.
3. Bump the version in `package.json`, commit, tag, push.

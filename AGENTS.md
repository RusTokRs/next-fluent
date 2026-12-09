# AGENTS.md

Repository-wide instructions for contributors and coding agents. These rules apply to the entire repository unless a more specific `AGENTS.md` is added in a subdirectory.

## Project at a glance

- Package: `@rustokrs/next-fluent` (project name: `next-fluent`), an i18n library built on Mozilla Project Fluent for the Next.js App Router.
- Runtime targets: Node.js 22+, React 19+, Next.js 15.3–16.x.
- The library has separate browser/client, React Server Component/server, middleware/edge, and build-time tooling entry points. Keeping those boundaries intact is a release requirement.
- The package is ESM-first. The Next.js config plugin also ships a CommonJS build for `next.config.js`.
- The package's documented consumer TypeScript floor is TypeScript 5.1+. The repository's own compiler checks use the pinned native TypeScript 7 compiler; do not confuse the internal compiler with the public consumer floor.

Before making a change, read the relevant sections of `README.md`, `package.json`, and the affected source and tests. For routing, server configuration, build, or public API changes, also inspect the related entry points and existing regression tests.

## Source of truth and generated output

- Edit implementation code in `src/`. The tracked `dist/` directory is generated output, not a second source tree.
- `npm run build` deletes and recreates `dist/`, emits ESM modules, emits the plugin's CommonJS dependency closure, and generates declarations.
- Do not hand-edit `dist/` to implement a source change. After changing source or public types, run `npm run build` and commit the resulting generated artifacts.
- Run `npm run check-dist` after the build. It detects both modified tracked artifacts and untracked build output; a clean diff of only tracked files is not sufficient.
- If a generated artifact needs a change, find and fix its source or build-generation logic first.
- Keep `package.json` and `package-lock.json` synchronized when changing dependencies. CI installs with `npm ci` and pins npm 11.6.2.

## Runtime and module boundaries

- `src/index-browser.ts` is the browser-safe package facade. The package root's normal/default and browser exports resolve to its build.
- `src/index-server.ts` extends the browser facade with server-only exports and is selected by the `react-server` export condition. Keep server-only modules out of the browser graph.
- `@rustokrs/next-fluent/server` is for Server Components and server request APIs; `@rustokrs/next-fluent/client` is for Client Components and React hooks.
- `src/middleware.ts` must remain safe for the Next.js edge runtime. Do not introduce Node built-ins, `require()`, `__dirname`, `__filename`, React, or `next/headers` into its dependency graph. The edge check bundles and executes the middleware, not just typechecks it.
- `@rustokrs/next-fluent/plugin` runs in the Node.js Next config process and intentionally has ESM and CommonJS outputs. Preserve both `next.config.mjs` and `next.config.js` consumer behavior.
- When adding or changing a public entry point, update the `exports` map in `package.json`, the source facade/build as appropriate, README documentation, and the consumer contract checks in `scripts/test-consumer.mjs`.

## TypeScript 7 and public type contracts

- Use `npm run typecheck` for the repository typecheck. It invokes `scripts/tsc.mjs`, which explicitly runs the pinned `@typescript/native` TypeScript 7 compiler.
- Do not replace that wrapper with an ambiguous `npx tsc` or the classic `typescript` package binary. The `typescript` dependency is retained for the typescript-eslint toolchain; `@typescript/native` is the compiler under test.
- Keep strict type checking enabled. Do not silence a compiler error by weakening `strict`, widening a public type, adding an unjustified cast, or adding a broad lint suppression.
- Prefer `unknown` plus a validating type guard over unsafe assumptions at untrusted input boundaries.
- Public translation types must preserve exact generated Fluent message keys and variable requirements. Do not widen known argument maps with an index signature that admits arbitrary variables.
- Keep each `FormattedMessage` ID correlated with that message's own argument shape. Required variables must remain required; messages without variables must not accept arbitrary arguments.
- Add positive and negative consumer type assertions when changing public types. A `@ts-expect-error` assertion must fail if the invalid call unexpectedly becomes valid; do not leave unused directives.
- Run `npm run test:types` for generated Fluent declaration and consumer-type changes. Run `npm run test:consumer` for package export, ESM/CJS, declaration, and installed-consumer contract changes.

## Routing, locale, and request-safety invariants

- Treat locale tags, route templates, URL segments, host headers, cookies, and catalog input as untrusted input. Preserve validation at the boundary and validate decoded URL segments as well as their encoded form where relevant.
- Keep route matching precedence and localized pathname behavior consistent across middleware and navigation. Dynamic route parameters must be supplied explicitly; do not let template placeholders become literal URL segments. Localized templates must preserve each parameter's name and cardinality (`[id]`, `[...slug]`, `[[...slug]]`); parameter order may change. Reject empty, dot, dot-dot, and control-character parameter segments before encoding because URL parsers normalize dot segments.
- Preserve the routing snapshot contract: configuration snapshots are independent of caller-owned mutable arrays/objects. Validate the exact snapshot that runtime consumers will read.
- Do not place request-specific locale, messages, time zone, `now`, or request-config results in mutable process-global state. Request data must remain isolated to the current request/render scope. Treat Date values stored in the request scope as immutable snapshots: clone on ingress and egress so a consumer cannot mutate the instant observed by sibling components. Shared request-store side channels (`defaultTranslationValues`, formats, time zone, `now`, formatter hooks and namespace options) may only be populated from the active request locale; explicit lookups and snapshots for another locale are read-only with respect to that store.
- Global configuration, when required, must be validated and stored as an immutable snapshot. Do not let later caller mutation silently expand accepted locales or alter runtime behavior.
- Keep caches bounded and preserve exact source/config equality checks; a hash match alone must not be treated as proof that two inputs are equal. Custom-function bundle caches must include the current name-to-function identities; a stable mutable functions object is not proof its entries are unchanged. Do not add a second request-store FluentBundle cache: all server bundle reuse must pass through the shared bounded, source-aware cache so `clearBundleCache()` and function-identity changes remain effective.
- Do not weaken trusted-host checks, URL validation, cache-control behavior, `Vary` handling, locale-cookie semantics, or alternate-language URL behavior to make a test pass.

## Fluent catalogs and generated declarations

- Use the shared catalog/FTL parsing utilities rather than introducing a separate parser path for a public API. Parse FTL resource arrays independently, as the runtime does; catalog comparisons and pruning must use the final complete message definition when IDs are overridden.
- Preserve Fluent syntax, terms, attributes, selectors, plural rules, and variable extraction semantics.
- Invalid or partially unparsable catalog input must produce actionable diagnostics. Do not silently skip malformed entries if doing so would generate incomplete types or hide broken translations.
- When changing type generation, cover message keys, namespaces, required variables, attributes, duplicate IDs, and malformed catalog input as applicable.

## Tests and verification

Use the narrowest relevant test while iterating, then run the broader gates affected by the change. Respect an explicit instruction from the repository owner about which tests to run or leave to them.

Common commands:

```sh
npm run build
npm run check-dist
npm run lint
npm run typecheck
npm run test:types
npm run test:edge
npm test
npm run coverage
npm run test:consumer
npm run size
```

- `npm run ci` runs build, dist freshness, lint, typecheck, edge compatibility, unit tests, coverage, consumer contract, and bundle-size checks.
- `npm run check` adds generated type tests and real Next.js integration checks for both Next.js 15 and 16.
- `npm run test:next` and `npm run test:next:16` exercise the integration fixture against the respective Next.js majors.
- `npm run test:next:domains` exercises multi-domain routing in a browser. The CI workflow runs this on the designated Ubuntu matrix jobs.
- CI covers Node 22 and 24, Next.js 15 and 16, and Ubuntu and Windows. Do not assume a change is compatible based on one local platform or one Next.js major.
- Tests use Node's built-in test runner in `test/*.test.mjs`. Add a focused regression test for every fixed bug; prefer testing externally observable behavior over private implementation details.
- For security-sensitive URL, locale, request-isolation, cache, or edge changes, add adversarial and boundary-case tests, not only happy-path coverage.
- Do not claim a check passed unless it was actually run and its result was observed. If a check is intentionally not run, state that clearly.
- Do not remove, skip, or weaken a CI gate merely to obtain a green run. Fix the underlying issue or document a justified platform-specific limitation.

## Documentation and change hygiene

- Update `CHANGELOG.md` for user-visible behavior, API, compatibility, or bug-fix changes.
- Update `README.md` when usage, public exports, supported versions, configuration, or documented behavior changes.
- Keep engineering audit findings in a dedicated `docs/audits/ENGINEERING_AUDIT_VN.md` report (never in the repository root) and register the report and status in `docs/AUDITS.md` when performing a numbered audit pass.
- Keep examples and tests aligned with the actual public API. Do not document an export or behavior that the consumer contract does not verify.
- Keep package scripts cross-platform: do not use POSIX-only `NAME=value command` environment assignments. Set environment variables in a small Node wrapper or use an explicitly declared cross-platform tool.
- Keep changes focused. Avoid unrelated formatting churn, speculative API additions, or dependency upgrades bundled into a bug fix.

## Git and release safety

- Work on the branch explicitly requested by the repository owner. If no target branch is specified, do not assume that direct changes to `main` are authorized.
- Never force-push, rewrite shared history, publish a package, create a release, or merge a pull request unless explicitly authorized.
- Do not commit secrets, credentials, private customer data, or generated local state.
- Releases are performed by the Publish GitHub Actions workflow. Preserve its full `npm run check` gate, `prepublishOnly`/ `prepack` scripts, and provenance behavior.

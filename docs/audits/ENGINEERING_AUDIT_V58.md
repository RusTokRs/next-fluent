# Engineering audit V58 — 2026-12-04

## Scope

Independent follow-up to V57. Reviewed the repository instructions, package and routing documentation, current source modules, test suites, generated-output workflow, and the latest main CI run.

## Findings and fixes

- **V58-01 (P1, CI):** The current scripts/coverage.mjs contained an invalid regular-expression literal, so ESLint could not parse it and the latest push failed before typecheck, tests, or coverage. The middleware-test aggregator also joined imports with literal backslash-n characters, which would make the generated suite invalid after the first syntax error was fixed. Replaced the fragile matcher with explicit source checks, extracted newline-safe suite generation, and added a syntax/aggregation regression test.
- **V58-02 (P1, client cache correctness):** FluentProvider used a 32-bit FNV-1a hash as its only React memo dependency for primary and fallback catalogs. Different equal-length sources can collide, causing stale translations despite the lower-level bundle cache's exact-source check. React memoization now depends on the normalized source itself; collision regression coverage includes a concrete colliding pair.
- **V58-03 (P1, navigation):** redirect() and permanentRedirect() bypassed the locale-switch signal for internal hrefs, so default-locale switches in as-needed and switches in never could be redirected back by existing locale state. They now apply the signal to internal targets. Absolute domain targets remain canonical when no locale cookie can be persisted; when persistence is enabled, the signal updates the cookie before the canonical redirect.
- **V58-04 (P1, URL safety):** Internal pathnames were not checked for decoded dot segments, encoded backslashes, malformed percent escapes, or encoded control characters. A path such as /%2e%2e/admin could be normalized after locale/basePath processing. These cases are now rejected before rewriting. Direct URL-object pathnames also reject encoded separators, while percent-encoded slashes remain supported inside string route parameters so existing dynamic-route semantics are preserved.
- **V58-05 (P2, middleware cookie semantics):** localeCookie: false stopped writes but still read cookieName/NEXT_LOCALE, contradicting its documented disable behavior. Detected responses also varied on Cookie even though it should no longer influence locale selection. Disabled cookies are now neither read nor written, and Vary includes only the headers actually consulted.
- **V58-06 (P2, client date isolation):** useNow() handed each consumer the same mutable Date object from context (or a process-wide epoch Date). One component could mutate the instant observed by sibling components. Hook state now clones the context Date on ingress and returns a defensive copy.

## Verification

- Added focused regressions for every finding, including URL traversal boundaries, default-locale and never redirects, cookie-disable behavior, sibling Date isolation, provider hash collisions, and coverage-script syntax/newline generation.
- Tests and build were not run locally, per the repository owner's instruction. GitHub Actions is the authoritative verification.
- CI build, generated-dist synchronization, ESLint, TypeScript, consumer type/contract checks, test suite, and edge-runtime checks pass on the completed Ubuntu matrix jobs. The test suite has no failing assertions in those jobs.
- The coverage gate remains below its unchanged floors: 94.01% lines, 90.83% branches, and 96.54% functions versus 97%, 93%, and 96.5%. The function floor passes; line and branch floors do not. The largest reported gaps are middleware.js (59.14% lines, 43.44% branches) and server.js (80.61%, 78.17%). This is the previously recorded V57 coverage debt; no threshold was weakened.
- Generated dist/ artifacts were synchronized from the CI generated-dist artifact, with the committed Git blob SHAs checked against the artifact contents.

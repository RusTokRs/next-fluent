# Engineering audit V58 — 2026-12-04

## Scope

Independent follow-up to V57. Reviewed the repository instructions, package and routing documentation, current source modules, test suites, generated-output workflow, and the latest main CI run.

## Findings and fixes

- **V58-01 (P1, CI):** The current scripts/coverage.mjs contained an invalid regular-expression literal, so ESLint could not parse it and the latest push failed before typecheck, tests, or coverage. The middleware-test aggregator also joined imports with literal backslash-n characters, which would make the generated suite invalid after the first syntax error was fixed. Replaced the fragile matcher with explicit source checks, extracted newline-safe suite generation, and added a syntax/aggregation regression test.
- **V58-02 (P1, client cache correctness):** FluentProvider used a 32-bit FNV-1a hash as its only React memo dependency for primary and fallback catalogs. Different equal-length sources can collide, causing stale translations despite the lower-level bundle cache's exact-source check. React memoization now depends on the normalized source itself; collision regression coverage includes a concrete colliding pair.
- **V58-03 (P1, navigation):** redirect() and permanentRedirect() did not call switchLocaleHref(). Explicit switches to the default locale in as-needed, or any locale in never, therefore lost the temporary locale signal and could be redirected back to the visitor's previous cookie. Both redirect helpers now use the same signal behavior as explicit Link/router switches.
- **V58-04 (P1, URL safety):** Internal string and relative UrlObject hrefs were not checked for decoded dot segments, encoded separators, malformed percent escapes, or encoded control characters. A path such as /%2e%2e/admin could be normalized by the browser after locale/basePath processing. Internal pathnames are now validated before rewriting; absolute and relative object hrefs share the same decoded-segment rule.
- **V58-05 (P2, middleware cookie semantics):** localeCookie: false stopped writes but still read cookieName/NEXT_LOCALE, contradicting its documented disable behavior. Detected responses also varied on Cookie even though it should no longer influence locale selection. Disabled cookies are now neither read nor written, and Vary includes only the headers actually consulted.
- **V58-06 (P2, client date isolation):** useNow() handed each consumer the same mutable Date object from context (or a process-wide epoch Date). One component could mutate the instant observed by sibling components. Hook state now clones the context Date on ingress and returns a defensive copy.

## Verification

- Added focused regressions for every finding, including URL traversal boundaries, default-locale and never redirects, cookie-disable behavior, sibling Date isolation, provider hash collisions, and coverage-script syntax/newline generation.
- Tests and build were not run locally, per the repository owner's instruction. GitHub Actions is the authoritative verification after the commit.
- The V57 coverage-floor debt remains open until the repaired coverage runner reports a passing library-only result. Thresholds remain 97% lines, 93% branches, and 96.5% functions; no CI gate was weakened.
- Generated dist/ artifacts must be synchronized from the CI build artifact before the final commit is considered complete.

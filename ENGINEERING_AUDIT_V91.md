# Engineering audit V91 — 2026-12-08

## Finding

- **V91-01 (P1, request isolation):** `loadConfig(locale)` accepted a `RequestConfigResult.locale` override and used it as the effective bundle locale, but populated the shared request store using the original requested locale. During a render for `en`, a config returning `locale: 'fr'` could therefore overwrite the active English request's time zone, `now`, default translation values, formats and formatter hooks with French values. `getRequestConfigSnapshot()` and `getFormatter()` also treated the original locale as active when deciding whether to read or write those shared defaults.

## Fix

- Gate `loadConfig` side-channel writes on the normalized effective locale (`normalizedResult.locale ?? locale`).
- Use the effective locale for `forLocale()` and `getFormatter()` request-store reads, and the resolved locale for `getRequestConfigSnapshot()` writes.
- Add a request-scope regression that first establishes active English defaults, then resolves an English lookup to French and verifies that the French snapshot does not replace the active request's clock or time zone and does not inherit them in its formatter.

## Verification

- Static review only; tests and build were not run.
- The regression runs inside Next's request storage via the existing `withNextRequest` harness. CI will run the full suite and the build/dist freshness gate.

# Engineering audit V91 — 2026-12-08

## Finding

- **V91-01 (P1, request isolation):** `loadConfig(locale)` accepted a `RequestConfigResult.locale` override and used it as the effective bundle locale, but populated the shared request store using the original requested locale. During a render for `en`, a config returning `locale: 'fr'` could therefore overwrite the active English request's time zone, `now`, default translation values, formats and formatter hooks with French values. `getRequestConfigSnapshot()` and `getFormatter()` also treated the original locale as active when deciding whether to read or write those shared defaults.

## Fix

- Gate `loadConfig` side-channel writes on the normalized effective locale (`normalizedResult.locale ?? locale`).
- Use the effective locale for `forLocale()` and `getFormatter()` request-store reads and formatter construction, and the resolved locale for `getRequestConfigSnapshot()` writes.
- Verify the behavior in a dedicated `/probe/override` Next.js server route, where React's request cache is active: the probe covers a French effective-locale snapshot, active request clock/time-zone preservation, formatter defaults, and translator default-value isolation. The original `/probe` route remains unpinned and continues to exercise locale negotiation. The first Node-only test harness was invalid because Next's async storage alone does not activate React's request-scoped `cache()` dispatcher.

## Verification

- Static review only; tests and build were not run.
- The regression runs through a dedicated `/probe/override` Next.js server route, where React's request cache is active: it covers a French effective-locale snapshot, active request clock/time-zone preservation, formatter locale and defaults, and translator default-value isolation. A focused Node test also verifies that `getFormatter({ locale: 'en' })` returns a formatter for the config-resolved French locale.

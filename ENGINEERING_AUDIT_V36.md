# Engineering audit V36 — 2026-12-04

## Finding

### V36-01 — P1: Loading another locale could overwrite the active request's shared configuration

The request loader writes locale-dependent side-channel values into the single React-cached RequestStore using nullish assignment, without checking which locale is currently being rendered. A Server Component that asks for another locale first (for example, a language switcher, shared header, or alternate-locale preview) can seed the active request with that locale's defaultTranslationValues, formats, timeZone, now, error hooks, and namespace settings. Loading the actual request locale later cannot replace those values because the store uses nullish assignment.

There is a second independent write in getRequestConfigSnapshot(): it correctly returns the requested locale's snapshot, but it unconditionally writes that snapshot's timeZone and now back to the request store. A snapshot for a different locale therefore changes what subsequent synchronous getTimeZone() and getNow() calls return, even though the request locale itself remains unchanged. The existing integration test only checked the locale field and missed these side-channel changes.

Fix: add a request-scope-aware active-locale check. Shared request-store defaults are populated only when the loaded locale matches the request's resolved locale; explicit instance loaders remain isolated as before. getRequestConfigSnapshot() still returns the requested locale's own values, but writes time zone and instant back only when the snapshot belongs to the active request locale. The active locale is resolved through getLocale() when it has not yet been established, so an alternate-locale-first lookup cannot win the race.

Regression coverage: the real Next integration fixture now assigns distinct per-locale defaults, format presets, time zones and instants. The /probe route loads the other locale before the active locale and verifies the active request store; the dynamic /[locale]/live route takes an active-locale snapshot followed by an alternate-locale snapshot and verifies that synchronous helpers retain the active values. The integration harness asserts both locales and exercises concurrent requests across Next.js 15/16 and Node 22/24 matrix jobs.

## Verification status

- Source and generated ESM runtime were updated; the real Next integration fixture and assertions were extended.
- No local build, tests, typecheck, or lint commands were run; the repository owner runs local tests.
- GitHub Actions will run the full matrix after this commit. Do not mark this pass closed until the build, check-dist, unit tests, and Next integration jobs are observed green.

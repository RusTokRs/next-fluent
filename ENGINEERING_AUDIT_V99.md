# Engineering audit V99 — 2026-12-08

## Finding

- **V99-01 (P2, server request configuration):** `forLocale()` retained the caller-owned `fallbackLocales` array by reference and then awaited the request configuration loader before iterating it. A caller mutating that array while the loader was suspended could change which fallback catalogs were loaded, their priority, or whether a locale was included at all. The outcome depended on async timing rather than the options passed to `forLocale()`.

## Fix

- Snapshot the fallback locale array synchronously before the first await.
- Reject non-arrays, sparse arrays, non-string values (except the established `null` placeholder), and malformed non-empty locale tags. Preserve the existing behavior of ignoring `null` and empty-string placeholders.
- Add a deferred-config regression test that mutates the original array while `forLocale()` is suspended, plus a malformed-input test that verifies the loader is not invoked.

## Verification

- Source and tests committed directly to `main`.
- Tests have not been run here, per the repository owner's instruction that they run tests themselves.
- Generated `dist/` and CI verification remain pending.

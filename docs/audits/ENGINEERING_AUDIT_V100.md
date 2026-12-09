# Engineering audit V100 — 2026-12-08

## Finding

- **V100-01 (P1, server request configuration boundary):** `loadConfig()` invoked the application-provided request-config function with the caller's locale before validating it. Public APIs such as `forLocale()`, `getMessages()`, `getFormatter()`, and `getRequestConfigSnapshot()` can receive an explicit locale. Applications commonly use that value to construct a catalog path, so malformed route/API input (for example, a value containing `../`) reached application code before Fluent eventually rejected it while constructing a bundle.

## Fix

- Validate the locale with the shared BCP 47 canonicalization boundary at the start of `loadConfig()`, before resolving or invoking the request-config function.
- Preserve the caller's valid locale spelling when passing it to the request config, so configured aliases and existing catalog filenames are not silently rewritten.
- Add regression coverage for both instance-scoped `forLocale()` and global `getMessages()`, asserting that invalid values are rejected and the loader is never invoked.

## Verification

- Source, regression test, and changelog committed directly to `main`.
- Tests were not run here, per the repository owner's instruction that they run tests themselves.
- CI must rebuild and synchronize the generated `dist/` artifacts before the pass can be considered verified.

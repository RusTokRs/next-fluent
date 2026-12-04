# Engineering audit V40 — 2026-12-04

## Findings

### V40-01 — P1: The request-store bundle Map bypassed the canonical cache

The server runtime maintained a second `Map<string, FluentBundle>` keyed by locale/effective locale and isolation mode. Unlike the shared bundle cache, it did not retain or compare the catalog source, did not account for fallback-locale custom function identities, was not bounded, and was not invalidated by `clearBundleCache()`. A mutable FTL source array or a replaced function in a fallback config could therefore keep returning a bundle compiled from old data for the rest of the request. The map also duplicated the shared LRU cache's responsibility.

Fix: route primary and fallback server bundle creation through `createServerBundle()` and the shared bounded cache only. Preserve the original function-table identity when no merge is required so the cache can detect in-place function replacement. Keep the public RequestStore field as a deprecated compatibility property, but no longer use it for runtime bundle reuse.

Regression coverage: a real Next request mutates a catalog array after the first translation, then clears the global bundle cache and mutates the catalog again. Both subsequent translations must reflect the latest text. A second real-request regression replaces a custom function in a fallback-locale function table and verifies the next translation sees the new implementation.

### V40-02 — P2: An alternate-locale config snapshot inherited the active request's instant and time zone

When an alternate locale did not specify `now` or `timeZone`, `getRequestConfigSnapshot(otherLocale)` fell back to the active request store. Its result therefore claimed the other locale's snapshot used the current page locale's wall-clock settings.

Fix: only use request-store defaults when the requested locale is the active request locale. Side snapshots without their own values use the server's system time zone and a fresh Date, and remain read-only.

### V40-03 — P2: An alternate-locale formatter inherited active request presets

`getFormatter({ locale: otherLocale })` fell back to `store.timeZone` and `store.formats` even though `loadConfig(otherLocale)` correctly avoided writing those values into the active request store. This caused alternate-locale dates and named formats to be formatted using the current page locale's settings.

Fix: derive ambient formatter defaults only when the formatter locale matches the active request locale. Alternate-locale formatters use their own config and otherwise the system time zone/default Intl formats.

Regression coverage: the live Next fixture requests an alternate locale that deliberately omits time zone, instant and named formats while the active Russian request has Moscow/RUB settings.

### V40-04 — P2: Multiple fallback catalogs were loaded serially

The fallback loop awaited each config loader before starting the next. With multiple fallback locales backed by async catalog loading, render latency was the sum of all loader latencies even though the catalogs are independent.

Fix: load fallback configs with `Promise.all`. Promise.all preserves the Set insertion order, so the declared fallback priority is unchanged.

Regression coverage: a controlled async request-config test holds two fallback loaders behind a shared gate and verifies both have started before either is released, then checks the translation priority.

## Verification status

- Source, Next integration fixture, regression tests, changelog, contributor instructions and audit index updated.
- The owner asked to run tests personally; no tests, typecheck or lint were run.
- The local container has no GitHub DNS/network access and does not have the repository dependencies installed, so the official build could not be run. Per AGENTS.md, generated `dist/` artifacts must be regenerated with `npm run build` and checked with `npm run check-dist` before this pass is considered release-ready.

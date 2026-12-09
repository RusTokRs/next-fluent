# Engineering audit V98 — 2026-12-08

## Findings

- **V98-01 (P2, server locale negotiation):** getLocale({ locales: [] }) was accepted despite the documented validation message requiring a non-empty array. With no globally configured locale list, this made allowedLocales undefined and caused arbitrary canonical request-header or cookie locales to be accepted instead of being checked against an allow-list. With a global list configured, the same empty override silently fell back to the global list, so behavior changed depending on module initialization.
- **V98-02 (P2, configuration snapshot consistency):** getLocale() retained caller-owned locales and cookieNames arrays and read scalar options such as headerName after awaiting next/headers. A caller mutating those values while the async function was suspended could change the allow-list or which request header/cookie was trusted after validation had already succeeded.

## Fix

- Reject an explicitly supplied empty locales array with the same non-empty-array validation used for malformed values.
- Read only own option properties and snapshot scalar values once; clone locales and cookieNames before the first await.
- Use those snapshots for validation, stored-locale checks, request header lookup, cookie lookup and Accept-Language negotiation.
- Add unit coverage for an empty allow-list and live Next.js request-context probes for mutation of the locale array, cookie-name array and header name during the async boundary.

## Verification

- Source, unit and integration regression cases committed directly to main. CI will run the full Node 22/24 × Next 15/16 × Linux/Windows matrix.
- The repository owner's local test run remains their responsibility.

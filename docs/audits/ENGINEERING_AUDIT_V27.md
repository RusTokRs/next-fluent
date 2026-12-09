# Engineering audit V27 — 2026-12-03

## Findings and fixes

### V27-01 — P2: Server-side default locales could retain a non-matching alias

The server configuration validated locale identity canonically but retained the raw defaultLocale value. With locales ['en-US'] and defaultLocale 'en_US', the configuration passed validation, but a request without a locale header or cookie could return 'en_US' even though the configured locale spelling was 'en-US'. Per-call getLocale options also bypassed the same configuration validation, allowing an unsupported default to be returned.

Fix: configureServerI18n now resolves the default to the exact spelling present in the configured locale list (or canonical BCP 47 spelling when no list exists). getLocale validates per-call locales, defaultLocale, cookieName, headerName, and every cookieNames entry before consulting Next request APIs.

### V27-02 — P2: localeCookie could supply invalid cookie names or malformed option containers

The middleware validated its main cookieName but passed localeCookie.name straight to NextResponse.cookies.set. Invalid names containing separators or whitespace could fail only while processing a request. Arrays and class instances were also accepted as cookie-options objects, and inherited name properties could be observed through destructuring.

Fix: localeCookie must be a boolean or plain cookie-options object. Its own name property is checked against the RFC 6265 token character set, and inherited name properties are ignored when resolving the cookie config.

## TypeScript 7 compatibility

The changes use the existing TypeScript 7.1 compiler path and ES2022 runtime APIs. No new public types or package exports were required. The ESM distribution was updated alongside the TypeScript source.

## Verification status

- Added test/audit-v27.test.mjs for server locale aliases, per-call option validation, and localeCookie validation.
- Tests, typecheck, lint, and build were not run in this pass, per the repository owner's instruction.

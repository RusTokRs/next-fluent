# Engineering audit V125 — 2026-12-09

- V125-01: Validate a single fallback locale before asynchronous loading, and validate fallback fields returned by request config before setting request defaults. Previously invalid falsy values could be silently skipped and malformed fallback data could reach the client provider.
- V125-02: Compare canonical locale identities for fallback loading on server and provider paths; preserve the first supplied spelling and fallback priority. Previously aliases of the primary or another fallback triggered redundant loader calls.

Regression cases added in `test/namespace-loading.test.mjs`. No local tests or builds were run at the owner's request; generated dist must be rebuilt by existing CI synchronization. This is a targeted pass, not an exhaustive audit.

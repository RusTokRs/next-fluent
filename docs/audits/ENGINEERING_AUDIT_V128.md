# Engineering audit V128 — 2026-12-09

- V128-01: Regional message lookup skipped configured parent catalogs and went directly to the default language. Resolve configured parents first, followed by the default, with explicit fallback overrides preserved.
- V128-02: Request configuration and RSC provider could not represent a complete ordered fallback chain. Copy and validate fallback locale arrays, preserve each catalog's language for plural/number formatting, and forward serializable additional catalogs to the client.
- V128-03: Direct fallback messages did not exclude equivalent locale tags from later loader calls. Deduplicate canonical identities across the shared loading plan. Preserve empty FTL sources as real bundles on the client.

Regression and consumer type cases added. Tests and build were not run at the owner's request. Generated dist remains pending. Changes are on the existing V127 branch; main was not modified.

# Engineering audit V128 — 2026-12-09

- V127: Check equivalent script spellings of CLDR regional parents, and derive RTL/LTR direction from explicit or likely scripts and CLDR script metadata without depending on optional Intl text information APIs.
- V128-01: Regional message lookup skipped configured parent catalogs and went directly to the default language. Resolve configured parents first, followed by the default, with explicit fallback overrides preserved.
- V128-02: Request configuration and RSC provider could not represent a complete ordered fallback chain. Copy and validate fallback locale arrays, preserve each catalog's language for plural/number formatting, and forward serializable additional catalogs to the client.
- V128-03: Direct fallback messages did not exclude equivalent locale tags from later loader calls. Deduplicate canonical identities across the shared loading plan. Preserve empty FTL sources as real bundles on the client.
- V128-04: Existing V126 CI run 48266810978 failed three unit tests: explicit list priority, absent fallback catalogs, and isolation of instance request config. Explicit lists now override automatic inheritance and independent request loaders do not use global fallback defaults. Existing regression expectations were retained; added coverage for configured and empty lists.

Regression and consumer type cases added. No tests or build were run by the agent. Generated dist remains pending automatic CI synchronization. The V127 and V128 source changes were applied directly to main on top of the existing generated-dist sync commit; no branch merge or history rewrite.

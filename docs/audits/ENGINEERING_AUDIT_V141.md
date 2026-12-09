# Engineering audit V141 — 2026-12-09

- V141-01: createI18n automatic detection published to the global request store, letting the first instance determine another instance's locale. Resolve separately, retain explicit pins, and give instance navigation a request-local locale reader.
- V141-02: Local-instance formatter called the global loader, potentially inheriting an unrelated locale, zone and named formats. Local loader instances use independent formatters with explicit/system zone; no-loader instances retain global delegation. Instance getMessages now shares the request loader snapshot path with translations.
- V141-03: Global config identity comparisons could miss an ABA registration change, and request locale switches away and back could allow an old read to publish. Version registrations/locale switches and include the config revision in memoization. Previously published ambient defaults are not proactively invalidated on reconfiguration; configure at startup, not per visitor.
- V141-04: Next headers and cookies can fail independently; use available request data rather than requiring both.

Added focused unit and real Next request probe. V140 dependency audit passed; main CI still pending when inspected. No agent tests/build run. Main updated directly, generated dist left to CI. No claim of full isolation of no-loader instances, which deliberately share the global loader.

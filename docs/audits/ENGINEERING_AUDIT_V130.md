# Engineering audit V130 — 2026-12-09

- V130-01: A primary catalog and its fallback catalogs could observe different global loaders or locale configuration after an asynchronous registration. Snapshot the loader and locale policy for the logical read, including the server provider chain.
- V130-02: Changing a pinned request locale retained locale-specific defaults (time zone, instant, formats, arguments, handlers). Reset those fields on an actual canonical locale change, not on equivalent aliases. Fallback reads cannot publish shared request defaults; obsolete configuration reads and redirected side queries cannot publish either.
- V130-03: An asynchronous alias import could overwrite an explicit registration. Prefer the registered loader when the import settles.

V129 CI (48285164389): all eight test steps succeeded; only dist freshness failed. Automated dist sync followed (2964e01). Added deterministic gated reconfiguration unit cases and a real Next request-scope locale-change integration probe. Tests/build not run by the agent. Main updated directly, generated dist left to CI.

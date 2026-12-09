# Engineering audit V101 — 2026-12-08

## Finding

- **V101-01 (P2, pseudo-localization CLI output contract):** For a single input catalog, the `pseudo` command passed `--output` through unchanged while `pseudoLocalizeFtl()` always serializes Fluent syntax. A JSON input could therefore be written to a `.json` output containing FTL, which downstream JSON tooling could not parse. Directory inputs already converted `.json` source names to `.ftl`, so single-file behavior was inconsistent.

## Fix

- Require a single-file `pseudo` output path to use the `.ftl` extension.
- Keep directory output behavior unchanged: both FTL and JSON inputs produce Fluent output files.
- Add a CLI regression test that verifies invalid extensions are rejected before writing and that a valid `.ftl` output succeeds.
- Document the output contract in the README and changelog.

## Verification

- CLI source, regression test, README, changelog, and audit index committed directly to `main`.
- Tests were not run here, per the repository owner's instruction that they run tests themselves.
- This change does not alter generated runtime entry points; CI still needs to verify the complete tree.

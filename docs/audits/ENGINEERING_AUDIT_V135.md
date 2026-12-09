# Engineering audit V135 — 2026-12-09

- V135-01: V134 consumer CI job 148277363113 reported unused expected errors in NodeNext on TS 5.1 and the repository compiler. Generated ESM declarations retained extensionless relative imports; rewrite these with the existing module specifier helper after declaration emission. Bundler checks passed. Other jobs were still running when inspected.
- V135-02: Aggregate attribute lookups used the value argument map and excluded attribute-only owners. Typegen emits separate attribute metadata, and client/server namespace overloads preserve it. Older declarations without metadata retain the previous contract until regenerated. Rich calls require generated message variables but permit additional tag renderers and React element values.
- V135-03: Aggregate string attributes could expose internal React element placeholder tokens. Report UNSUPPORTED_VALUE and return no attributes instead.

Added focused declaration, consumer type, and runtime regression cases. Tests/build not run by the agent. Main updated directly, generated dist left to CI. FormattedMessage split args/values typing and rich interpolation provenance remain separate targets.

# Engineering audit V132 — 2026-12-09

- V132-01: Actual HTTP paths with literal bracket parameter values could be mistaken for explicit developer templates, causing missing-parameter errors in middleware and alternate links. Concrete matching is now used for incoming paths and internal rewrites while preserving explicit template handling for navigation inputs.
- V132-02: Alternate links removed a query parameter even when the matching optional catch-all had no path segments. Only consume actual path values.
- V132-03: Absolute host URL objects ignored the query field. Reuse the same query merge logic as relative URL objects.
- V132-04: Dynamic parameters containing slash-delimited dot segments generated URLs rejected by the navigation safety check on a round trip. Reject those segments before encoding while preserving ordinary encoded slash values.

V131 CI run 48290156860: all eight test steps succeeded; only dist freshness failed. Automated dist sync followed (f3b4cb5). Added regression cases for concrete bracket URLs, optional catch-all query preservation, absolute query fields and encoded slash traversal. No tests/build run by the agent. Main updated directly, generated dist left to CI.

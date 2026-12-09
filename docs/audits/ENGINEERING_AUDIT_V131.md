# Engineering audit V131 — 2026-12-09

- V131-01: Cookie detection checked the configured base cookie name rather than the effective override. Legacy preferences could be ignored, or a switch could fail to persist when Accept-Language agreed with the target. Resolve and migrate the legacy preference based on the effective cookie name and only suppress redundant writes when no legacy preference exists.
- V131-02: A syntactically valid but reserved locale header name could overwrite Host, Cookie, Authorization, response caching metadata or internal Next.js rewrite headers. Reject these collisions at middleware construction.
- V131-03: Any non-document fetch destination could trigger the router compatibility exception, and responses depending on fetch destination lacked a corresponding Vary field. Limit the exception to the empty destination and vary both redirect and success responses on Sec-Fetch-Dest for these aliases. Existing trusted-host checks and rewrite token verification are unchanged.

V130 CI run 48287436611: all eight test steps succeeded; only dist freshness failed. Automated dist sync followed (5a86db0). Added regression cases for cookie migration, explicit switches, reserved header names and cache variants across all three prefix modes. No tests/build run by the agent. Main updated directly, generated dist left to CI.

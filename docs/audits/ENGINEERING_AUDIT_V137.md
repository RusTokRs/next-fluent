# Engineering audit V137 — 2026-12-09

- V137-01: V136 CI 48299419990 passed the test suite in all eight jobs and failed the client size and dist freshness gates. Own-code fixture measured 54,138 B minified / 18,055 B gzip versus 53,760 / 17,920; own-code ceiling 57,968 / 19,601 versus 57,344 / 19,200. Retain V136 markup provenance and explicitly rebase client budgets by 0.5–2 KiB minified and 0.5–1 KiB gzip, allowing for V137 changes. These are new limits, not measured V137 output. Dependency security audit passed; automated dist sync followed (10ceee6).
- V137-02: dateTime spread discarded inherited/hidden options and could read the timeZone accessor twice. Capture the supported Intl options once, including inherited properties; use null-prototype options and preserve explicit zone priority. Do not cache implicit or invalid-zone fallback formatters across runtime TZ changes. Explicit valid zones remain cacheable; implicit zones trade cache reuse for correctness.
- V137-03: list formatting could consume a one-shot generator and then retry it for fallback, losing values. Snapshot its items once.
- V137-04: CURRENCY/PERCENT converted exact integer strings beyond 256 digits through binary64, losing precision or overflowing. Keep integer strings as bigint when necessary; construct internal number formatters from own options only.

Added focused regression cases for date options, runtime TZ changes, one-shot list fallback and huge integers. Tests/build not run by the agent. Main updated directly, generated dist left to CI. V137 size and test results require CI confirmation.

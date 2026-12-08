# Engineering audit V84 — 2026-12-08

## Finding

- **V84-01:** The V82 query-preservation fix initially used a `Set` for consumed parameter names. That removed duplicate entries which the existing `localizePath` contract and regression suite intentionally preserve (the internal-template and target-template passes both contribute names). CI caught this immediately.

## Fix

- Keep the original array semantics, ordering and duplicates.
- Filter only parameters whose current value is absent or an empty array. This prevents an empty optional catch-all from consuming a same-named search parameter without changing the existing behavior for populated parameters.

## Verification

- The V82 CI run exposed the regression in the test suite; V84 corrects it.
- Local tests were not run, per the repository owner's instruction. The V84 CI matrix will verify the corrected behavior.
- Generated `dist/` freshness remains outstanding.

# Engineering audit V87 — 2026-12-08

## Finding

- **V87-01:** CI rejected the V82 behavior change that preserved a search parameter whose name matched an absent optional catch-all. Existing route-engine tests explicitly require the parameter name to remain in the consumed list even when its value is an empty array. The route-template parameter name is reserved independently of whether that optional tail contains segments.

## Fix

- Restore the original consumed-name construction: names from the matched internal template followed by names from the target template, preserving ordering and duplicate entries.
- Remove the incompatible V82 regression test and changelog bullet. Keep the independent V83–V86 fixes.

## Verification

- The V85 CI run exposed the mismatch in two route-engine assertions. V87 restores the contract.
- Local tests were not run, per the repository owner's instruction; CI will rerun the complete matrix.
- Generated `dist/` freshness remains outstanding.

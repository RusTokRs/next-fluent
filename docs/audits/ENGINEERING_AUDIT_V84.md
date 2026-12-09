# Engineering audit V84 — 2026-12-08

## Finding and correction

- **V84-01:** The V82 implementation initially used a `Set`, removing duplicate consumed-name entries. CI caught that the internal-template and target-template passes intentionally preserve duplicate entries. V84 restored array ordering and duplicates.
- V84 still carried the V82 filter for empty optional catch-all values. CI then confirmed that those names are intentionally reserved too. V87 restores the original empty-value behavior along with the duplicate-list contract.

## Verification

- The CI suite identified both compatibility requirements. V87 restores the original consumed-name semantics.
- Local tests were not run, per the repository owner's instruction.

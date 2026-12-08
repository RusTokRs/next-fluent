# Engineering audit V82 — 2026-12-08

## Review outcome

- **V82-01:** The initial review suspected that an empty optional catch-all (`[[...rest]]`) should not consume a same-named search parameter. CI exposed an existing explicit contract to the contrary: `localizePath` returns the parameter name in `consumed` even when the value is `[]`, and the test suite expects that name to be reserved and removed from the search string.
- The proposed behavior change was incorrect and is not retained. V87 restores the original behavior and removes the incompatible regression test and changelog entry.

## Verification

- CI exposed the compatibility contract; V87 restores it.
- Local tests were not run, per the repository owner's instruction.

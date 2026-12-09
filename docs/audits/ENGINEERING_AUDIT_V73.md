# Engineering audit V73 — 2026-12-08

## Finding and change

- **V73-01:** V72 restores the established behavior where a static literal call through a conventional local `t`/ `translate` name can be matched across namespaces (useful for translator props). The V67 regression still used a missing literal and expected no dynamic advisory. Change it to a catalogued key and assert that it is found without inheriting the enclosing namespace.

## Verification

Only the regression expectation changed; runtime source is unchanged from V72. Tests were not run locally. CI should rerun on this commit.

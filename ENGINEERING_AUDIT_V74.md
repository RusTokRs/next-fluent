# Engineering audit V74 — 2026-12-08

## Findings and changes

- **V74-01:** A local parameter shadowing a namespace import such as `Fluent` prevented recognition of `Fluent.useTranslations()`, but the returned local `t` binding was still treated as an ordinary conventional name. A static call then incorrectly marked catalog keys as used. Mark a factory-shaped initializer invalid when its recognized namespace root is locally shadowed.
- **V74-02:** A destructured translator prop is intentionally analyzed across namespaces for static literal keys. The V67 test expected a catalogued prop key to remain unused, contradicting the supported prop-translator behavior. Update the assertion to verify the key is found without borrowing the enclosing namespace.

## Verification

The two failures from V73 CI are addressed. The next CI run should validate the full matrix. No local tests were run.

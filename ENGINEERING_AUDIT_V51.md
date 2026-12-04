# Engineering audit V51 — 2026-12-04

## Findings

- V51-01 (P2): The usage analyzer searched an options object for `namespace:` with an unanchored regular expression. A nested property such as `{ nested: { namespace: 'checkout' } }` was mistaken for the top-level namespace even though the runtime ignores it. The same path treated `{ namespace: 'checkout', ...options }` as definitely `checkout`, although a later spread can overwrite it. Both cases could hide missing-key or dynamic-namespace findings.

## Changes

- Parse only top-level object properties while balancing nested objects, arrays and calls; comments and string contents are masked before splitting.
- Decode literal property names and values through the same static string decoder.
- Treat spreads, shorthand/getter/method namespace properties, computed unknown keys, and dynamic namespace values as unverifiable.
- Add regressions for nested namespace properties, overriding spreads, and escaped top-level namespace strings.

## Verification

- Regression tests added in `test/audit-v51.test.mjs`; they have not yet been executed.
- Build output in `dist/` remains pending synchronization through the generated-dist CI artifact.
- CI remains intentionally ignored while queued; this finding is not marked closed until build and tests are observed passing.

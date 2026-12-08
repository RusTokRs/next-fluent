# Engineering audit V64 — 2026-12-08

## Findings and changes

- **V64-01 — mutable translator bindings:** The scanner retained a translator namespace after a `let`/`var` binding was reassigned. It now records simple assignments in the owning lexical scope, resolves assignments to supported factories and translator aliases, and shadows the prior binding after other writes. Property assignments are excluded.
- **V64-02 — namespace imports:** `import * as Fluent` from supported next-fluent entry points was not recognized. Qualified factory calls are now resolved for root/client/server/factory entry points, with local namespace shadows respected.
- **V64-03 — parameter binding patterns:** Typed and destructured function/arrow parameters were not indexed as local shadows. Simple object/array destructuring and type annotations are now recognized so a prop named `t` does not borrow an outer translator's namespace.
- **V64-04 — nested template arguments:** The argument reader treated a template literal as a flat quoted string, so nested interpolation delimiters/commas could confuse argument boundaries. A shared lexical mask retains interpolation delimiters and balances argument expressions in linear time.

## Verification and limits

Six focused regression tests added. Local tests were not run at the owner's request. V63 CI was blocked before tests by `check-dist`: the source changed but generated `dist/usage.js` was not committed. V64 likewise requires a build and dist synchronization before CI can reach lint/typecheck/tests. No coverage gate or existing test was weakened.

This remains a conservative scanner, not a full TypeScript AST. Complex parameter defaults, destructured local variable declarations, namespace reassignment, complex type syntax, and control-flow joins require further work. A parser-backed resolver remains the long-term option if the package's dependency and bundle constraints permit it.

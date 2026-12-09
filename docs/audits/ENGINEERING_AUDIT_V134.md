# Engineering audit V134 — 2026-12-09

- V134-01: V133 CI 48294456632 failed ESLint on the empty-object conditional type in route query optionality; all test steps were skipped. Use Record<never, never> for the same assignability check without weakening lint rules.
- V134-02: Typegen previously visited only the local AST and omitted required variables inherited from referenced messages or attributes. Resolve the exact target pattern across the combined effective catalog, including forward references and later overrides. Do not include unrelated attribute variables or term-local parameters.
- V134-03: Reference graph traversal uses an iterative visited set, handling cyclic and unresolved references without hanging or inventing variables. Unresolved references may be supplied by runtime catalogs; no new missing-reference diagnostic is claimed.

Added focused declaration and runtime-format regression cases covering transitive references, attributes, term scope, overrides, cycles, unresolved references and long chains. Tests/build not run by the agent. V133 dependency security audit passed; automated dist sync followed (43ea0e3). Main updated directly, generated dist left to CI. Separate attrs/rich public argument contracts remain to be audited.

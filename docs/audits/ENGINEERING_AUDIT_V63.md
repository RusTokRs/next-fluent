# Engineering audit V63 — 2026-12-08

## V63-01 — CI regressions
After V62 dist synchronization (89a8543), the Node 22 / Next 15 Ubuntu CI job recorded 881 passing tests and two failures (audit-v13 and audit-v15). Restore single-visible-binding forward resolution and advisory dynamic-key reporting for conventional translator names backed by same-file factory evidence. Keep sibling namespaces isolated. The original failing tests are unchanged.

## V63-02 — factory aliases and annotations
Recognize named factory imports from next-fluent entry points, including aliased imports, and simple qualified type annotations (with non-nested type arguments). Avoid treating explicitly unrelated named imports and locally shadowed factory aliases as package factories. Existing heuristic recognition without imports remains for compatibility.

## V63-03 — JSX attribute extraction
Do not mistake IDs in nested JSX or object expressions for the outer message ID. A later spread can override an explicit ID; a later explicit ID wins. Comments inside expression attributes are stripped. JSX quoted text is not JS escape syntax; entity-encoded IDs remain advisory.

## Verification and limitations
Six regression tests added. No existing test or coverage gate weakened. Local tests were not run at the owner's request. V62 generated dist was synchronized before this pass; V63 source still requires the repository build and generated dist synchronization. No runtime dependencies added. The scanner remains heuristic, not a full AST resolver: namespace imports, complex generics/destructuring, reassignment and JSX entity decoding are outside this pass.

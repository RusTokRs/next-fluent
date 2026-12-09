# Engineering audit V88 — 2026-12-08

## Finding

- **V88-01 (P1, release verification):** The consumer contract symlinked the entire repository into a temporary project. In addition, its dynamic ESM imports originated in the repository itself, where package self-reference can resolve the source checkout. Neither path verifies npm's file selection, so an excluded entry point or declaration can pass the gate but fail after publication.

## Fix

- Pack the already-built project into a real npm tarball and install it in the temporary consumer. Disable lifecycle scripts only for these test-local npm operations; actual publish and prepack gates are unchanged.
- Resolve ESM entries from a module inside the temporary consumer; retain the CJS, ESM config and type checks against the installed package.
- Keep the matrix's selected peer versions via links, using Windows junctions. Clean inherited npm configuration for nested npm calls, including publish dry-run settings.
- Clean up the temporary consumer even when setup fails.

## Verification

- Static inspection only; tests and build were not run in this pass.
- Existing consumer contract is the regression gate: missing packed exports or declaration files must now fail against the installed package.
- No source or generated dist files were modified. The previously reported dist synchronization and full CI status remain outstanding.

# Engineering audit V95 — 2026-12-08

## Finding

- **V95-01 (P1, published TypeScript compatibility):** README and package guidance promise TypeScript 5.1+ consumers, but the installed-consumer contract only ran the repository's pinned TypeScript 7 compiler. Public declarations could therefore accidentally depend on syntax or type-system features introduced after 5.1 without any CI failure.

## Fix

- Install exact TypeScript 5.1.6 and a Node 22-compatible `@types/node` in the isolated npm-tarball consumer.
- Typecheck the packed declarations with TypeScript 5.1 under `moduleResolution: bundler` and `nodenext`, plus the root `react-server` custom condition under bundler resolution. Keep the existing TypeScript 7 checks unchanged.

## Verification

- Static inspection only; no tests or builds were run.
- The full CI consumer contract will now enforce the declared TypeScript floor on the actual packed package.

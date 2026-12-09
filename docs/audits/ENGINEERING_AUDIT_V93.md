# Engineering audit V93 — 2026-12-08

## Finding

- **V93-01 (P2, CI matrix correctness):** The matrix installed Next 16 explicitly only in `next: 16` cells and relied on the package's default `devDependency` for `next: 15` cells. The open Dependabot PR #22 upgrades that default dependency from Next 15.5.29 to 16.5.0. If merged, every `next: 15` matrix job would continue using Next 16 and fail the existing `NEXT_FLUENT_NEXT_MAJOR` guard rather than actually testing the supported Next 15 line.

## Fix

- Install `next@^${{ matrix.profile.next }}` in every matrix cell, with lockfile and manifest writes disabled. The tested Next major is now independent of the default devDependency and Dependabot updates.

## Verification

- Static inspection; no tests or workflow runs were executed in this pass.
- The matrix's existing runtime major assertion remains enabled and will verify each installed version in CI.

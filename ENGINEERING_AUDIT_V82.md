# Engineering audit V82 — 2026-12-08

## Finding

- **V82-01:** `matchTemplate` intentionally represents an absent optional catch-all (`[[...rest]]`) as an empty array so the route can still be rendered. `localizePath` treated every matched parameter name as consumed, even when its value was `[]`. Consequently, a normal string href such as `/docs?rest=page` lost the unrelated search parameter `rest` when the route had an empty optional catch-all named `rest`.

## Fix

- Exclude empty optional-catch-all values from the consumed-query list while preserving the existing internal/target parameter ordering and duplicate entries. Empty arrays remain valid for rendering an omitted optional catch-all, but do not consume a same-named search parameter.
- The first implementation used a `Set` and removed duplicate consumed names. CI exposed an existing test contract for those duplicate entries; V84 restores that behavior while keeping the empty-value filter.
- Add a regression test for `/docs?rest=page` and preserve the existing empty-tail matching contract (`params: { rest: [] }`).

## Verification

- Source and regression test committed. CI caught and drove the V84 compatibility follow-up for duplicate consumed-name entries. Local tests were not run, per the repository owner's instruction.
- CI will rerun with the V80 security fix and V81 measured size-budget rebaseline. Generated `dist/` synchronization remains a separate outstanding task.

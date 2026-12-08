# Engineering audit V116 — 2026-12-08

## Findings

- **V116-01 (P1, custom catalog loaders had no shared root-bound read primitive):** the public \`readCatalog(file)\` accepts an arbitrary filesystem path and intentionally follows symlinks. That is useful for CLI workflows and shared catalogs, but it leaves each application request loader to independently implement path-component validation and root containment. The README's basic server example used \`path.join\` plus \`readFile\`, with no reusable guard against an unexpected path component or a symlink target outside the message directory.
- **V116-02 (P2, path joining can erase traversal evidence):** validating a joined path after \`path.join(root, locale, namespace)\` cannot distinguish a caller-supplied \`..\` component that has already been normalized away. A safe primitive should accept raw components separately and reject separators and dot segments before joining.
- **V116-03 (P2, lexical containment alone does not stop symlink escapes):** a path can be lexically beneath a trusted root while its final symlink resolves to a file outside that root. The read boundary must compare real paths after symlink resolution.
- **V116-04 (P2, the installed-consumer contract did not assert a safe catalog read export):** the existing \`catalog-io\` entry was checked for importability, but its intended public safe-reader contract was not asserted by name.

## Fixes

- Add \`readCatalogFromRoot(root, ...segments)\` to the existing Node-only \`catalog-io\` entry. It validates every raw component before path resolution, rejects absolute/drive-qualified paths, separators, empty and dot segments, control characters, and unsupported extensions.
- Resolve the trusted root and target with \`realpath\`; reject any target outside the root, while continuing to allow symlinks whose resolved target remains inside it.
- Require the target to be a regular file and open the resolved target with \`O_NOFOLLOW\` where the platform supports it, then parse FTL/JSON through the same shared content parser as \`readCatalog\`, using the requested filename extension for compatibility with in-root aliases.
- Reject Windows drive/alternate-stream syntax, trailing dot/space aliases and reserved device-name components in addition to POSIX traversal forms.
- Update the documented server loader to use the root-confined API and extend the installed-consumer contract.
- Add adversarial tests for traversal, absolute and Windows paths, invalid extensions, missing roots, JSON conversion, BOM handling, and internal/external symlinks.

## Compatibility

- Existing \`readCatalog(file)\`, catalog discovery, and the documented support for symlinked catalogs remain unchanged. The new helper is opt-in and deliberately stricter for application request loaders.
- The helper is exported from the lightweight Node-only \`@rustokrs/next-fluent/catalog-reader\` entry and re-exported from the existing \`catalog-io\` tooling entry. The request-loader path does not import typegen, CLI or plugin code.

## Verification

- Tests were not run locally, per the repository owner's instruction.
- The CI matrix for the previous V115 source and generated-dist state was in progress when this pass began; results will be recorded after the new commit.
- Generated \`dist/\` must be rebuilt by CI and synchronized from its build artifact. No generated file is hand-edited.

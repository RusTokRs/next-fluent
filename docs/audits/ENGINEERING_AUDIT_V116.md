# Engineering audit V116 — 2026-12-08

## Findings

- **V116-01 (P1, custom catalog loaders had no shared root-bound read primitive):** the public \`readCatalog(file)\` accepts an arbitrary filesystem path and intentionally follows symlinks. That is useful for CLI workflows and shared catalogs, but it leaves each application request loader to independently implement path-component validation and root containment. The README's basic server example used \`path.join\` plus \`readFile\`, with no reusable guard against an unexpected path component or a symlink target outside the message directory.
- **V116-02 (P2, path joining can erase traversal evidence):** validating a joined path after \`path.join(root, locale, namespace)\` cannot distinguish a caller-supplied \`..\` component that has already been normalized away. A safe primitive should accept raw components separately and reject separators and dot segments before joining.
- **V116-03 (P2, lexical containment alone does not stop symlink escapes):** a path can be lexically beneath a trusted root while its final symlink resolves to a file outside that root. The read boundary must compare real paths after symlink resolution.
- **V116-04 (P2, the installed-consumer contract did not assert a safe catalog read export):** the existing \`catalog-io\` entry was checked for importability, but its intended public safe-reader contract was not asserted by name.

## Fixes

- Add asynchronous \`readCatalogFromRoot(root, ...segments)\` to the lightweight Node-only \`catalog-reader\` entry. It validates every raw component before path resolution, rejects absolute/drive-qualified paths, separators, empty and dot segments, control characters, and unsupported extensions.
- Resolve and read files asynchronously, require a regular file, and open the resolved target with \`O_NOFOLLOW\` where the platform supports it. Parse FTL/JSON through the same shared content parser as \`readCatalog\`, using the requested filename extension for compatibility with in-root aliases.
- Reject Windows drive/alternate-stream syntax, trailing dot/space aliases and reserved device-name components in addition to POSIX traversal forms.
- Re-export the reader from \`catalog-io\`, use the lightweight reader in the documented server request-config example, and extend the installed-consumer contract.
- Add adversarial tests for traversal, absolute and Windows paths, invalid extensions, missing roots, JSON conversion, BOM handling, and internal/external file and directory symlinks.

## Compatibility

- Existing \`readCatalog(file)\`, catalog discovery, and the documented support for symlinked catalogs remain unchanged. The new helper is opt-in and deliberately stricter for application request loaders.
- The asynchronous helper is exported from the lightweight Node-only \`@rustokrs/next-fluent/catalog-reader\` entry and re-exported from the existing \`catalog-io\` tooling entry. It avoids blocking the request event loop and does not import typegen, CLI or plugin code.

## Verification

- Tests were not run locally, per the repository owner's instruction.
- The pre-sync CI matrix #48134419471 completed all eight configurations: every lint, test-suite and coverage-floor step passed. The only failure in each job was the expected generated-\`dist/\` synchronization gate.
- The generated output was committed from CI artifact #16200582777 in commit \`0b7af2940b86033db151cbfc8bea80b207f426d6\`; the generated files were not hand-edited.
- A post-sync CI run is pending and will verify the committed output against a fresh build.

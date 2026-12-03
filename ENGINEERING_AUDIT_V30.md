# Engineering audit V30 — 2026-12-03

## Findings and fixes

### V30-01 — P1: A missing catalog directory permanently disabled type generation in next dev

The plugin performed initial type generation and started watchCatalogs inside the same try block. When the default messages directory did not exist yet, writeTypeDeclarations threw and control skipped the watcher setup. Creating the directory later did nothing until Next.js restarted.

Fix: development now starts the watcher even after an initial input error. The watcher polls missing paths and regenerates as soon as the directory or catalog appears. The plugin also retries once after attaching the watcher to close the race where the path appears between the first failed generation and the watcher's initial snapshot. Production remains fail-fast.

### V30-02 — P2: watchCatalogs rejected single-file inputs despite typegen supporting them

TypegenPluginOptions documents that input may be either a catalog file or a directory, and writeTypeDeclarations already supports both. watchCatalogs unconditionally required a directory, so a single-file configuration generated declarations once and then logged an error instead of watching changes.

Fix: snapshots now handle both a directory tree and an individual .ftl/.json file. File inputs use polling because fs.watch cannot reliably follow atomic file replacement across editors.

### V30-03 — P2: A removed directory could leave a non-unref watcher permanently attached to a dead path

When a watched directory disappeared, fs.watch could fail asynchronously or stop observing the old inode. The old watcher reported the error but had no recovery path if the directory was recreated.

Fix: fs.watch errors and rename events now close the stale watcher and fall back to polling. Polling detects recovery and regenerates without restarting the process.

## Verification status

- Added test/audit-v30.test.mjs for missing-directory recovery, single-file watching, missing-file recovery and plugin startup after initial generation failure.
- Tests, typecheck, lint and build were not run, per the repository owner's instruction.

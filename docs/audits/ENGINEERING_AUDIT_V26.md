# Engineering audit V26 — 2026-12-03

## Scope and method

- Audited the current main tree of RusTokRs/next-fluent.
- No AGENTS.md exists anywhere in the repository tree. Existing guidance in CONTRIBUTING.md, the engineering review, and prior audit reports was used.
- Reviewed the current TypeScript 7.1 nightly setup, package scripts, TypeScript wrapper, type-generation path, catalog normalization, route validation, URL-object handling, and catalog watcher.
- Inspected GitHub Actions for commit 928756f49fff7005667659bf6758c7aa3dbbad36 (run 47124232912). The build and dist-sync steps passed; ESLint failed in all eight matrix cells at src/typegen.ts because Array.isArray widened the readonly source array to any[]. The TypeScript 7.1 version probe passed, but the typecheck step was skipped after the lint failure.
- Per the requested workflow, no test suite or local validation command was run. Regression tests were added for the findings below; the repository owner should run them.

## Findings and fixes

### V26-01 — P1: Type generation leaked any under the TypeScript 7.1-aware lint configuration

generateTypeDeclarations used Array.isArray directly on the union MessageSource | readonly MessageSource[]. The built-in predicate narrows to mutable any[], and the loop passed each untrusted element into extractMessagesFromFtl. This made every CI matrix cell fail @typescript-eslint/no-unsafe-argument.

Fix: Added an explicit readonly-array guard that validates every own index and accepts only strings, FTL string arrays, and plain JSON catalogs. The generated ESM and CommonJS artifacts were updated with the same logic.

### V26-02 — P2: Sparse catalog arrays silently lost missing entries

Array.prototype.every skips sparse holes. A sparse FTL source array therefore passed isFluentSourceArray, after which iteration silently skipped the missing catalog entry. The same validation pattern existed for configured locale arrays.

Fix: Both guards now check every index with Object.hasOwn before accepting the value. Sparse catalog arrays fail with the existing catalog validation error; sparse locale arrays fail at configuration validation.

### V26-03 — P1: URL-object pathnames could rewrite the authority and create an open redirect

absoluteUrlFromObject concatenated pathname directly after the host. A value such as pathname: '@evil.example' produced https://example.com@evil.example, which the URL parser interprets as userinfo plus the attacker-controlled host. Raw auth also allowed # and other authority delimiters to change URL parsing.

Fix: URL-object paths are normalized to an absolute path and validated; userinfo is percent-encoded while preserving the username/password separator; ports are range-checked; the URL is parsed through the platform URL implementation before being returned.

### V26-04 — P1: Removing a watched catalog directory could overwrite generated declarations with an empty file

The polling watcher represented both an empty directory and a missing/unreadable directory with the same empty-string snapshot. Deleting the watched directory therefore looked like a catalog change, and regeneration could replace the last valid declarations with an empty declaration file.

Fix: A snapshot now distinguishes unavailable directories with null. The watcher reports the unavailable target once, skips regeneration while it is missing, and regenerates after the directory is restored. The debounced writer also rechecks the directory immediately before writing to close the deletion race.

### V26-05 — P2: Routing validation accepted malformed path templates and invalid locale-prefix containers

Pathname templates and basePath could contain query/hash delimiters, backslashes, repeated separators, encoded slash/backslash, encoded traversal segments, or malformed percent escapes. Such values were accepted even though route rendering treats them as path templates. localePrefix and its prefixes map also accepted non-plain containers such as arrays and class instances.

Fix: Pathname templates and base paths are validated as safe absolute paths; locale-prefix configuration requires plain records, and encoded traversal/separator segments are rejected. Locale-specific pathname lookups now require own properties, avoiding inherited values.

## TypeScript 7 assessment

- The repository already pins a TypeScript 7.1 nightly native compiler and routes typecheck through scripts/tsc.mjs. The classic TypeScript installation remains only for the current typescript-eslint compatibility path.
- TypeScript 7.1's new ambient-module import attributes are not applied to .ftl: the package does not provide an FTL text loader, so requiring with { type: "text" } would promise runtime behavior the Next integration does not implement.
- ES2026 was not selected as the target. The package deliberately supports Node 22 and keeps its runtime API floor at ES2022; compiler support for a newer target is not a reason to emit code requiring a newer runtime.
- The current CI run did not reach the actual TypeScript 7.1 typecheck. The owner should run npm run typecheck (and the test suite) after this commit.

## Files changed

- src/catalog.ts, src/typegen.ts, src/utils.ts, src/catalog-io.ts, src/route-engine.ts, src/nav-url.ts
- Matching ESM and CommonJS files under dist/
- test/audit-v26.test.mjs
- CHANGELOG.md, docs/AUDITS.md

## Verification status

- Source and distribution changes were prepared together to preserve the package's checked-in build artifacts.
- No tests, typecheck, lint, build, or browser tests were run in this pass, by request.
- The regression cases are encoded in test/audit-v26.test.mjs; run the normal project checks before release.

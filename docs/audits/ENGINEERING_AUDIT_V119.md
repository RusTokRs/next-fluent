# Engineering audit V119 — 2026-12-08

## Findings and fixes

- **V119-01 (P1, instance fallback loader allow-list bypass):** V117 resolved explicit primary locales at the public API boundary, but server fallback loading invoked the instance request-config callback directly. Unsupported fallback locales reached application code; aliases reached it with unconfigured spelling. Resolve every locale again at the instance-scoped loader boundary, preserving the configured spelling. Explicit fallback messages that do not invoke the loader remain unaffected.
- **V119-02 (P1, named-pipe denial of service):** the safe catalog reader checked the descriptor type only after opening the target. A FIFO with a catalog extension could block a worker indefinitely waiting for a writer. Check the resolved target before opening, add O_NONBLOCK where supported, and retain the descriptor-level regular-file check. Document that the trusted root and its ancestors must not be concurrently writable by untrusted users; this is not a general filesystem sandbox.

## Regression coverage

- Verify accepted fallback aliases reach the application loader in configured spelling and unsupported single/list fallbacks never reach that loader.
- Exercise a POSIX FIFO from a subprocess with a bounded timeout, so a regression cannot hang the test runner.

## Verification

- No local tests were run at the owner's request.
- Local Git access failed because github.com cannot be resolved in the execution environment. The GitHub connector was used to commit the source, tests and documentation.
- Generated dist/ is intentionally not hand-edited. A successful CI build artifact must be synchronized before this pass can be considered complete; the dist freshness gate remains unchanged.

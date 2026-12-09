# Engineering audit V138 — 2026-12-09

- V138-01: V137 CI 48303956289 failed ESLint on Object.create's any result in Intl.NumberFormat; all eight test steps skipped. Type the null-prototype options record without disabling lint. Security audit passed; automated dist sync followed (a372c61).
- V138-02: Native directory watcher may not receive edits through linked files outside its tree. Supplement native events with metadata polling, use structured signatures including device/root identity, unref debounced timer when requested. This adds periodic metadata IO for native watchers.
- V138-03: Pseudo rollback could delete a destination modified by another process after an earlier successful replacement. Verify staged identity and contents before restoring; preserve conflicting files and report retained recovery directories. Restore backup directly by rename. This is best-effort conflict detection, not a cross-process lock; races between the last check and rename and process crashes remain possible.
- V138-04: Typegen cleanup errors could mask a primary rename failure or report failure after a successful install. Warn separately instead.

Added regression tests for linked-file watching, concurrent rollback conflict and cleanup error precedence. No agent tests/build run. Main updated directly, generated dist left to CI. V137 formatter tests and size changes remain unverified until CI.

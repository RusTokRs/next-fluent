# Engineering audit V38 — 2026-12-04

## Finding

### V38-01 — P2: A consumer could mutate the shared request instant through a returned Date reference

The request store held the Date object returned by the application's request config, and getNow() returned that same object. getRequestConfigSnapshot() also returned the same Date it wrote into the store. Date is mutable even when its containing object is readonly, so a Server Component could call setTime() on either returned value and silently change the instant observed by sibling components later in the same render. This breaks the expectation that one request sees one stable configured instant.

Fix: validate request-config now values as valid Date instances, clone the config Date when it enters the request store, clone again when a snapshot is returned, and have getNow() return a defensive copy. getRequestConfigSnapshot() stores its own copy rather than sharing the caller-facing Date. The timestamp remains stable across calls while each consumer receives an independently mutable object.

Regression coverage: the live Next integration route mutates both the Date from its own config snapshot and a Date returned by getNow(), then verifies that subsequent getNow() calls and an alternate-locale snapshot still leave the active request's configured instant unchanged.

## Verification status

- Updated source and generated ESM server runtime; extended the real Next integration fixture and matrix assertions.
- Invalid runtime values for request-config now are rejected with an actionable error.
- No local build, tests, typecheck, or lint commands were run; the repository owner runs local tests.
- GitHub Actions will run the full matrix after this commit. Do not mark this pass closed until build, check-dist, tests, and Next integration are green.

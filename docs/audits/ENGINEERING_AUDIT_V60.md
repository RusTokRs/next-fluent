# Engineering audit V60 — 2026-12-08

## Scope

Independent follow-up to V59 on `main`. Reviewed the usage analyzer's ignore-directive handling and lexical masking of regular expressions, with the current CI coverage report as the baseline.

## Findings and fixes

- **V60-01 (P2, CLI correctness):** `ignoredLines()` searched raw source lines for `next-fluent-ignore`. The documented comment directive therefore also activated when the same text appeared in a string literal or JSX text, suppressing a real `missing` or `dynamic` finding on the following line. Ignore markers are now read from a comment-only lexical view: code, strings, templates and regex literals are masked while line and block comments are retained. Existing same-line/next-line directive semantics are preserved.

- **V60-02 (P2, usage analysis):** The regex lexer treated every closing parenthesis as the end of an expression. A regex literal used as an `if`/`while`/`for`/`with` body expression was consequently scanned as code, so text such as `/t('orphan-key')/` could falsely mark a catalog key as used. Conversely, division immediately after postfix `++` or `--` could be mistaken for a regex delimiter and hide a real translator call between division operators. The scanner now tracks control-condition parentheses and distinguishes postfix increment/decrement from unary/binary operators.

## Regression coverage

- Added cases proving marker text in ordinary strings and JSX does not suppress missing-key findings.
- Added a regex-after-control-condition case proving regex contents do not count as translator calls.
- Added a postfix-increment division case proving real calls remain visible to the usage analyzer.
- Retained the existing line-comment directive and regex-literal coverage.

## Verification

- No local build or tests were run, per the repository owner's instruction.
- The observed pre-change CI baseline on `main` (`64c087ab4345473cc2017f571fc7c175a4a87f6c`) passed build, generated-output synchronization, ESLint, TypeScript 7.1, generated consumer types, consumer contract, all 867 unit tests, and edge-runtime compatibility.
- The baseline coverage gate remained below its unchanged aggregate floors: 96.80% lines and 92.88% branches versus 97% and 93%; functions passed at 98.65%. Focused middleware coverage passed.
- The new regression cases and source changes are committed for CI verification. Generated `dist/usage.js` must be synchronized from the CI build artifact before this pass is considered fully verified.

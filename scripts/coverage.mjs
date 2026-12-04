#!/usr/bin/env node
/**
 * Coverage gate.
 *
 * The audit reports have quoted coverage numbers since pass 15, and every one of
 * them came from an ad-hoc `node --test --experimental-test-coverage` invocation
 * that nothing recorded and nothing enforced. This makes the number a checked
 * artifact.
 *
 * Two decisions worth stating.
 *
 * The report is scoped to `dist/`. Node's `# all files` row otherwise averages in
 * the test files and the scripts that run them, which measures the harness rather
 * than the library — and it moves whenever a test defines a stub callback that is
 * never called. That is not hypothetical: it is exactly how the first version of
 * this gate came to report 95.72% functions for a library that is at 96.80%.
 *
 * The floors are Node's own `--test-coverage-*` thresholds rather than a parsed
 * comparison, so the runner decides and sets the exit code. They sit a little
 * under the current figures rather than on them: a gate that must be edited every
 * time a branch is added teaches people to edit the gate.
 *
 * Coverage is measured against `dist/` because that is what ships; `check-dist`
 * keeps it in sync with `src/`.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMiddlewareSuiteSource } from './coverage-suite.mjs';

const FLOORS = { lines: 97, branches: 93, functions: 96.5 };

// The complete CI test step already runs every test file. For the coverage
// pass, keep the middleware entry in one worker: isolated workers otherwise
// report competing profiles for the same dist URL instead of one useful profile.
const allTestFiles = fs.readdirSync(path.join(process.cwd(), 'test'), { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.test.mjs'))
  .map((entry) => path.join('test', entry.name));
const middlewareImporterFiles = allTestFiles.filter((file) => {
  const source = fs.readFileSync(file, 'utf8');
  return source.includes('createI18nMiddleware') ||
    source.includes('dist/middleware.js') ||
    source.includes('next-fluent/middleware');
});
const middlewareSuiteFiles = middlewareImporterFiles
  .filter((file) => !['middleware-development.test.mjs', 'middleware-production.test.mjs'].includes(path.basename(file)))
  .sort((left, right) => {
    const priority = (file) => path.basename(file) === '000-middleware-coverage.test.mjs' ? 0
      : path.basename(file) === 'audit-v5.test.mjs' ? 1
      : 2;
    return priority(left) - priority(right) || (left < right ? -1 : left > right ? 1 : 0);
  });
const coverageTestFiles = allTestFiles.filter((file) => !middlewareImporterFiles.includes(file));
const middlewareSuitePath = path.join('test', '.middleware-coverage-suite.mjs');
const deferredMiddlewareTestFiles = middlewareImporterFiles.length - middlewareSuiteFiles.length;

const focusedMiddlewareRun = spawnSync(
  process.execPath,
  [
    '--test',
    '--experimental-test-coverage',
    '--test-coverage-include=dist/middleware.js',
    'test/000-middleware-coverage.test.mjs',
  ],
  {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: 'development' },
  }
);
const focusedMiddlewareReport = `${focusedMiddlewareRun.stdout ?? ''}\n${focusedMiddlewareRun.stderr ?? ''}`;
const focusedMiddlewareRow = focusedMiddlewareReport
  .split(/\r?\n/)
  .find((line) => /middleware\.js\s+\|/.test(line));
if (focusedMiddlewareRun.status !== 0) {
  console.error(focusedMiddlewareReport);
  process.exit(focusedMiddlewareRun.status ?? 1);
}
console.log(
  `[next-fluent] Focused middleware coverage: ${focusedMiddlewareRow?.trim() ?? 'not reported'}.`
);

fs.writeFileSync(
  middlewareSuitePath,
  createMiddlewareSuiteSource(middlewareSuiteFiles)
);

const reportPath = path.join(os.tmpdir(), `next-fluent-coverage-${process.pid}.tap`);
fs.rmSync(reportPath, { force: true });

const run = spawnSync(
  process.execPath,
  [
    '--test',
    '--test-reporter=dot',
    '--test-reporter=tap',
    '--test-reporter-destination=stdout',
    `--test-reporter-destination=${reportPath}`,
    '--experimental-test-coverage',
    '--test-coverage-include=dist/**',
    `--test-coverage-lines=${FLOORS.lines}`,
    `--test-coverage-branches=${FLOORS.branches}`,
    `--test-coverage-functions=${FLOORS.functions}`,
    ...coverageTestFiles,
    middlewareSuitePath,
  ],
  {
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: 'development', NEXT_FLUENT_COVERAGE_RUN: '1' },
  }
);

fs.rmSync(middlewareSuitePath, { force: true });

const report = fs.existsSync(reportPath) ? fs.readFileSync(reportPath, 'utf8') : '';
fs.rmSync(reportPath, { force: true });

const reportLines = report.split(/\r?\n/);
const testTotals = reportLines.filter((line) => /^# (?:tests|pass|fail) \d+/.test(line));
const middlewareProbeNames = [
  'middleware validates cookie options',
  'middleware enforces trusted hosts',
  'forwarded hosts are trusted only',
  'domain routing redirects a locale prefix',
  'all locale-prefix strategies preserve',
  'localized slugs rewrite, infer locale',
  'cookie writes distinguish document responses',
  'middleware supports basePath',
  'middleware supports entries-only headers',
];
const middlewareProbes = middlewareProbeNames.filter((name) => report.includes(name));
const skippedMiddlewareProbes = middlewareProbes.filter((name) =>
  reportLines.some((line) => line.includes(name) && line.includes('# SKIP'))
);
console.log(
  `[next-fluent] Coverage worker: ${testTotals.join(' / ') || 'no TAP totals'}; ` +
    `middleware probes: ${middlewareProbes.length}/${middlewareProbeNames.length}; ` +
    `skipped: ${skippedMiddlewareProbes.length}; ` +
    `middleware tests aggregated in one worker: ${middlewareSuiteFiles.length}; ` +
    `environment-specific middleware tests deferred to the full suite: ${deferredMiddlewareTestFiles}.`
);

if (run.stdout) process.stdout.write(run.stdout);
if (run.stderr) process.stderr.write(run.stderr);

if (run.status !== 0) {
  const reportLines = report.split(/\r?\n/);
  const coverageStart = reportLines.findIndex((line) => line.includes('start of coverage report'));
  const diagnostics = coverageStart >= 0
    ? reportLines.slice(coverageStart).join('\n')
    : reportLines.slice(-60).join('\n');
  if (diagnostics.trim()) console.error(diagnostics);
  console.error(
    `[next-fluent] Coverage or the test suite failed (exit ${run.status}). ` +
      `Floors for dist/: ${FLOORS.lines}% lines, ${FLOORS.branches}% branches, ${FLOORS.functions}% functions.`
  );
  process.exit(run.status ?? 1);
}

const summary = report
  .split(/\r?\n/)
  .find((line) => /^\s*#\s*all files\s*\|/.test(line));

console.log(
  summary
    ? `[next-fluent] Coverage above the floor (dist/ only): ${summary.split('|').slice(1, 4).map((c) => c.trim()).join('% / ')}%.`
    : '[next-fluent] Coverage above the floor.'
);

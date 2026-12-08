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
import { pathToFileURL } from 'node:url';

const FLOORS = { lines: 97, branches: 93, functions: 96.5 };

function uncoveredBranchLocations(coverageDirectory, relativePath) {
  const absolutePath = path.resolve(process.cwd(), relativePath);
  const fileUrl = pathToFileURL(absolutePath).href;
  const source = fs.readFileSync(absolutePath, 'utf8');
  const locations = new Set();

  for (const name of fs.readdirSync(coverageDirectory)) {
    if (!name.endsWith('.json')) continue;
    let coverage;
    try {
      coverage = JSON.parse(fs.readFileSync(path.join(coverageDirectory, name), 'utf8'));
    } catch {
      continue;
    }
    for (const file of coverage.result ?? []) {
      if (file.url !== fileUrl) continue;
      for (const fn of file.functions ?? []) {
        if (!fn.isBlockCoverage) continue;
        for (const range of fn.ranges ?? []) {
          if (range.count !== 0) continue;
          const line = source.slice(0, range.startOffset).split('\n').length;
          locations.add(String(line) + ' (' + (fn.functionName || '<anonymous>') + ')');
        }
      }
    }
  }

  return [...locations].sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10));
}

// Run the middleware probe as a direct node:test entry point so its tests
// and the middleware module share one V8 coverage session. The main suite keeps
// middleware excluded because it is independently gated here.
// The complete CI test step still executes every middleware test file.
const allTestFiles = fs.readdirSync(path.join(process.cwd(), 'test'), { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.test.mjs'))
  .map((entry) => path.join('test', entry.name));
// Keep the full suite in the main worker so its non-middleware modules are
// measured normally. The dedicated middleware probe owns the separate gate.
const coverageTestFiles = allTestFiles;

const middlewareCoverageDirectory = path.join(os.tmpdir(), 'next-fluent-middleware-v8-' + process.pid);
fs.rmSync(middlewareCoverageDirectory, { recursive: true, force: true });
fs.mkdirSync(middlewareCoverageDirectory, { recursive: true });

const focusedMiddlewareRun = spawnSync(
  process.execPath,
  [
    '--experimental-test-coverage',
    '--test-coverage-include=dist/middleware.js',
    `--test-coverage-lines=${FLOORS.lines}`,
    `--test-coverage-branches=${FLOORS.branches}`,
    `--test-coverage-functions=${FLOORS.functions}`,
    'test/000-middleware-coverage.test.mjs',
  ],
  {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: 'development', NODE_V8_COVERAGE: middlewareCoverageDirectory },
  }
);
const focusedMiddlewareReport = `${focusedMiddlewareRun.stdout ?? ''}\n${focusedMiddlewareRun.stderr ?? ''}`;
const focusedMiddlewareRow = focusedMiddlewareReport
  .split(/\r?\n/)
  .find((line) => /middleware\.js\s+\|/.test(line));
if (focusedMiddlewareRun.status !== 0) {
  console.error(focusedMiddlewareReport);
  const uncovered = uncoveredBranchLocations(middlewareCoverageDirectory, 'dist/middleware.js');
  if (uncovered.length > 0) {
    console.error('[next-fluent] Uncovered middleware branches:');
    console.error(uncovered.map((location) => '  - ' + location).join('\n'));
  }
  fs.rmSync(middlewareCoverageDirectory, { recursive: true, force: true });
  process.exit(focusedMiddlewareRun.status ?? 1);
}
fs.rmSync(middlewareCoverageDirectory, { recursive: true, force: true });
console.log(
  `[next-fluent] Focused middleware coverage: ${focusedMiddlewareRow?.trim() ?? 'not reported'}.`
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
    '--test-coverage-exclude=dist/middleware.js',
    `--test-coverage-lines=${FLOORS.lines}`,
    `--test-coverage-branches=${FLOORS.branches}`,
    `--test-coverage-functions=${FLOORS.functions}`,
    ...coverageTestFiles,
  ],
  {
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: 'development', NEXT_FLUENT_COVERAGE_RUN: '1' },
  }
);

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
  'middleware covers cross-locale route mapping',
  'root redirects resolve against the origin',
  'root paths cover locale-prefix strategies',
  'rewrite signal token uses Web Crypto fallback',
];
const middlewareProbes = middlewareProbeNames.filter((name) => focusedMiddlewareReport.includes(name));
const skippedMiddlewareProbes = middlewareProbes.filter((name) =>
  focusedMiddlewareReport.split(/\r?\n/).some((line) => line.includes(name) && line.includes('# SKIP'))
);
if (middlewareProbes.length !== middlewareProbeNames.length || skippedMiddlewareProbes.length > 0) {
  console.error(focusedMiddlewareReport);
  console.error('[next-fluent] The focused middleware coverage suite did not execute every probe.');
  process.exit(1);
}
console.log(
  `[next-fluent] Coverage worker: ${testTotals.join(' / ') || 'no TAP totals'}; ` +
    `middleware probes: ${middlewareProbes.length}/${middlewareProbeNames.length}; ` +
    `focused middleware floors: ${FLOORS.lines}% lines, ${FLOORS.branches}% branches, ${FLOORS.functions}% functions.`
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
      `Floors for dist/ excluding the separately gated middleware module: ${FLOORS.lines}% lines, ${FLOORS.branches}% branches, ${FLOORS.functions}% functions.`
  );
  process.exit(run.status ?? 1);
}

const summary = report
  .split(/\r?\n/)
  .find((line) => /^\s*#\s*all files\s*\|/.test(line));

console.log(
  summary
    ? `[next-fluent] Coverage above the floor (dist/ excluding separately gated middleware): ${summary.split('|').slice(1, 4).map((c) => c.trim()).join('% / ')}%.`
    : '[next-fluent] Coverage above the floor.'
);

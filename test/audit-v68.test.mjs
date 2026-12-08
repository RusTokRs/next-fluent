import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeUsage } from '../dist/usage.js';

const catalogs = { en: 'nav-home = Home\nhello = Hello\norphan = Orphan\n' };
const analyze = (content) => analyzeUsage(catalogs, [{ path: 'app/page.tsx', content }]);

test('nested template interpolation with a regex containing commas stays one call argument', () => {
  const tick = String.fromCharCode(96);
  const interpolation = '$' + '{';
  const expression = tick + 'prefix-' + interpolation + '/a,b/.test(value)}' + tick;
  const report = analyze([
    "const t = useTranslations('nav');",
    't(' + expression + ', { fallback: "a,b" });',
    "t('home');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['nav-home']);
  assert.equal(report.dynamicSites, 1);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
});

test('many parameter/default ranges are indexed without changing binding results', () => {
  const lines = ["const t = useTranslations('nav');"];
  for (let index = 0; index < 250; index++) {
    lines.push('function helper' + index + '(value' + index + ' = t = fallback' + index + ') { return value' + index + '; }');
  }
  lines.push("t('home');");
  const report = analyze(lines.join('\n'));
  assert.deepEqual(report.usedKeys, ['nav-home']);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing' || issue.kind === 'dynamic'), []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeUsage } from '../dist/usage.js';

test('writes to an outer translator inside destructuring defaults are tracked', () => {
  const report = analyzeUsage(
    { en: 'nav-home = Home\n' },
    [{ path: 'app/page.tsx', content: [
      "let t = useTranslations('nav');",
      'function helper(props) { const { value = t = formatter } = props; }',
      "t('home');",
    ].join('\n') }]
  );
  assert.deepEqual(report.usedKeys, []);
  assert.ok(report.issues.some((issue) => issue.kind === 'unused' && issue.key === 'nav-home'));
});

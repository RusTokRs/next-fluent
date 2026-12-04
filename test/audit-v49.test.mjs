import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeUsage } from '../dist/usage.js';

test('usage analysis accepts complete type assertions but does not swallow runtime concatenation', () => {
  const report = analyzeUsage(
    { en: 'hello = Hello\ncheckout-title = Checkout\n' },
    [{
      path: 'app/page.tsx',
      content: [
        'const t = useTranslations();',
        "t('hello' as const);",
        "t('checkout-title' satisfies MessageKey);",
        "t('hello' as string + 'suffix');",
        "t('hello' satisfies MessageKey + 'suffix');",
      ].join('\n'),
    }],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.usedKeys, ['checkout-title', 'hello']);
  assert.equal(report.dynamicSites, 2);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
  assert.deepEqual(
    report.issues.filter((issue) => issue.kind === 'dynamic').map((issue) => issue.line),
    [4, 5]
  );
});

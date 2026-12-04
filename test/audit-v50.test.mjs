import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeUsage } from '../dist/usage.js';

test('usage analysis decodes escaped single, double and template string keys', () => {
  const source = [
    'const t = useTranslations();',
    String.raw`t('checkout\\u002dtitle');`,
    String.raw`t("checkout\\x2dtitle");`,
    't(`checkout\\\\u002dtitle`);',
    String.raw`t('checkout\\u{2d}title');`,
  ].join('\\n');
  const report = analyzeUsage(
    { en: 'checkout-title = Checkout\\n' },
    [{ path: 'app/page.tsx', content: source }],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.usedKeys, ['checkout-title']);
  assert.equal(report.dynamicSites, 0);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'unused'), []);
});

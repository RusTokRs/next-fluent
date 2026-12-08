import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeUsage } from '../dist/usage.js';

const catalogs = {
  en: 'nav-home = Home\ncheckout-total = Total\nhello = Hello\norphan = Orphan\n',
};
const analyze = (content) => analyzeUsage(catalogs, [{ path: 'app/page.tsx', content }]);

test('object and array destructured locals shadow enclosing translator bindings', () => {
  const report = analyze([
    "const t = useTranslations('nav');",
    'function Component(props) {',
    '  const { t, label: localLabel } = props;',
    "  t('orphan');",
    '  const [translate] = props.translators;',
    "  translate('orphan');",
    '}',
    "t('home');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['nav-home']);
  assert.ok(report.issues.some((issue) => issue.kind === 'unused' && issue.key === 'orphan'));
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
});

test('typed destructuring and default assignments do not invalidate an outer translator', () => {
  const report = analyze([
    "const t = useTranslations('nav');",
    'function Component(props: Props) {',
    '  const { t = fallback }: Props = props;',
    "  t('hello');",
    '  const [label]: [string] = props.labels;',
    '}',
    "t('home');",
  ].join('\n'));
  assert.deepEqual(report.usedKeys, ['hello', 'nav-home']);
  assert.ok(report.issues.some((issue) => issue.kind === 'unused' && issue.key === 'orphan'));
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing' || issue.kind === 'dynamic'), []);
});

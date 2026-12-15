import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeUsage, formatUsageReport, IGNORE_MARKER } from '../dist/usage.js';

const CATALOG = `
hello = Hello
checkout-title = Checkout
checkout-total = Total
login = Sign in
    .placeholder = Email
    .submit = Sign in
orphan-key = Nobody renders me
banner-text = Text
`;

const file = (path, content) => ({ path, content });

function analyze(sources, options) {
  return analyzeUsage({ en: CATALOG }, sources, { referenceLocale: 'en', ...options });
}

test('recognizes translator factories from scoped package entry points', () => {
  const report = analyze([
    file(
      'app/page.tsx',
      [
        "import { useTranslations as useClientTranslations } from '@rustokrs/next-fluent/client';",
        "import { getTranslations as getServerTranslations } from '@rustokrs/next-fluent/server';",
        "const clientT = useClientTranslations('checkout');",
        "const serverT = await getServerTranslations({ namespace: 'checkout' });",
        "clientT('title');",
        "serverT('total');",
      ].join('\n')
    ),
  ]);

  assert.deepEqual(report.usedKeys, ['checkout-title', 'checkout-total']);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
});

test('resolves namespaced keys exactly like the runtime does', () => {
  // `useTranslations('checkout')` + t('title') must find `checkout-title`
  // (the kebab alias buildKeyCandidates produces), not report it missing.
  const report = analyze([
    file(
      'app/page.tsx',
      [
        "const t = useTranslations('checkout');",
        "t('title');",
        "t('total');",
        'const bare = useTranslations();',
        "bare('hello');",
      ].join('\n')
    ),
  ]);

  assert.deepEqual(report.usedKeys, ['checkout-title', 'checkout-total', 'hello']);
  assert.deepEqual(
    report.issues.filter((issue) => issue.kind === 'missing'),
    [],
    'namespaced keys were reported missing'
  );
});

test('supports the object form of getTranslations', async () => {
  const report = analyze([
    file(
      'app/page.tsx',
      "const t = await getTranslations({ namespace: 'checkout', locale });\nt('total');",
    ),
  ]);
  assert.deepEqual(report.usedKeys, ['checkout-total']);
});

test('reports catalog keys nobody renders', () => {
  const report = analyze([file('app/page.tsx', "const t = useTranslations();\nt('hello');")]);
  const unused = report.issues.filter((issue) => issue.kind === 'unused').map((issue) => issue.key);
  // Everything but `hello`, including the attributes: they are addressable
  // independently, so an attribute nobody renders is dead weight too.
  assert.deepEqual(unused, [
    'banner-text',
    'checkout-title',
    'checkout-total',
    'login',
    'login.placeholder',
    'login.submit',
    'orphan-key',
  ]);
});

test('--allow-unused and ignore prefixes suppress the unused report', () => {
  const off = analyze([file('a.tsx', "const t = useTranslations();\nt('hello');")], {
    reportUnused: false,
  });
  assert.deepEqual(off.issues.filter((issue) => issue.kind === 'unused'), []);

  const partial = analyze([file('a.tsx', "const t = useTranslations();\nt('hello');")], {
    ignore: ['orphan', 'banner'],
  });
  const unused = partial.issues.filter((issue) => issue.kind === 'unused').map((issue) => issue.key);
  assert.ok(!unused.includes('orphan-key'));
  assert.ok(!unused.includes('banner-text'));
  assert.ok(unused.includes('checkout-title'));
});

test('reports keys that are used but missing from the catalog', () => {
  const report = analyze([
    file('app/page.tsx', "const t = useTranslations();\nt('does-not-exist');"),
  ]);
  const missing = report.issues.filter((issue) => issue.kind === 'missing');
  assert.equal(missing.length, 1);
  assert.equal(missing[0].key, 'does-not-exist');
  assert.equal(missing[0].file, 'app/page.tsx');
  assert.equal(missing[0].line, 2);
});

test('reports call sites that cannot be checked statically', () => {
  const report = analyze([
    file(
      'app/page.tsx',
      [
        'const t = useTranslations();',
        'const key = pick();',
        't(key);',
        't(`item-${id}`);',
      ].join('\n')
    ),
  ]);
  const dynamic = report.issues.filter((issue) => issue.kind === 'dynamic');
  assert.equal(dynamic.length, 2);
  assert.deepEqual(dynamic.map((issue) => issue.line), [3, 4]);
  assert.equal(report.dynamicSites, 2);
});

test('t.attrs on a message without attributes is a defect', () => {
  const withAttributes = analyze([
    file('app/page.tsx', "const t = useTranslations();\nt.attrs('login');"),
  ]);
  assert.deepEqual(withAttributes.issues.filter((i) => i.kind === 'missing-attributes'), []);

  const withoutAttributes = analyze([
    file('app/page.tsx', "const t = useTranslations();\nt.attrs('hello');"),
  ]);
  const issue = withoutAttributes.issues.find((i) => i.kind === 'missing-attributes');
  assert.ok(issue, 'expected a missing-attributes issue');
  assert.equal(issue.key, 'hello');
});

test('t.attrs marks every attribute of the message as used', () => {
  // `t.attrs('login')` spreads all attributes at runtime, so none of them may
  // be reported as dead weight.
  const report = analyze([
    file('app/page.tsx', "const t = useTranslations();\nt.attrs('login');"),
  ]);
  assert.deepEqual(report.usedKeys, ['login', 'login.placeholder', 'login.submit']);
  const unused = report.issues.filter((issue) => issue.kind === 'unused').map((issue) => issue.key);
  assert.ok(!unused.includes('login.placeholder'));
  assert.ok(!unused.includes('login.submit'));
});

test('next-fluent-ignore suppresses one call site', () => {
  const marker = IGNORE_MARKER;
  const report = analyze([
    file(
      'app/page.tsx',
      [
        'const t = useTranslations();',
        `// ${marker}`,
        't(computedKey);',
        "t('hello');",
      ].join('\n')
    ),
  ]);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'dynamic'), []);
  assert.equal(report.dynamicSites, 0);
  assert.deepEqual(report.usedKeys, ['hello']);
});

test('ignore marker text outside comments does not suppress usage diagnostics', () => {
  const marker = IGNORE_MARKER;
  const report = analyze([
    file(
      'app/page.tsx',
      [
        'const t = useTranslations();',
        'const label = "' + marker + '";',
        "t('does-not-exist');",
        '<p>' + marker + '</p>',
        "t('still-missing');",
      ].join('\n')
    ),
  ]);
  assert.deepEqual(
    report.issues.filter((issue) => issue.kind === 'missing').map((issue) => issue.key),
    ['does-not-exist', 'still-missing']
  );
});
test('formatUsageReport groups findings by severity', () => {
  const report = analyze([
    file(
      'app/page.tsx',
      ['const t = useTranslations();', "t('hello');", "t('nope');", 't(other);'].join('\n')
    ),
  ]);
  const text = formatUsageReport(report);
  assert.match(text, /1\/8 keys used/);
  assert.match(text, /missing \(1\)/);
  assert.match(text, /dynamic \(1\)/);
  assert.match(text, /unused \(\d+\)/);
  // Missing comes before unused: severity order, not insertion order.
  assert.ok(text.indexOf('missing (') < text.indexOf('unused ('));
});

test('an unknown reference locale is refused, not silently empty', () => {
  assert.throws(
    () => analyzeUsage({ en: CATALOG }, [], { referenceLocale: 'de' }),
    /Reference locale "de" is not part of the analyzed catalogs/
  );
});

test('never writes to the catalog and never mutates its inputs', () => {
  const catalogs = { en: CATALOG };
  const sources = [file('app/page.tsx', "const t = useTranslations();\nt('hello');")];
  const before = JSON.stringify({ catalogs, sources });
  analyzeUsage(catalogs, sources, { referenceLocale: 'en' });
  assert.equal(JSON.stringify({ catalogs, sources }), before);
});

// --- Regressions from the third audit pass -------------------------------

test('a commented-out call site is not usage', () => {
  const report = analyze([
    file('app/page.tsx', '// t("orphan-key")\nconst t = useTranslations();\nt("hello");\n'),
  ]);
  const unused = report.issues.filter((issue) => issue.kind === 'unused').map((issue) => issue.key);
  assert.ok(unused.includes('orphan-key'), `comment counted as usage: ${unused.join(', ')}`);
});

test('a call site inside a string literal is not usage', () => {
  const report = analyze([
    file('app/page.tsx', 'const t = useTranslations();\nconst doc = "t(\'orphan-key\')";\nt("hello");\n'),
  ]);
  const unused = report.issues.filter((issue) => issue.kind === 'unused').map((issue) => issue.key);
  assert.ok(unused.includes('orphan-key'), `string counted as usage: ${unused.join(', ')}`);
});

test('a call inside a template interpolation is still usage', () => {
  const report = analyze([
    file('app/page.tsx', 'const t = useTranslations();\nconst s = `${f(1)}${t("hello")}`;\n'),
  ]);
  assert.deepEqual(report.usedKeys, ['hello']);
});

test('a translator received via props never produces a missing-key failure', () => {
  // The namespace is unknowable here, so claiming the key is missing would be a
  // false positive that fails CI.
  const report = analyze([file('app/row.tsx', 'export function Row({ t }) {\n  return t("total");\n}\n')]);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
  // `checkout-total` is matched despite the unknown namespace.
  assert.deepEqual(report.usedKeys, ['checkout-total']);
});

test('an unrelated callable named t produces no report at all', () => {
  const report = analyze([file('app/x.tsx', 'const t = 5;\nconst y = t(3);\n')]);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'dynamic'), []);
});

test('scanning stays linear in the number of call sites', () => {
  const many = `const t = useTranslations();\n${'t("hello");\n'.repeat(20000)}`;
  const started = Date.now();
  const report = analyze([file('app/many.tsx', many)]);
  const ms = Date.now() - started;
  assert.deepEqual(report.usedKeys, ['hello']);
  assert.ok(ms < 3000, `analysis took ${ms}ms for 20000 call sites`);
});

test('two bindings of the same variable resolve against their own namespace', () => {
  // One file, two components, two namespaces. Resolving the name to whichever
  // binding came last made the first call a false `missing` key, failing CI
  // on code that is actually correct.
  const catalog = 'nav-home = Home\ncheckout-total = Total\n';
  const report = analyzeUsage(
    { en: catalog },
    [
      file(
        'app/x.tsx',
        [
          'function A() {',
          "  const t = useTranslations('checkout');",
          "  return t('total');",
          '}',
          'function B() {',
          "  const t = useTranslations('nav');",
          "  return t('home');",
          '}',
          '',
        ].join('\n')
      ),
    ],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.usedKeys, ['checkout-total', 'nav-home']);
  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
});

test('a call preceding every binding is never reported as missing', () => {
  // The namespace is genuinely unknown at that point, so the key must be
  // reported as `dynamic` (advisory) and never as `missing` (a CI failure).
  const catalog = 'nav-home = Home\n';
  const report = analyzeUsage(
    { en: catalog },
    [
      file(
        'app/y.tsx',
        [
          "function helper() { return t('home'); }",
          '',
          'function A() { const t = useTranslations("nav"); }',
          'function B() { const t = useTranslations("checkout"); }',
          '',
        ].join('\n')
      ),
    ],
    { referenceLocale: 'en' }
  );

  assert.deepEqual(report.issues.filter((issue) => issue.kind === 'missing'), []);
  assert.equal(report.issues.filter((issue) => issue.kind === 'dynamic').length, 1);
});


test('usage follows live message and term dependencies without retaining dead roots', () => {
  const catalogs = { en: [
    'app-title = { shared }\nshared = { target.label }\n-bridge = { target.title }\napp-brand = { -bridge }\ndead = { dead-dependency }\ndead-dependency = Dead\n',
    'target = Unused value\n    .label = { nested }\n    .title = Title\n    .unused = Unused\nnested = { shared }\n',
  ] };
  const report = analyzeUsage(catalogs, [file('page.tsx',
    "const t = useTranslations('app');\nt('title');\nt('brand');"
  )]);
  assert.deepEqual(report.usedKeys, ['app-brand', 'app-title', 'nested', 'shared', 'target.label', 'target.title']);
  assert.deepEqual(report.issues.filter(issue => issue.kind === 'unused').map(issue => issue.key),
    ['dead', 'dead-dependency', 'target', 'target.unused']);
});

test('usage follows only effective definitions and exact term attribute references', () => {
  const report = analyzeUsage({ en: [
    'entry = { old }\nold = Old\n-term = Term\n    .label = { old }\n',
    'entry = { -term.label ->\n    [x] X\n   *[other] Other\n}\n-term = Term\n    .label = { current }\ncurrent = Current\n',
  ] }, [file('page.tsx', "const t = useTranslations();\nt('entry');")]);
  assert.deepEqual(report.usedKeys, ['current', 'entry']);
  assert.deepEqual(report.issues.filter(issue => issue.kind === 'unused').map(issue => issue.key), ['old']);
});

test('usage resolves nested owner aliases and aggregate attribute fallback candidates', () => {
  const report = analyzeUsage({ en:
    'app-menu-item = Item\n    .label = Label\napp-field = Value\nfield =\n    .title = Title\n'
  }, [file('page.tsx', "const t = useTranslations('app');\nt('menu.item.label');\nt.attrs('field');")]);
  assert.ok(report.usedKeys.includes('app-menu-item.label'));
  assert.ok(report.usedKeys.includes('field.title'));
  assert.equal(report.issues.some(issue => issue.kind === 'missing' || issue.kind === 'missing-attributes'), false);
  assert.ok(report.usedKeys.every(key => report.catalogKeys.includes(key)));
});

test('unknown translator namespace keeps all matching keys and exact attribute targets live', () => {
  const catalog = [
    'checkout-total = { checkout-summary }',
    'cart-total = { cart-summary }',
    'checkout-summary = Checkout',
    'cart-summary = Cart',
    'checkout-menu-item = Menu\n    .label = Checkout label',
    'cart-menu-item = Menu\n    .label = Cart label',
    'checkout-field =\n    .hint = Checkout hint',
    'cart-field =\n    .hint = Cart hint',
    'dead = Unused',
  ].join('\n');
  const report = analyzeUsage({ en: catalog }, [file('page.tsx',
    "function Page({ t }) { t('total'); t('menu.item.label'); t.raw('field'); }"
  )]);
  assert.deepEqual(report.usedKeys, [
    'cart-field.hint', 'cart-menu-item.label', 'cart-summary', 'cart-total',
    'checkout-field.hint', 'checkout-menu-item.label', 'checkout-summary', 'checkout-total',
  ]);
  assert.deepEqual(report.issues.filter(issue => issue.kind === 'unused').map(issue => issue.key),
    ['cart-menu-item', 'checkout-menu-item', 'dead']);
});

test('unknown aggregate attribute calls retain every compatible owner', () => {
  const report = analyzeUsage({ en:
    'a-field = A\n    .label = { a-label }\na-label = A\n'
    + 'b-field =\n    .label = { b-label }\nb-label = B\n'
    + 'c-field = C\n'
  }, [file('page.tsx', "function Page({ t }) { t.attrs('field'); }")]);
  assert.deepEqual(report.usedKeys, ['a-field', 'a-field.label', 'a-label', 'b-field.label', 'b-label']);
  assert.deepEqual(report.issues.filter(issue => issue.kind === 'unused').map(issue => issue.key), ['c-field']);
  assert.equal(report.issues.some(issue => issue.kind === 'missing-attributes'), false);
});

test('unknown namespace may be the owner of a bare attribute key', () => {
  const report = analyzeUsage({ en: 'field = Field\n    .label = Label\nother = Other\n    .label = Other label\n' },
    [file('page.tsx', "function Page({ t }) { t('label'); }")]);
  assert.deepEqual(report.usedKeys, ['field.label', 'other.label']);
});

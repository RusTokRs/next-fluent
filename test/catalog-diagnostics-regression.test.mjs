import assert from 'node:assert/strict';
import { test } from 'node:test';
import { warnAboutDroppedEntries } from '../dist/catalog-integrity.js';

test('different broken entries with the same catalog prefix and length are reported', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const prefix = '# ' + 'x'.repeat(80) + '\n';
  const first = prefix + 'broken-a = {\n';
  const second = prefix + 'broken-b = {\n';
  assert.equal(first.length, second.length);
  warnAboutDroppedEntries('en-diagnostics', first);
  warnAboutDroppedEntries('en-diagnostics', second);
  warnAboutDroppedEntries('en-diagnostics', first);
  assert.equal(warn.mock.callCount(), 2);
  assert.match(warn.mock.calls[0].arguments[0], /broken-a/);
  assert.match(warn.mock.calls[1].arguments[0], /broken-b/);
});

test('a BOM does not hide a broken first entry', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  warnAboutDroppedEntries('en-bom-diagnostics', '\uFEFFbroken-first = {\n');
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /broken-first/);
});

test('catalog checks reject lossy numeric source literals and colliding variants', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  const source = `
unsafe = { 9007199254740993 }
rounded = { NUMBER(1.0000000000000001) }
field = Valid
    .label = { DATETIME(1.0000000000000001) }
-term = { 0.00000000000000000001 }
duplicate = { $n ->
    [1] first
    [1.00] second
   *[other] other
}
zero = { $n ->
    [-0] first
   *[0.0] second
}
literal = The number 9007199254740993
string = { "1.0000000000000001" }
valid = { NUMBER(1.00) }
`;
  const issues = checkCatalogs({ en: source }).issues;
  assert.deepEqual(issues.filter(i => i.kind === 'invalid-number').map(i => i.key).sort(),
    ['-term', 'field.label', 'rounded', 'unsafe']);
  assert.deepEqual(issues.filter(i => i.kind === 'duplicate-variant').map(i => i.key).sort(),
    ['duplicate', 'zero']);
});

test('runtime checks numeric variants on cached and uncached resource paths', async () => {
  const { createFluentBundle } = await import('../dist/bundle.js');
  for (const disableCache of [true, false]) {
    assert.throws(() => createFluentBundle('en', 'value = { 9007199254740993 }', { disableCache }), /Unsafe numeric/);
    assert.throws(() => createFluentBundle('en', 'value = { $n ->\n    [1] first\n   *[1.00] second\n}', { disableCache }), /Duplicate FTL/);
    assert.throws(() => createFluentBundle('en', 'value = { NUMBER(0.00000000000000000001) }', { disableCache }), /Unsafe numeric/);
  }
});

test('numeric select arguments reject unsafe values without losing exact bigint display', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
value = { $n ->
    [one] one
    [1] exact
   *[other] other
}
exact = { $n ->
    [1] exact
   *[other] other
}
display = { $n }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en', source), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const huge = 10n ** 400n;
  for (const n of [9007199254740993n, 9007199254740992, NaN, Infinity, 1.234e-19, huge]) {
    assert.equal(t('value', { n }), 'fallback');
    assert.equal(t('exact', { n }), 'fallback');
  }
  assert.equal(t('display', { n: 9007199254740993n }), '9,007,199,254,740,993');
  assert.equal(t('exact', { n: 1n }), 'exact');
  assert.equal(t('value', { n: 1 }), 'one');
  assert.equal(t('display', { n: huge }), huge.toString());
  assert.equal(errors.length, 12);
});

test('BOM and CRLF preserve first entries, schemas and empty resource boundaries', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const { checkCatalogs } = await import('../dist/check.js');
  const { extractMessagesFromFtl } = await import('../dist/typegen.js');
  const lf = 'first = First\nvalue = First line\n    Second line\nfield = Field\n    .label = Hello { $name }\n';
  const crlf = '\uFEFF' + lf.replaceAll('\n', '\r\n');
  const sources = ['', crlf, '\uFEFF', '\uFEFF# Comment\r\n'];
  assert.deepEqual(checkCatalogs({ en: lf, fr: sources }).issues, []);
  // The value keys and field.label are counted separately.
  assert.equal(checkCatalogs({ en: lf, fr: sources }).keyCount, 4);
  assert.deepEqual(extractMessagesFromFtl(sources), extractMessagesFromFtl(lf));

  for (const disableCache of [true, false]) {
    const t = createTranslator(createFluentBundle('en', sources, { disableCache }));
    assert.equal(t('first'), 'First');
    assert.equal(t('value'), 'First line\nSecond line');
    assert.equal(t('field.label', { name: 'Ada' }).replace(/[\u2068\u2069]/g, ''), 'Hello Ada');
  }

  // Explicit resource overrides replace the whole previous message; the
  // checker diagnoses the duplicate while typegen mirrors runtime ownership.
  const duplicate = ['\uFEFFfield = Old\r\n    .label = Old label\r\n', '\uFEFFfield = New\r\n'];
  const report = checkCatalogs({ en: duplicate });
  assert.deepEqual(report.issues.map(issue => [issue.kind, issue.key]), [['duplicate', 'field']]);
  assert.deepEqual(extractMessagesFromFtl(duplicate)[0].attributes, []);
  const t = createTranslator(createFluentBundle('en', duplicate), { onError: () => {} });
  assert.equal(t('field'), 'New');
  assert.equal(t.has('field.label'), false);
});

test('typegen rejects invalid authored numeric literals and select variants before emitting types', async () => {
  const { extractMessagesFromFtl, generateTypeDeclarations } = await import('../dist/typegen.js');
  const { checkCatalogs } = await import('../dist/check.js');
  for (const [source, kind, message] of [
    ['value = { 1.0000000000000001 }', 'invalid-number', /exact Fluent numeric domain/],
    ['value = { $n ->\n    [1] First\n   *[1.00] Second\n}', 'duplicate-variant', /duplicate select variant/],
    ['value = { CUSTOM(' + Array(65).fill('1').join(', ') + ') }', 'invalid-call', /64-argument/],
  ]) {
    assert.ok(checkCatalogs({ en: source }).issues.some(issue => issue.kind === kind));
    assert.throws(() => extractMessagesFromFtl(source), message);
    assert.throws(() => generateTypeDeclarations(source), message);
  }
  assert.equal(extractMessagesFromFtl('value = { 1.00 }').length, 1);
});

test('checker diagnoses invalid default NUMBER and DATETIME calls without executing application callbacks', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  const source = [
    'arity = { NUMBER() }',
    'precision = { NUMBER($n, minimumFractionDigits: 20) }',
    'contradiction = { NUMBER($n, minimumFractionDigits: 3, maximumFractionDigits: 2) }',
    'style = { NUMBER($n, style: "currency") }',
    'literal = { NUMBER("1") }',
    'date = { DATETIME("2026-02-30", dateStyle: "long") }',
    'zone = { DATETIME($date, timeZone: "Bad/Zone") }',
    'hour = { DATETIME($date, hour12: "no") }',
    'valid-number = { NUMBER($n, minimumFractionDigits: 2) }',
    'valid-date = { DATETIME($date, timeZone: "UTC", dateStyle: "long") }',
    'custom = { CUSTOM($n, any: "value") }',
  ].join('\n');
  const issues = checkCatalogs({ en: source }).issues;
  assert.deepEqual(issues.filter(issue => issue.kind === 'invalid-function').map(issue => issue.key),
    ['arity', 'precision', 'contradiction', 'style', 'literal', 'date', 'zone', 'hour']);
  assert.deepEqual(checkCatalogs({ en: source }, { customFunctions: ['NUMBER', 'DATETIME'] }).issues, []);
});

test('catalog tools distinguish unreadable selected dependencies from unrelated junk', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  const { generateTypeDeclarations } = await import('../dist/typegen.js');
  const { pickMessages } = await import('../dist/pick-messages.js');
  for (const [sources, namespace, diagnostic] of [
    [['app-label = {\n', 'safe-label = Safe\n'], 'app', /app-label/],
    [['app-label = { shared }\n', 'shared = {\n'], 'app', /shared/],
    [['app-label = { -brand }\n', '-brand = {\n'], 'app', /-brand/],
  ]) {
    assert.ok(checkCatalogs({ en: sources }).issues.some(issue => issue.kind === 'parse-error'));
    assert.throws(() => generateTypeDeclarations(sources), /Fluent parser cannot read/);
    assert.throws(() => pickMessages(sources, namespace), diagnostic);
  }
  const unrelated = ['app-label = Safe\n', 'other-label = {\n'];
  assert.ok(checkCatalogs({ en: unrelated }).issues.some(issue => issue.kind === 'parse-error'));
  assert.throws(() => generateTypeDeclarations(unrelated), /Fluent parser cannot read/);
  const pruned = pickMessages(unrelated, 'app');
  assert.deepEqual(checkCatalogs({ en: pruned }).issues, []);
  assert.match(pruned, /app-label = Safe/);
  assert.doesNotMatch(pruned, /other-label/);
});

test('selected parse junk with a valid definition keeps the complete resource when pruning', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  const { generateTypeDeclarations } = await import('../dist/typegen.js');
  const { pickMessages } = await import('../dist/pick-messages.js');
  for (const resources of [
    ['app-label = {\n', 'app-label = Safe\n'],
    ['app-label = Safe\n', 'app-label = {\n'],
  ]) {
    assert.ok(checkCatalogs({ en: resources }).issues.some(issue => issue.kind === 'parse-error'));
    assert.throws(() => generateTypeDeclarations(resources), /Fluent parser cannot read/);
    const pruned = pickMessages(resources, 'app');
    assert.match(pruned, /app-label = Safe/);
    assert.deepEqual(checkCatalogs({ en: pruned }).issues, []);
  }
});

test('shared FTL envelope counts UTF-8 bytes and all declared resources', async () => {
  const { resourceBytes, checkSourceEnvelope } = await import('../dist/catalog-limits.js');
  const limit = 4 * 1024 * 1024;
  const ascii = 'a'.repeat(limit);
  const unicode = '😀'.repeat(limit / 4);
  assert.equal(resourceBytes(ascii), limit);
  assert.equal(resourceBytes(unicode), limit);
  assert.throws(() => resourceBytes(unicode + 'a'), /4194304-byte limit/);
  assert.throws(() => resourceBytes(ascii + 'a'), /4194304-byte limit/);
  assert.equal(checkSourceEnvelope(Array(512).fill('')), 0);
  assert.throws(() => checkSourceEnvelope(Array(513).fill('')), /512-resource limit/);
  assert.equal(checkSourceEnvelope(Array(8).fill(ascii)), 32 * 1024 * 1024);
  assert.throws(() => checkSourceEnvelope([...Array(8).fill(ascii), 'a']), /33554432-byte limit/);
});

test('active expression depth across calls and references fails without poisoning the next lookup', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = Array.from({ length: 70 }, (_, index) =>
    'depth-' + index + ' = { IDENTITY(depth-' + (index + 1) + ') }'
  ).concat('depth-70 = End', 'safe = { IDENTITY("Safe") }').join('\n');
  for (const disableCache of [true, false]) {
    const bundle = createFluentBundle('en', source, {
      disableCache, useIsolating: false,
      functions: { IDENTITY: args => args[0] },
    });
    const errors = [];
    const pattern = bundle.getMessage('depth-0').value;
    assert.equal(bundle.formatPattern(pattern, undefined, errors), '');
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /expression depth exceeds 100/);
    assert.throws(() => bundle.formatPattern(pattern), /expression depth exceeds 100/);
    const t = createTranslator(bundle, { onError: () => {}, getMessageFallback: () => 'fallback' });
    assert.equal(t('depth-0'), 'fallback');
    assert.equal(t('depth-50'), 'End');
    assert.equal(t('safe'), 'Safe');
  }
});

test('active expression frames are bounded across references and reset after exhaustion', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const nested = (count, leaf) => 'PASS('.repeat(count) + leaf + ')'.repeat(count);
  const source = [
    'safe = Safe',
    'inner = { ' + nested(49, '"x"') + ' }',
    'at-limit = { ' + nested(49, 'inner') + ' }',
    'over-limit = { ' + nested(50, 'inner') + ' }',
  ].join('\n');
  for (const disableCache of [true, false]) {
    const bundle = createFluentBundle('en', source, {
      disableCache,
      useIsolating: false,
      functions: { PASS: positional => positional[0] },
    });
    const errors = [];
    assert.equal(bundle.formatPattern(bundle.getMessage('at-limit').value, undefined, errors), 'x');
    assert.deepEqual(errors, []);
    assert.equal(bundle.formatPattern(bundle.getMessage('over-limit').value, undefined, errors), '');
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /expression depth exceeds 100/);
    const reports = [];
    const t = createTranslator(bundle, {
      onError: error => reports.push(error),
      getMessageFallback: () => 'fallback',
    });
    assert.equal(t('over-limit'), 'fallback');
    assert.equal(reports.length, 1);
    assert.equal(t('safe'), 'Safe');
    assert.equal(t('at-limit'), 'x');
  }
});

test('checker diagnoses invalid default CURRENCY and PERCENT calls', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  const source = [
    'missing-code = { CURRENCY($n) }',
    'bad-code = { CURRENCY($n, currency: "usd") }',
    'bad-input = { PERCENT("1e2") }',
    'bad-option = { PERCENT($n, unknownOption: "x") }',
    'bad-precision = { PERCENT($n, maximumFractionDigits: "2") }',
    'bad-arity = { CURRENCY($n, $n, currency: "USD") }',
    'good-money = { CURRENCY($n, currency: "USD") }',
    'good-percent = { PERCENT($n, maximumFractionDigits: 2) }',
  ].join('\n');
  assert.deepEqual(checkCatalogs({ en: source }).issues
    .filter(issue => issue.kind === 'invalid-function').map(issue => issue.key).sort(),
    ['bad-arity', 'bad-code', 'bad-input', 'bad-option', 'bad-precision', 'missing-code']);
  assert.deepEqual(checkCatalogs({ en: source }, { customFunctions: ['CURRENCY', 'PERCENT'] }).issues, []);
});

test('checker rejects incompatible built-in composition and display selectors', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  const source = [
    'bad-number = { NUMBER(DATETIME($n)) }',
    'bad-percent = { PERCENT(CURRENCY($n, currency: "USD")) }',
    'bad-date = { DATETIME(PERCENT($n)) }',
    'bad-option = { NUMBER($n, currencyDisplay: "symbol") }',
    'bad-selector = { PERCENT($n) ->',
    '    [one] one',
    '   *[other] other',
    '}',
    'good-number = { NUMBER(NUMBER($n)) }',
    'good-percent = { PERCENT(NUMBER($n)) }',
    'good-date = { DATETIME(NUMBER($n)) }',
    'good-nested-date = { DATETIME(DATETIME($n)) }',
  ].join('\n');
  assert.deepEqual(checkCatalogs({ en: source }).issues
    .filter(issue => issue.kind === 'invalid-function').map(issue => issue.key).sort(),
    ['bad-date', 'bad-number', 'bad-option', 'bad-percent', 'bad-selector']);
  assert.deepEqual(checkCatalogs({ en: source }, { customFunctions: ['NUMBER', 'DATETIME', 'CURRENCY', 'PERCENT'] }).issues, []);
});

test('checker validates explicit options on nested and referenced operands without evaluating them', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  const source = [
    'base = 1',
    '-base = 1',
    'bad-number = { NUMBER(NUMBER($n), maximumFractionDigits: "2") }',
    'bad-date = { DATETIME(DATETIME($n), timeZone: "Invalid/Zone") }',
    'bad-percent = { PERCENT(base, unknownOption: "x") }',
    'bad-money = { CURRENCY(-base) }',
    'good-number = { NUMBER(NUMBER($n), minimumFractionDigits: 2) }',
    'good-date = { DATETIME(DATETIME($n), timeStyle: "short") }',
    'good-money = { CURRENCY(base, currency: "USD") }',
  ].join('\n');
  const report = checkCatalogs({ en: source });
  assert.deepEqual(report.issues.filter(issue => issue.kind === 'invalid-function')
    .map(issue => issue.key).sort(),
    ['bad-date', 'bad-money', 'bad-number', 'bad-percent']);
  assert.deepEqual(checkCatalogs({ en: source }, {
    customFunctions: ['NUMBER', 'DATETIME', 'CURRENCY', 'PERCENT'],
  }).issues.filter(issue => issue.kind === 'invalid-function'), []);
});

test('checker understands NUMBER display styles and their composition boundaries', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  const source = [
    'money = { NUMBER($n, style: "currency", currency: "USD") }',
    'percent = { NUMBER($n, style: "percent", maximumFractionDigits: 2) }',
    'nested = { NUMBER(NUMBER($n), style: "percent") }',
    'missing = { NUMBER($n, style: "currency") }',
    'bad-option = { NUMBER($n, style: "percent", currency: "USD") }',
    'bad-nested = { NUMBER(NUMBER($n, style: "percent")) }',
    'bad-selector = { NUMBER($n, style: "percent") ->',
    '   *[other] other',
    '}',
  ].join('\n');
  assert.deepEqual(checkCatalogs({ en: source }).issues
    .filter(issue => issue.kind === 'invalid-function').map(issue => issue.key).sort(),
    ['bad-nested', 'bad-option', 'bad-selector', 'missing']);
  assert.deepEqual(checkCatalogs({ en: source }, { customFunctions: ['NUMBER'] }).issues, []);
});


test('LIST catalog admission covers variadic text boundaries and display-only results', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  const valid = [
    'empty = { LIST() }',
    'single = { LIST("a") }',
    'mixed = { LIST("a", $b, type: "disjunction", style: "short") }',
    'maximum = { LIST(' + Array(32).fill('"a"').join(', ') + ') }',
    'bytes = { LIST("' + 'é'.repeat(8192) + '") }',
  ].join('\n');
  assert.deepEqual(checkCatalogs({ en: valid }).issues, []);
  const invalid = [
    ['number', 'LIST(1)'],
    ['nested', 'LIST(NUMBER($n))'],
    ['count', 'LIST(' + Array(33).fill('"a"').join(', ') + ')'],
    ['numeric-option', 'LIST("a", type: 1)'],
    ['bad-type', 'LIST("a", type: "invalid")'],
    ['bad-style', 'LIST("a", style: "invalid")'],
    ['extra-option', 'LIST("a", unknown: "x")'],
    ['bytes', 'LIST("' + 'é'.repeat(8193) + '")'],
    ['composition', 'NUMBER(LIST("1"))'],
  ];
  for (const [key, call] of invalid) {
    const issues = checkCatalogs({ en: key + ' = { ' + call + ' }' }).issues;
    assert.ok(issues.some(issue => issue.kind === 'invalid-function' && issue.key === key), key);
  }
  const selector = 'value = { LIST("a") ->\n   *[other] other\n}';
  assert.ok(checkCatalogs({ en: selector }).issues.some(issue => issue.kind === 'invalid-function'));
});

test('relative-time and unit aliases are checked consistently at catalog admission', async () => {
  const { checkCatalogs } = await import('../dist/check.js');
  assert.deepEqual(checkCatalogs({ en: [
    'time = { RELATIVETIME($n, unit: "day", numeric: "auto") }',
    'unit = { UNIT($n, unit: "meter") }',
    'alias = { NUMBER($n, style: "unit", unit: "meter") }',
  ].join('\n') }).issues, []);
  for (const call of [
    'RELATIVETIME()',
    'RELATIVETIME($n)',
    'RELATIVETIME("1", unit: "day")',
    'RELATIVETIME(1, unit: "day", extra: "invalid")',
    'RELATIVETIME(1, unit: "day", numeric: "invalid")',
    'UNIT($n)',
    'NUMBER($n, style: "unit")',
    'UNIT($n, unit: "meter", maximumFractionDigits: 2)',
  ]) {
    assert.ok(checkCatalogs({ en: 'value = { ' + call + ' }' }).issues.some(issue => issue.kind === 'invalid-function'), call);
  }
});

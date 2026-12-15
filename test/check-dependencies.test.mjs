import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCatalogs, formatCheckReport } from '../dist/check.js';

test('check detects exact missing values, attributes and terms in every locale', () => {
  const report = checkCatalogs({ en: [
    'owner =\n    .label = Label\nbad-value = { owner }\nbad-attribute = { owner.title }\nbad-term = { -absent }\n',
    '-brand = Brand\nok = { owner.label } { -brand }\n',
  ] });
  assert.equal(report.keyCount, 5);
  assert.deepEqual(report.issues.map(i => [i.kind, i.key]), [
    ['missing-reference', 'bad-value'],
    ['missing-reference', 'bad-attribute'],
    ['missing-reference', 'bad-term'],
  ]);
  assert.match(formatCheckReport(report), /-absent/);
});

test('check reports potential cycles through values, attributes and terms without recursion', () => {
  const report = checkCatalogs({ en: [
    'first = { second.label }\nsecond = Value\n    .label = { -bridge }\n',
    '-bridge = { first }\nself = { self }\n',
  ] });
  assert.deepEqual(report.issues.filter(i => i.kind === 'cyclic-reference').map(i => i.key), ['-bridge', 'self']);
  const long = Array.from({ length: 300 }, (_, i) =>
    'msg-' + i + ' = ' + (i === 299 ? 'Last' : '{ msg-' + (i + 1) + ' }')).join('\n');
  assert.deepEqual(checkCatalogs({ en: long }).issues, []);
});

test('check compares transitive argument requirements, not identical select structures', () => {
  const en = 'base = { $name }\napp = { base }\nfield = Text\n    .label = { $label }\ncount = { $n ->\n    [one] One\n   *[other] Many\n}\n-term = { $case ->\n    [short] Short\n   *[other] Long\n}\nbrand = { -term(case: "short") }\n';
  const ru = 'base = { $name } { $extra }\napp = { base }\nfield = Text\n    .label = { $caption }\ncount = { $n ->\n    [one] One\n    [few] Few\n   *[other] Many\n}\n-term = { $case ->\n    [short] Short\n   *[other] Long\n}\nbrand = { -term(case: "short") }\n';
  const report = checkCatalogs({ en, ru });
  assert.deepEqual(report.issues.map(i => [i.kind, i.key]), [
    ['argument-mismatch', 'app'], ['argument-mismatch', 'base'], ['argument-mismatch', 'field.label'],
  ]);
  assert.deepEqual(checkCatalogs({ en: 'text = { $name }', ru: 'text = Text' }).issues, []);
});

test('check evaluates only effective reference definitions and detects duplicate terms', () => {
  const report = checkCatalogs({ en: [
    'app = { missing }\n-brand = { -absent }\n',
    'app = { -brand }\n-brand = Brand\n',
  ] });
  assert.deepEqual(report.issues.map(i => [i.kind, i.key]), [
    ['duplicate', 'app'], ['duplicate', '-brand'],
  ]);
  assert.equal(report.keyCount, 1);
});

test('private term graph validation does not export caller variables', async () => {
  const { extractMessagesFromFtl } = await import('../dist/typegen.js');
  // Mirrors the Rust regression for large private graphs. Terms must not
  // inherit or export the public base schema as external caller requirements.
  const names = Array.from({ length: 64 }, (_, i) => '{ $var-' + i + ' }').join(' ');
  const terms = Array.from({ length: 4000 }, (_, i) => '-term-' + i + ' = { base }');
  const source = ['base = ' + names, ...terms, 'public = { -term-0 }'].join('\n') + '\n';
  const report = checkCatalogs({ en: source, fr: source });
  assert.equal(report.keyCount, 2);
  assert.deepEqual(report.issues, []);
  const messages = new Map(extractMessagesFromFtl(source).map(message => [message.id, message]));
  assert.equal(messages.size, 2);
  assert.equal(messages.get('base').valueVariables.length, 64);
  assert.deepEqual(messages.get('public').valueVariables, []);

  const missing = checkCatalogs({ en: source + '-unused = { absent }\n' });
  assert.deepEqual(missing.issues.map(issue => [issue.kind, issue.key]), [
    ['missing-reference', '-unused'],
  ]);
  const cycle = checkCatalogs({ en: source + '-unused = { -unused }\n' });
  assert.deepEqual(cycle.issues.map(issue => [issue.kind, issue.key]), [
    ['cyclic-reference', '-unused'],
  ]);
});

test('select default markers require a complete variant in catalog tooling', async () => {
  const { extractMessagesFromFtl } = await import('../dist/typegen.js');
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  for (const source of [
    'value = { $n ->\n   *}\nsafe = Safe\n',
    'value = { $n ->\n    [one] One\n   *}\nsafe = Safe\n',
    'value = { $n ->\n    [one] One\n   *\n}\nsafe = Safe\n',
    'field = Field\n    .label = { $n ->\n        [one] One\n       *}\nsafe = Safe\n',
    '-term = { $n ->\n    [one] One\n   *}\nsafe = Safe\n',
  ]) {
    const report = checkCatalogs({ en: source });
    assert.ok(report.issues.some(issue => issue.kind === 'parse-error'), source);
    assert.equal(report.keyCount, 1, source);
    assert.throws(() => extractMessagesFromFtl(source), /Fluent parser cannot read/);
  }

  const source = 'value = { $n ->\n   *[other] Other\n    [one] One\n}\n'
    + 'default-only = { $n ->\n   *[other] Default\n}\n';
  assert.deepEqual(checkCatalogs({ en: source }).issues, []);
  const t = createTranslator(createFluentBundle('en', source));
  assert.equal(t('value', { n: 1 }), 'One');
  assert.equal(t('value', { n: 2 }), 'Other');
  assert.equal(t('default-only', { n: 1 }), 'Default');
});

test('checker reuses schemas along long chains and rejects excessive expanded variable sets', () => {
  const length = 12000;
  const chain = Array.from({ length }, (_, i) =>
    'node-' + i + ' = ' + (i + 1 === length ? '{ $name }' : '{ node-' + (i + 1) + ' }')
  ).join('\n');
  assert.deepEqual(checkCatalogs({ en: chain, fr: chain }).issues, []);
  const wide = Array.from({ length: 1000 }, (_, i) =>
    'node-' + i + ' = { $v-' + i + ' }' + (i === 0 ? '' : ' { node-' + (i - 1) + ' }')
  ).join('\n');
  assert.throws(() => checkCatalogs({ en: wide }), /schema expansion exceeds the 16777216-unit budget/);
});

test('checker and typegen share the Rust acyclic schema expansion boundary', async () => {
  const { extractMessagesFromFtl } = await import('../dist/typegen.js');
  const chain = (count) => Array.from({ length: count }, (_, i) => {
    const id = String(i).padStart(4, '0');
    const previous = String(i - 1).padStart(4, '0');
    return 'node-' + id + ' = { $var-' + id + ' }'
      + (i === 0 ? '' : ' { node-' + previous + ' }');
  }).join('\n') + '\n';

  // Each var-NNNN costs 72 units; n patterns charge 72 * n * (n + 1).
  const accepted = chain(482);
  assert.deepEqual(checkCatalogs({ en: accepted }).issues, []);
  assert.equal(extractMessagesFromFtl(accepted).at(-1).valueVariables.length, 482);

  const rejected = chain(483);
  assert.throws(() => checkCatalogs({ en: rejected }), /schema expansion exceeds the 16777216-unit budget/);
  assert.throws(() => extractMessagesFromFtl(rejected), /schema expansion exceeds the 16777216-unit budget/);
});

test('pruning preserves the reference graph across exact attribute and term dependencies', async () => {
  const { pickMessages } = await import('../dist/pick-messages.js');
  const { extractMessagesFromFtl } = await import('../dist/typegen.js');
  const source = [
    'app-title = { shared.label } { -brand }\nshared = { $unrelated }\n    .label = { $caption }\n',
    '-brand = { common }\ncommon = Brand\nother = Unrelated\n',
  ];
  const pruned = pickMessages(source, 'app');
  assert.deepEqual(checkCatalogs({ en: pruned }).issues, []);
  const before = extractMessagesFromFtl(source).find(message => message.id === 'app-title');
  const after = extractMessagesFromFtl(pruned).find(message => message.id === 'app-title');
  assert.deepEqual(after, before);
  assert.deepEqual(after.valueVariables, ['caption']);
  assert.doesNotMatch(pruned, /^other =/m);
});

test('checker and pruning retain exact missing targets and nested reference cycles', async () => {
  const { pickMessages } = await import('../dist/pick-messages.js');
  const cases = [
    ['owner =\n    .label = Label\napp = { owner }\n', 'missing-reference'],
    ['owner = Value\napp = { owner.label }\n', 'missing-reference'],
    ['-brand = Brand\napp = { -brand.gender ->\n    [short] Short\n   *[other] Other\n}\n', 'missing-reference'],
    ['app = { NUMBER(shared.label) }\nshared = Value\n    .label = { app }\n', 'cyclic-reference'],
    ['-brand = Brand\n    .gender = { app }\napp = { -brand.gender ->\n    [short] Short\n   *[other] Other\n}\n', 'cyclic-reference'],
    ['app = { $choice ->\n    [safe] Safe\n   *[other] { app }\n}\n', 'cyclic-reference'],
  ];
  for (const [source, kind] of cases) {
    const pruned = pickMessages(source + 'unrelated = Unrelated\n', 'app');
    assert.doesNotMatch(pruned, /^unrelated =/m);
    for (const catalog of [source, pruned]) {
      assert.deepEqual(checkCatalogs({ en: catalog }).issues.map(issue => issue.kind), [kind], catalog);
    }
  }
});

test('checker resolves references against the final complete definition, not removed attributes', () => {
  const source = [
    'owner = Old\n    .label = { $old }\napp = { owner.label }\n',
    'owner = Current\n',
  ];
  const issues = checkCatalogs({ en: source }).issues;
  assert.deepEqual(issues.map(issue => [issue.kind, issue.key]), [
    ['duplicate', 'owner'],
    ['missing-reference', 'app'],
  ]);
  assert.match(issues[1].message, /owner\.label/);
});

test('dense converging graph keeps checker, typegen and pruning in agreement', async () => {
  const { extractMessagesFromFtl } = await import('../dist/typegen.js');
  const { pickMessages } = await import('../dist/pick-messages.js');
  const count = 180;
  const id = index => 'node-' + String(index).padStart(3, '0');
  const source = Array.from({ length: count }, (_, index) =>
    id(index) + ' = ' + Array.from({ length: count - index - 1 },
      (_, offset) => '{ ' + id(index + offset + 1) + ' }').concat('{ leaf }').join(' ')
  ).concat('leaf = { $name }').join('\n') + '\n';

  const pruned = pickMessages(source + 'unrelated = Unrelated\n', 'node-000');
  assert.doesNotMatch(pruned, /^unrelated =/m);
  for (const catalog of [source, pruned]) {
    assert.deepEqual(checkCatalogs({ en: catalog }).issues, []);
    const messages = extractMessagesFromFtl(catalog);
    assert.equal(messages.length, count + 1);
    for (const message of messages) {
      assert.deepEqual(message.valueVariables, ['name'], message.id);
    }
  }

  const cycle = source.replace('leaf = { $name }', 'leaf = { node-000 }');
  assert.ok(checkCatalogs({ en: cycle }).issues.some(issue => issue.kind === 'cyclic-reference'));
});

test('public selector schemas retain all branch variables but exclude private term selectors', async () => {
  const { extractMessagesFromFtl, generateTypeDeclarations } = await import('../dist/typegen.js');
  const source = 'branch-label = { $choice ->\n    [named] { $name }\n   *[other] Default\n}\n'
    + 'app-label = { branch-label }\n-brand = { $kind ->\n    [short] Short\n   *[other] Brand\n}\n'
    + 'brand-label = { -brand }\n';
  assert.deepEqual(checkCatalogs({ en: source }).issues, []);
  const messages = new Map(extractMessagesFromFtl(source).map(message => [message.id, message]));
  assert.deepEqual(messages.get('app-label').valueVariables, ['choice', 'name']);
  assert.deepEqual(messages.get('brand-label').valueVariables, []);
  const declarations = generateTypeDeclarations(source);
  assert.match(declarations, /'app-label': \{ 'choice': string \| number \| Date; 'name': string \| number \| Date \};/);
  assert.match(declarations, /'brand-label'\?: Record<string, never>;/);
});

test('locale caller compatibility permits subsets but diagnoses new requirements and missing patterns separately', () => {
  const en = 'base = { $name } { $group }\napp = { base }\nfield = Field\n    .label = { $caption } { $detail }\n    .hint = Hint\n';
  const ru = 'base = { $name }\napp = { base }\nfield = Поле\n    .label = { $caption }\n';
  assert.deepEqual(checkCatalogs({ en, ru }).issues.map(({ kind, key }) => [kind, key]), [
    ['missing', 'field.hint'],
  ]);
  const invalid = ru.replace('{ $name }', '{ $name } { $new }').replace('{ $caption }', '{ $caption } { $unknown }');
  assert.deepEqual(checkCatalogs({ en, ru: invalid }).issues.map(({ kind, key }) => [kind, key]), [
    ['argument-mismatch', 'app'],
    ['argument-mismatch', 'base'],
    ['missing', 'field.hint'],
    ['argument-mismatch', 'field.label'],
  ]);
});

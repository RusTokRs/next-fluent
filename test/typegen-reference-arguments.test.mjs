import test from 'node:test';
import assert from 'node:assert/strict';
import { extractMessagesFromFtl, generateTypeDeclarations } from '../dist/typegen.js';
import { createFluentBundle, createTranslator } from '../dist/bundle.js';

const source = [
  'base = Hello { $name }\n    .label = Label { $label }\n',
  'middle = { base }\napp-title = { middle }!\napp-label = { base.label }\n',
  '-brand = { $case ->\n    [short] Brand\n   *[other] Brand Name\n}\napp-brand = { -brand(case: "short") }\n',
];

test('typegen follows transitive message references and exact attribute targets across sources', () => {
  const messages = new Map(extractMessagesFromFtl(source).map((message) => [message.id, message]));
  assert.deepEqual(messages.get('app-title').valueVariables, ['name']);
  assert.deepEqual(messages.get('app-label').valueVariables, ['label']);
  assert.deepEqual(messages.get('base').variables, ['label', 'name']);
  assert.deepEqual(messages.get('app-brand').valueVariables, []);
  const declarations = generateTypeDeclarations(source);
  assert.match(declarations, /'app-title': \{ 'name': string \| number \| Date \};/);
  assert.match(declarations, /'app\.label': \{ 'label': string \| number \| Date \};/);
  assert.match(declarations, /'app-brand': Record<string, never>;/);
  const t = createTranslator(createFluentBundle('en', source, { useIsolating: false }));
  assert.equal(t('app-title', { name: 'Ada' }), 'Hello Ada!');
  assert.equal(t('app-label', { label: 'Save' }), 'Label Save');
  assert.equal(t('app-brand'), 'Brand');
});

test('references use last definition across catalog inputs and distinguish value from attribute', () => {
  const declarations = generateTypeDeclarations([
    'base = { $old }\napp-alias = { base }\napp-attr = { base.label }\n',
    ['base = { $current }\n    .label = { $caption }\n'],
  ]);
  assert.match(declarations, /'app-alias': \{ 'current': string \| number \| Date \};/);
  assert.match(declarations, /'app-attr': \{ 'caption': string \| number \| Date \};/);
  assert.doesNotMatch(declarations, /'old':/);
});

test('cyclic and unresolved message references do not hang or invent variables', () => {
  const messages = new Map(extractMessagesFromFtl(
    'first = { second } { $a }\nsecond = { first } { $b }\nmissing = { absent } { $known }\n'
  ).map((message) => [message.id, message]));
  assert.deepEqual(messages.get('first').valueVariables, ['a', 'b']);
  assert.deepEqual(messages.get('second').valueVariables, ['a', 'b']);
  assert.deepEqual(messages.get('missing').valueVariables, ['known']);
});

test('a long reference chain is followed without recursive graph traversal', () => {
  const lines = Array.from({ length: 300 }, (_, index) =>
    'msg-' + index + ' = ' + (index === 299 ? '{ $last }' : '{ msg-' + (index + 1) + ' }')
  );
  const messages = extractMessagesFromFtl(lines.join('\n'));
  assert.deepEqual(messages[0].valueVariables, ['last']);
});


test('typegen emits independent aggregate attribute arguments and attribute-only owners', () => {
  const declarations = generateTypeDeclarations(
    'app-field = { $text }\n    .label = { $label }\n    .title = { $title }\napp-only =\n    .label = Label\n'
  );
  assert.match(declarations, /export interface AppMessageAttributes \{[\s\S]*?'app-field': \{ 'label': string \| number \| Date; 'title': string \| number \| Date \};/);
  assert.match(declarations, /'app-only': Record<string, never>;/);
  assert.match(declarations, /interface FluentMessageAttributes extends AppMessageAttributes \{\}/);
  const keys = declarations.slice(declarations.indexOf('export type AppMessageKey'), declarations.indexOf('export interface AppMessageArgs'));
  assert.doesNotMatch(keys, /'app-only'/);
});

test('shared caller schemas handle cycles with outgoing edges and independent attributes', () => {
  const messages = new Map(extractMessagesFromFtl(
    'first = { second } { $a }\nsecond = { first } { tail.label } { $b }\n'
    + 'tail = { $unrelated }\n    .label = { $c }\n'
    + '-local = { $private }\npublic = { first } { -local }\n'
  ).map(message => [message.id, message]));
  for (const key of ['first', 'second', 'public']) {
    assert.deepEqual(messages.get(key).valueVariables, ['a', 'b', 'c']);
  }
  assert.deepEqual(messages.get('tail').valueVariables, ['unrelated']);
  assert.deepEqual(messages.get('tail').attributeVariables.label, ['c']);
});

test('typegen reuses long dependency chains and bounds expanded variable sets', () => {
  const length = 12000;
  const chain = Array.from({ length }, (_, i) =>
    'node-' + i + ' = ' + (i + 1 === length ? '{ $name }' : '{ node-' + (i + 1) + ' }')
  ).join('\n');
  const messages = extractMessagesFromFtl(chain);
  assert.equal(messages.length, length);
  assert.deepEqual(messages[0].valueVariables, ['name']);
  assert.deepEqual(messages.at(-1).valueVariables, ['name']);
  const wide = Array.from({ length: 1000 }, (_, i) =>
    'node-' + i + ' = { $v-' + i + ' }' + (i === 0 ? '' : ' { node-' + (i - 1) + ' }')
  ).join('\n');
  assert.throws(() => extractMessagesFromFtl(wide), /schema expansion exceeds the 16777216-unit budget/);
});

test('nested namespace spellings and raw attribute-only owners agree with generated metadata', () => {
  const source = 'app-settings-save-button = Hello { $name }\n'
    + 'app-settings-only-field =\n    .label = { $hint }\n';
  const declarations = generateTypeDeclarations(source);
  assert.match(declarations, /'app-settings-save-button': \{ 'name': string \| number \| Date \};/);
  assert.match(declarations, /'app\.settings\.save\.button': \{ 'name': string \| number \| Date \};/);
  assert.match(declarations, /'app\.settings\.only\.field': \{ 'hint': string \| number \| Date \};/);
  const bundle = createFluentBundle('en', source, { useIsolating: false });
  for (const namespace of ['app.settings', 'app-settings']) {
    const t = createTranslator(bundle, { namespace, strictNamespace: true });
    for (const key of ['save-button', 'save.button']) {
      assert.equal(t(key, { name: 'Ada' }), 'Hello Ada');
    }
    for (const key of ['only-field', 'only.field']) {
      assert.deepEqual(t.raw(key, { hint: 'Hint' }), ['Hint']);
      assert.deepEqual(t.attrs(key, { hint: 'Hint' }), { label: 'Hint' });
      assert.equal(t.has(key), false);
    }
  }
});

test('multi-resource overrides preserve exact dependencies and collision winners after pruning', async () => {
  const { pickMessages, listMessageKeys } = await import('../dist/pick-messages.js');
  const { checkCatalogs } = await import('../dist/check.js');
  const resources = [
    'app-card = Old\n    .title = { $oldAttribute }\n    .removed = Removed\n'
      + 'app-card-title = { $oldValue }\n-brand = Old brand\n'
      + 'app-brand = { -brand }\napp-caption = { app-card.title }\n',
    'app-card = Card\n    .title = { shared.label }\n'
      + 'app-card-title = { $current }\n-brand = New brand\n'
      + 'shared = { $unrelated }\n    .label = { $caption }\nunused = Unused\n',
  ];
  const pruned = pickMessages(resources, 'app');
  assert.deepEqual(checkCatalogs({ en: pruned }).issues, []);
  assert.ok(!listMessageKeys(pruned).includes('app-card.removed'));
  assert.ok(!listMessageKeys(pruned).includes('unused'));
  for (const source of [resources, pruned]) {
    const declarations = generateTypeDeclarations(source);
    assert.match(declarations, /'app\.card\.title': \{ 'current': string \| number \| Date \};/);
    assert.match(declarations, /'app-caption': \{ 'caption': string \| number \| Date \};/);
    assert.doesNotMatch(declarations, /'oldAttribute':|'oldValue':|'app-card\.removed'/);
    const t = createTranslator(createFluentBundle('en', source, { useIsolating: false }));
    assert.equal(t('app.card.title', { current: 'Value' }), 'Value');
    assert.equal(t.attrs('app-card', { caption: 'Attribute' }).title, 'Attribute');
    assert.equal(t('app-caption', { caption: 'Attribute' }), 'Attribute');
    assert.equal(t('app-brand'), 'New brand');
  }
});

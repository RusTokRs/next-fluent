import test from 'node:test';
import assert from 'node:assert/strict';

import { createFluentBundle, createTranslator } from '../dist/index.js';

const stripBidiIsolates = (value) => value.replace(/[\u2068\u2069]/g, '');

test('format errors never expose partial Fluent output or fall through locale fallback', () => {
  const primary = createFluentBundle('ru', 'welcome = Привет, { $name }!');
  const fallback = createFluentBundle('en', 'welcome = Fallback without arguments');
  const t = createTranslator(primary, { fallbackBundle: fallback });

  // The primary message exists, so a missing required variable is a formatting
  // failure, not a missing-message condition. Do not render Fluent's partial
  // result and do not hide the broken primary translation behind another locale.
  assert.equal(t('welcome'), 'welcome');

  assert.equal(
    stripBidiIsolates(t('welcome', { name: 'Иван' })),
    'Привет, Иван!'
  );
});

test('t.raw renders placeholders for unresolved references and accepts arguments', () => {
  const bundle = createFluentBundle(
    'en',
    `
raw-value = Value for { $name }
raw-list =
    .item0 = Static item
    .item1 = Item for { $name }
`
  );
  const t = createTranslator(bundle);

  assert.equal(t.raw('raw-value'), 'Value for {$name}');
  assert.deepEqual(t.raw('raw-list'), ['Static item', 'Item for {$name}']);
  assert.equal(t.raw('raw-value', { name: 'Ada' }), 'Value for Ada');
  assert.deepEqual(t.raw('raw-list', { name: 'Ada' }), ['Static item', 'Item for Ada']);
});

test('strict resolution stops before outer callbacks and default branches', () => {
  let calls = 0;
  const functions = {
    TOUCH: () => { calls++; return 'called'; },
    FAIL: () => { throw new Error('inner failed'); },
  };
  const source = `
nested = { TOUCH(FAIL()) }
reference = { TOUCH(missing) }
selector = { FAIL() ->
    [ok] ok
   *[other] { TOUCH() }
}
attribute = Label
    .title = { TOUCH(FAIL()) }
    .later = { TOUCH() }
missing-term = { -term }
-term = { $required }
-default = { $optional ->
    [yes] yes
   *[other] default
}
default = { -default }
good = { TOUCH() }
`;
  const t = createTranslator(createFluentBundle('en', source, { functions }), {
    onError: () => {},
    getMessageFallback: () => 'fallback',
  });
  for (const key of ['nested', 'reference', 'selector', 'attribute.title', 'missing-term']) {
    assert.equal(t(key), 'fallback', key);
    assert.equal(calls, 0, key);
  }
  assert.deepEqual(t.attrs('attribute'), {});
  assert.equal(calls, 0);
  assert.equal(t('default'), 'default');
  assert.equal(t('good'), 'called');
  assert.equal(calls, 1);
});

test('missing term parameters cannot invoke functions, but raw previews retain placeholders', () => {
  let calls = 0;
  const functions = { TOUCH: () => { calls++; return 'called'; } };
  const t = createTranslator(createFluentBundle('en', `
-term = { TOUCH($missing) }
call = { -term }
raw = Text for { $name }
`, { functions }), {
    onError: () => {},
    getMessageFallback: () => 'fallback',
  });
  assert.equal(t('call'), 'fallback');
  assert.equal(calls, 0);
  assert.equal(t.raw('raw'), 'Text for {$name}');
});

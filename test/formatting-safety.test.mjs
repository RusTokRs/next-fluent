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

test('nested terms restore local parameters across messages, selections and attributes', () => {
  const source = `
-inner = { $name }
-outer = { -inner(name: "Inner") } { $name }
bridge = { -inner(name: "Inner") }
local-bridge = { $name }
-message-outer = { bridge } { local-bridge }
-middle = { -inner(name: "Inner") } { $name }
-top = { -middle(name: "Middle") } { $name }
-optional = { $kind ->
    [named] Wrong
   *[other] Default
}
-optional-outer = { -optional } { $kind }
-choice = { $kind ->
    [named] { -inner(name: "Inner") }
   *[other] Other
} { $name }
value = { -outer(name: "Local") }
message = { -message-outer(name: "Local") }
deep = { -top(name: "Outer") }
optional = { -optional-outer(kind: "named") }
choice = { -choice(kind: "named", name: "Local") }
ordinary = { -outer(name: "Local") } { $name }
field = Label
    .label = { -outer(name: "Local") }
`;
  for (const disableCache of [true, false]) {
    const bundle = createFluentBundle('en', source, { disableCache });
    const t = createTranslator(bundle);
    const args = { name: 'External', kind: 'named' };
    for (const [key, expected] of [
      ['value', 'Inner Local'], ['message', 'Inner Local'],
      ['deep', 'Inner Middle Outer'], ['optional', 'Default named'],
      ['choice', 'Inner Local'], ['ordinary', 'Inner Local External'],
      ['field.label', 'Inner Local'],
    ]) {
      assert.equal(stripBidiIsolates(t(key, args)), expected, key);
      const errors = [];
      if (!key.includes('.')) {
        assert.equal(stripBidiIsolates(bundle.formatPattern(bundle.getMessage(key).value, args, errors)), expected);
        assert.deepEqual(errors, []);
      }
    }
    assert.equal(t.attrs('field', args).label, 'Inner Local');
  }
});

test('failed inner term does not leak external arguments or corrupt subsequent calls', () => {
  const source = `
-inner = { $name }
-outer = { -inner } { $name }
bad = { -outer(name: "Local") }
good = { -inner(name: "Other") } { $name }
`;
  const t = createTranslator(createFluentBundle('en', source), {
    onError: () => {},
    getMessageFallback: () => 'fallback',
  });
  assert.equal(t('bad', { name: 'External' }), 'fallback');
  assert.equal(t.raw('bad', { name: 'External' }), '{$name} Local');
  assert.equal(stripBidiIsolates(t('good', { name: 'External' })), 'Other External');
});

test('resolver limits count complete UTF-8 output, including isolates', () => {
  const limit = 1024 * 1024;
  const source = 'value = { $text }\ncombined = { $text }{ $text }\nisolated = x{ $text }\nsafe = Safe\n';
  const t = createTranslator(createFluentBundle('en', source, { useIsolating: false }), {
    onError: () => {}, getMessageFallback: () => 'fallback',
  });
  for (const text of ['é'.repeat(limit / 2), '😀'.repeat(limit / 4)]) {
    assert.equal(t('value', { text }), text);
    assert.equal(t('value', { text: text + 'x' }), 'fallback');
  }
  assert.equal(t('combined', { text: 'a'.repeat(limit / 2 + 1) }), 'fallback');
  assert.equal(t('safe'), 'Safe');
  const isolated = createTranslator(createFluentBundle('en', source), {
    onError: () => {}, getMessageFallback: () => 'fallback',
  });
  assert.equal(isolated('isolated', { text: 'a'.repeat(limit - 1) }), 'fallback');
  const plain = createFluentBundle('en', 'value = ' + 'x'.repeat(limit + 1));
  const errors = [];
  assert.equal(plain.formatPattern(plain.getMessage('value').value, null, errors), '');
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /1048576-byte/);
});

test('fatal resolver budgets stop nested callbacks even in diagnostic mode', () => {
  const limit = 1024 * 1024;
  let leaves = 0;
  let outer = 0;
  const functions = {
    LEAF: () => { leaves++; return 'x'; },
    SUM: () => 'sum',
    BIG: () => 'a'.repeat(limit + 1),
    OUTER: () => { outer++; return 'called'; },
    IDENTITY: ([value]) => value,
  };
  const group = 'SUM(' + Array(64).fill('LEAF()').join(', ') + ')';
  const variants = Array.from({ length: 4096 }, (_, i) => '    [key-' + i + '] value').join('\n');
  const source = 'work = { SUM(' + Array(64).fill(group).join(', ') + ') }\n'
    + 'oversized = { OUTER(BIG(), LEAF()) }\n'
    + 'arguments = { OUTER($text, $text) }\n'
    + 'wide = ' + '{ LEAF() }'.repeat(101) + '\n'
    + 'exact = ' + '{ LEAF() }'.repeat(100) + '\n'
    + 'choice = { $kind ->\n' + variants + '\n   *[other] default\n}\n'
    // Each resource expression is shallow, but the reference chain is not.
    + 'deep-0 = x\n'
    + Array.from({ length: 51 }, (_, i) =>
      'deep-' + (i + 1) + ' = { IDENTITY(deep-' + i + ') }\n').join('')
    + 'deep = { deep-51 }\n'
    + 'safe = { OUTER("ok") }\n';
  const bundle = createFluentBundle('en', source, { functions, useIsolating: false });
  const resolve = (key, args, expected) => {
    const errors = [];
    assert.equal(bundle.formatPattern(bundle.getMessage(key).value, args, errors), '');
    assert.equal(errors.length, 1, key);
    assert.match(errors[0].message, expected);
  };
  resolve('work', null, /4096-step/);
  assert.ok(leaves > 0 && leaves < 4096);
  const before = leaves;
  resolve('oversized', null, /1048576-byte/);
  assert.equal(leaves, before);
  resolve('arguments', { text: 'a'.repeat(limit / 2 + 1) }, /1048576-byte/);
  assert.equal(outer, 0);
  resolve('wide', null, /Too many placeables/);
  assert.equal(leaves, before + 100);
  resolve('choice', { kind: 'absent' }, /4096-step/);
  resolve('deep', null, /expression depth/);
  const t = createTranslator(bundle);
  assert.equal(t('exact'), 'x'.repeat(100));
  assert.equal(t('safe'), 'called');
  assert.equal(outer, 1);
});

test('omitted term selector parameters remain distinct from missing external arguments', () => {
  let calls = 0;
  const functions = { TOUCH: () => { calls++; return 'default'; } };
  const bundle = createFluentBundle('en', `
select = { $value ->
    [yes] Yes
   *[other] { TOUCH() }
}
interpolate = { $value }
-optional = { $value ->
    [yes] Yes
   *[other] { TOUCH() }
}
optional = { -optional }
`, { functions });
  const t = createTranslator(bundle, {
    onError: () => {},
    getMessageFallback: () => 'fallback',
  });

  // An invalid or absent external argument is an error, not an optional
  // term-local parameter. A valid outer argument is not inherited by a term.
  for (const key of ['select', 'interpolate']) {
    assert.equal(t(key), 'fallback', key);
    assert.equal(t(key, { value: null }), 'fallback', key);
    assert.equal(calls, 0, key);
  }
  assert.equal(t('optional', { value: 'yes' }), 'default');
  assert.equal(calls, 1);
  assert.equal(t('select', { value: 'yes' }), 'Yes');
  assert.equal(calls, 1);
});

test('argument byte capacity resets after failure and preserves exact numeric callback results', async () => {
  const { FluentNumber } = await import('@fluent/bundle');
  const limit = 1024 * 1024;
  let calls = 0;
  const functions = {
    COUNT: () => { calls++; return new FluentNumber(1); },
  };
  const bundle = createFluentBundle('en', `
value = { COUNT($text, $text) }
safe = { COUNT("ok") }
`, { functions, useIsolating: false });
  const errors = [];
  const pattern = bundle.getMessage('value').value;
  assert.equal(bundle.formatPattern(pattern, { text: 'é'.repeat(limit / 4 + 1) }, errors), '');
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /1048576-byte/);
  assert.equal(calls, 0);
  errors.length = 0;
  assert.equal(bundle.formatPattern(pattern, { text: 'é'.repeat(limit / 4) }, errors), '1');
  assert.deepEqual(errors, []);
  assert.equal(calls, 1);
  assert.equal(bundle.formatPattern(bundle.getMessage('safe').value, null, errors), '1');
  assert.deepEqual(errors, []);
  assert.equal(calls, 2);
});

test('invalid callback return types are terminal and never execute an outer function', async () => {
  const { FluentNone, FluentNumber } = await import('@fluent/bundle');
  let calls = 0;
  let result;
  const source = `
direct = { VALUE() }
nested = { TOUCH(VALUE()) }
choice = { VALUE() ->
    [ok] ok
   *[other] { TOUCH("default") }
}
safe = Safe
`;
  const bundle = createFluentBundle('en', source, {
    functions: {
      VALUE: () => result,
      TOUCH: () => { calls++; return 'called'; },
    },
  });
  const t = createTranslator(bundle, {
    onError: () => {}, getMessageFallback: () => 'fallback',
  });
  for (const invalid of [undefined, null, false, 1, {}, new FluentNone('missing')]) {
    result = invalid;
    for (const key of ['direct', 'nested', 'choice']) {
      assert.equal(t(key), 'fallback', key);
      assert.equal(calls, 0, key);
    }
    assert.equal(t('safe'), 'Safe');
  }
  result = new FluentNumber(1);
  assert.equal(t('direct'), '1');
  result = 'ok';
  assert.equal(t('choice'), 'ok');
  assert.equal(t('nested'), 'called');
  assert.equal(calls, 1);
});

test('raw recovery stops failed dependencies but preserves independent text and omitted term defaults', async () => {
  const { FluentNone } = await import('@fluent/bundle');
  let touches = 0;
  let outers = 0;
  const source = `
broken = Prefix { $missing }
call = Before { OUTER(broken, TOUCH()) } After
choice = Before { FAIL() ->
   *[other] { TOUCH() }
} After
missing = Before { $kind ->
   *[other] { TOUCH() }
} After
-optional = { $kind ->
   *[other] Optional
}
optional = { -optional }
independent = { FAIL() } { TOUCH() }
`;
  const bundle = createFluentBundle('en', source, {
    useIsolating: false,
    functions: {
      FAIL: () => { throw new Error('failed dependency'); },
      TOUCH: () => { touches++; return 'touched'; },
      OUTER: () => { outers++; return 'outer'; },
    },
  });
  for (const [key, args] of [
    ['call', null],
    ['choice', null],
    ['missing', null],
    ['missing', { kind: new FluentNone('absent') }],
  ]) {
    const errors = [];
    const result = bundle.formatPattern(bundle.getMessage(key).value, args, errors);
    assert.ok(result.startsWith('Before '), key);
    assert.ok(result.endsWith(' After'), key);
    assert.equal(errors.length, 1, key);
    assert.equal(touches, 0, key);
    assert.equal(outers, 0, key);
  }
  const errors = [];
  assert.equal(bundle.formatPattern(bundle.getMessage('optional').value, null, errors), 'Optional');
  assert.deepEqual(errors, []);
  const independent = bundle.formatPattern(bundle.getMessage('independent').value, null, errors);
  assert.ok(independent.endsWith(' touched'));
  assert.equal(errors.length, 1);
  assert.equal(touches, 1);
});

test('diagnostic messages share a fatal UTF-8 budget and independent resolutions recover', () => {
  const limit = 1024 * 1024;
  let calls = 0;
  const message = 'é'.repeat(limit / 6 | 0);
  const bundle = createFluentBundle('en', 'value = { FAIL() }{ FAIL() }{ FAIL() }{ FAIL() }{ TOUCH() }\nsafe = Safe', {
    useIsolating: false,
    functions: {
      FAIL: () => { throw new Error(message); },
      TOUCH: () => { calls++; return 'called'; },
    },
  });
  const errors = [];
  assert.equal(bundle.formatPattern(bundle.getMessage('value').value, null, errors), '');
  assert.equal(errors.length, 4);
  assert.ok(errors.slice(0, 3).every(error => error.message === message));
  assert.match(errors[3].message, /1048576-byte/);
  assert.equal(calls, 0);
  errors.length = 0;
  assert.equal(bundle.formatPattern(bundle.getMessage('safe').value, null, errors), 'Safe');
  assert.deepEqual(errors, []);
});

test('dynamic Intl options do not grow bundle memoizers without bound', async () => {
  const { FluentNumber } = await import('@fluent/bundle');
  const bundle = createFluentBundle('en', 'value = { $n }\ncategory = { $n ->\n    [one] one\n   *[other] other\n}', {
    disableCache: true,
  });
  const t = createTranslator(bundle);
  for (let integer = 1; integer <= 10; integer++) {
    for (let fraction = 0; fraction <= 9; fraction++) {
      const options = {
        minimumIntegerDigits: integer,
        minimumFractionDigits: fraction,
        maximumFractionDigits: fraction,
      };
      const n = new FluentNumber(1, options);
      assert.equal(t('value', { n }), new Intl.NumberFormat('en', options).format(1));
      assert.equal(t('category', { n }), fraction === 0 ? 'one' : 'other');
    }
  }
  assert.equal(Object.keys(bundle._intls.get(Intl.NumberFormat)).length, 64);
  assert.equal(Object.keys(bundle._intls.get(Intl.PluralRules)).length, 64);
  assert.equal(t('value', { n: 2 }), '2');
});

test('empty strings and zero-valued FluentNumber callback results remain valid', async () => {
  const { FluentNumber } = await import('@fluent/bundle');
  let result = '';
  let calls = 0;
  const bundle = createFluentBundle('en', 'direct = { VALUE() }\nnested = { PASS(VALUE()) }\nsafe = Safe', {
    useIsolating: false,
    functions: {
      VALUE: () => result,
      PASS: ([value]) => { calls++; return value; },
    },
  });
  for (const [value, expected] of [['', ''], [new FluentNumber(0), '0']]) {
    result = value;
    const errors = [];
    for (const key of ['direct', 'nested']) {
      assert.equal(bundle.formatPattern(bundle.getMessage(key).value, null, errors), expected);
      assert.deepEqual(errors, []);
    }
  }
  assert.equal(calls, 2);
  result = new FluentNumber(1);
  assert.equal(bundle.formatPattern(bundle.getMessage('nested').value), '1');
  assert.equal(calls, 3);
});

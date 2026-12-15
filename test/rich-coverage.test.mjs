import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createFluentBundle, createTranslator } from '../dist/bundle.js';
import {
  createReactElementToken,
  parseRichText,
} from '../dist/rich.js';

const token = createReactElementToken('value');
const marker = () => null;
const parseValue = (value) => parseRichText(token, { value, marker });

test('rich interpolation converts primitive values, Dates and explicit valueOf results', () => {
  assert.equal(parseValue('hello'), 'hello');
  assert.equal(parseValue(42), '42');
  assert.equal(parseValue(123n), '123');
  assert.equal(parseValue(false), 'false');
  const date = new Date('2026-12-04T12:00:00.000Z');
  assert.equal(parseValue(date), date.toString());

  for (const primitive of ['custom', 17, 19n, true]) {
    assert.equal(parseValue({ valueOf: () => primitive }), String(primitive));
  }
});

test('rich interpolation ignores non-primitive objects and catches hostile valueOf access', () => {
  assert.equal(parseValue({}), '');
  assert.equal(parseValue({ valueOf: () => ({ nested: true }) }), '');
  assert.equal(parseValue({ valueOf: () => Symbol('not-text') }), '');

  const getterThrows = Object.defineProperty({}, 'valueOf', {
    get() { throw new Error('blocked getter'); },
  });
  assert.equal(parseValue(getterThrows), '');

  assert.equal(parseValue({
    valueOf() { throw new Error('blocked method'); },
  }), '');
  assert.equal(parseValue(Symbol('not-text')), '');
  assert.equal(parseValue(null), '');
  assert.equal(parseValue(undefined), '');
});

test('rich interpolation preserves React elements, render functions and unknown tokens', () => {
  const element = React.createElement('em', null, 'element');
  const renderedElement = parseRichText(token, { value: element, marker });
  assert.equal(
    renderToStaticMarkup(React.createElement(React.Fragment, null, renderedElement)),
    '<em>element</em>'
  );

  const renderedFunction = parseRichText(token, {
    value: (children) => React.createElement('strong', null, children ?? 'function'),
    marker,
  });
  assert.equal(
    renderToStaticMarkup(React.createElement(React.Fragment, null, renderedFunction)),
    '<strong>function</strong>'
  );

  const missing = createReactElementToken('missing');
  const withUnknown = parseRichText(missing + '<link>docs</link>', {
    link: (children) => React.createElement('a', { href: '/docs' }, children),
  });
  assert.equal(
    renderToStaticMarkup(React.createElement(React.Fragment, null, withUnknown)),
    missing + '<a href="/docs">docs</a>'
  );
});


test('rich markup comes only from catalog text, not interpolated strings or forged tokens', () => {
  const bundle = createFluentBundle('en', [
    'base = <link>Docs</link>',
    'msg = { base }: { $name } { $avatar }',
    'joined = <{ $tag }>text</{ $tag }>',
    'echo = { ECHO($name) }',
  ], {
    useIsolating: false,
    functions: { ECHO: ([value]) => value },
  });
  const t = createTranslator(bundle);
  let calls = 0;
  const link = (children) => {
    calls++;
    return React.createElement('a', { href: '/docs' }, children);
  };
  const forged = '<link>Fake</link>' + createReactElementToken('avatar');
  const result = t.rich('msg', { name: forged, avatar: React.createElement('b', null, 'Ada'), link });
  const html = renderToStaticMarkup(React.createElement(React.Fragment, null, result));
  assert.equal(calls, 1);
  assert.match(html, /<a href="\/docs">Docs<\/a>/);
  assert.match(html, /&lt;link&gt;Fake&lt;\/link&gt;/);
  assert.ok(html.includes(createReactElementToken('avatar')));
  assert.equal((html.match(/<b>Ada<\/b>/g) ?? []).length, 1);
  assert.equal(t.rich('joined', { tag: 'link', link }), '<link>text</link>');
  assert.equal(t.rich('echo', { name: '<link>Fake</link>', link }), '<link>Fake</link>');
  assert.equal(calls, 1);
  // Neither plain formatting nor later direct FluentBundle usage is modified.
  assert.equal(t.plain('msg', { name: '<link>literal</link>', avatar: 'Ada' }), 'Docs: <link>literal</link> Ada');
  assert.equal(t('base'), '<link>Docs</link>');
  assert.equal(bundle.formatPattern(bundle.getMessage('base').value), '<link>Docs</link>');
});

test('rich error fallbacks are literal and malformed catalog tags preserve opening spelling', () => {
  const t = createTranslator(createFluentBundle('en', 'broken = <link >Unclosed\n'), {
    onError: () => {},
    getMessageFallback: () => '<link>fallback</link>',
  });
  let calls = 0;
  const link = (children) => { calls++; return children; };
  assert.equal(t.rich('absent', { link }), '<link>fallback</link>');
  const malformed = renderToStaticMarkup(React.createElement(React.Fragment, null, t.rich('broken', { link })));
  assert.equal(malformed, '&lt;link &gt;Unclosed');
  assert.equal(calls, 0);
});

test('missing inherited argument names are not read from Object.prototype', () => {
  const errors = [];
  const t = createTranslator(createFluentBundle('en', 'msg = { $constructor }'), {
    onError: (error) => errors.push(error),
  });
  assert.equal(t('msg'), 'msg');
  assert.equal(errors.length, 1);
  assert.equal(t('msg', { constructor: 'explicit' }), 'explicit');
});

test('Unicode escapes and multilingual text cannot turn interpolations into rich tags', () => {
  const source = [
    'literal = { "\\u003Clink\\u003E文字\\u003C/link\\u003E" }',
    'emoji = { "\\U01F600" }',
    'message = <link>שלום { $name }</link>',
    'plain = { $name }',
  ].join('\n');
  const t = createTranslator(createFluentBundle('en', source, { useIsolating: false }));
  let calls = 0;
  const link = children => {
    calls++;
    return React.createElement('a', { href: '/docs' }, children);
  };
  const name = 'عربي e\u0301 😀 <link>Fake</link>';
  assert.equal(t('emoji'), '😀');
  assert.equal(t.rich('literal', { link }), '<link>文字</link>');
  assert.equal(t.plain('literal'), '<link>文字</link>');
  assert.equal(t.rich('plain', { name, link }), name);
  assert.equal(calls, 0);
  const html = renderToStaticMarkup(React.createElement(React.Fragment, null,
    t.rich('message', { name, link })));
  assert.equal(html, '<a href="/docs">שלום عربي e\u0301 😀 &lt;link&gt;Fake&lt;/link&gt;</a>');
  assert.equal(calls, 1);
  assert.equal(t.plain('message', { name }), 'שלום ' + name);
});

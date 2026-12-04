import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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

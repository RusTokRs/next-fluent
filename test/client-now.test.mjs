import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FluentProvider, useNow, useTranslations } from '../dist/client.js';
import { createFluentBundle } from '../dist/bundle.js';

function MutateNow({ value }) {
  useNow().setTime(value);
  return null;
}

function ReadNow() {
  return React.createElement('output', null, String(useNow().getTime()));
}

test('useNow isolates mutable Date snapshots between sibling consumers', () => {
  const providerMarkup = renderToStaticMarkup(
    React.createElement(
      FluentProvider,
      { locale: 'en', messages: 'hello = Hello', now: new Date(42) },
      React.createElement(
        React.Fragment,
        null,
        React.createElement(MutateNow, { value: 123 }),
        React.createElement(ReadNow)
      )
    )
  );
  assert.equal(providerMarkup, '<output>42</output>');

  const defaultMarkup = renderToStaticMarkup(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(MutateNow, { value: 456 }),
      React.createElement(ReadNow)
    )
  );
  assert.equal(defaultMarkup, '<output>0</output>');
});


function ReadFallbackTranslations() {
  const t = useTranslations();
  return React.createElement(
    'output',
    null,
    [t('primary'), t('default-only'), t('later-only'), t('fallback-priority')].join('|')
  );
}

test('FluentProvider composes fallbackMessages before additional fallbackBundles', () => {
  const additional = createFluentBundle(
    'de',
    'later-only = Deutsch\nfallback-priority = Later fallback\n'
  );
  const markup = renderToStaticMarkup(
    React.createElement(
      FluentProvider,
      {
        locale: 'ru',
        messages: 'primary = Привет\n',
        fallbackLocale: 'en',
        fallbackMessages: 'default-only = English\nfallback-priority = Default fallback\n',
        fallbackBundles: [additional],
      },
      React.createElement(ReadFallbackTranslations)
    )
  );
  assert.equal(markup, '<output>Привет|English|Deutsch|Default fallback</output>');
});

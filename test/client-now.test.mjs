import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FluentProvider, useNow, useTranslations, useMessages, useLocale, useFormatter } from '../dist/client.js';
import { createNavigation } from '../dist/navigation.js';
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


test('catalog source arrays are detached immutable snapshots for consumers', () => {
  const sources = ['msg = Original'];
  function MutateSource() {
    const messages = useMessages();
    assert.ok(Object.isFrozen(messages));
    assert.notEqual(messages, sources);
    assert.throws(() => { messages[0] = 'msg = Consumer edit'; }, TypeError);
    sources[0] = 'msg = Caller edit';
    return null;
  }
  function ReadSource() {
    const t = useTranslations();
    return React.createElement('output', null, useMessages()[0] + '|' + t('msg'));
  }
  const markup = renderToStaticMarkup(React.createElement(FluentProvider,
    { locale: 'en', messages: sources },
    React.createElement(React.Fragment, null, React.createElement(MutateSource), React.createElement(ReadSource))));
  assert.equal(markup, '<output>msg = Original|Original</output>');
  assert.equal(sources[0], 'msg = Caller edit');

  let getterCalls = 0;
  const accessor = [];
  Object.defineProperty(accessor, 0, {
    configurable: true,
    get() { getterCalls++; return 'msg = Hidden side effect'; },
  });
  assert.throws(() => renderToStaticMarkup(React.createElement(FluentProvider,
    { locale: 'en', messages: accessor }, null)), /own FTL source strings/);
  assert.equal(getterCalls, 0, 'catalog snapshotting must not execute accessors');

  const sparse = new Array(1);
  assert.throws(() => renderToStaticMarkup(React.createElement(FluentProvider,
    { locale: 'en', messages: sparse }, null)), /own FTL source strings/);
});

test('locale hooks keep the public en default but navigation uses its configured default without a provider', () => {
  const nav = createNavigation({ locales: ['de', 'fr'], defaultLocale: 'de', localePrefix: 'always' });
  function Locales() {
    return React.createElement('output', null, useLocale() + '|' + useLocale('de'));
  }
  assert.equal(renderToStaticMarkup(React.createElement(Locales)), '<output>en|de</output>');
  const link = renderToStaticMarkup(React.createElement(nav.Link, { href: '/about' }, 'About'));
  assert.match(link, /href="\/de\/about"/);
  const wrapped = renderToStaticMarkup(React.createElement(FluentProvider, { locale: 'fr', messages: '' },
    React.createElement(nav.Link, { href: '/about' }, 'About')));
  assert.match(wrapped, /href="\/fr\/about"/);
});

test('nested providers keep their own time, locale and catalog snapshots', () => {
  function Read() {
    const t = useTranslations();
    return React.createElement('output', null, useLocale() + ':' + useNow().getTime() + ':' + t('msg'));
  }
  const tree = React.createElement(FluentProvider, { locale: 'en', messages: 'msg = Outer', now: new Date(42) },
    React.createElement(React.Fragment, null,
      React.createElement(Read),
      React.createElement(FluentProvider, { locale: 'de', messages: 'msg = Inner', now: new Date(84) }, React.createElement(Read)),
      React.createElement(Read)));
  assert.equal(renderToStaticMarkup(tree), '<output>en:42:Outer</output><output>de:84:Inner</output><output>en:42:Outer</output>');
});


test('provider snapshots defaults, formats and instant before rendering siblings', () => {
  const now = new Date('2024-03-01T12:00:00Z');
  const defaults = { name: 'Ada' };
  const formats = { number: { price: { style: 'currency', currency: 'USD' } } };
  function MutateProps() {
    now.setUTCFullYear(2030);
    defaults.name = 'Grace';
    formats.number.price.currency = 'EUR';
    return null;
  }
  function Read() {
    const t = useTranslations();
    const formatter = useFormatter();
    return React.createElement('output', null,
      t('hello') + '|' + useNow().getUTCFullYear() + '|' + formatter.number(12, 'price'));
  }
  const tree = React.createElement(FluentProvider, {
    locale: 'en-US', messages: 'hello = { $name }', now, timeZone: 'UTC',
    defaultTranslationValues: defaults, formats, useIsolating: false,
  }, React.createElement(React.Fragment, null, React.createElement(MutateProps), React.createElement(Read)));
  assert.equal(renderToStaticMarkup(tree), '<output>Ada|2024|$12.00</output>');
});

test('provider rejects invalid instants and reads function entries only once per render', () => {
  assert.throws(() => renderToStaticMarkup(React.createElement(FluentProvider,
    { locale: 'en', messages: '', now: new Date(NaN) }, null)), /now.*valid Date/);
  let reads = 0;
  const functions = { get MARKER() { return ++reads === 1 ? () => 'first' : () => 'second'; } };
  function Read() {
    return React.createElement('output', null, useTranslations()('marker'));
  }
  const markup = renderToStaticMarkup(React.createElement(FluentProvider,
    { locale: 'en', messages: 'marker = { MARKER() }', functions }, React.createElement(Read)));
  assert.equal(markup, '<output>first</output>');
  assert.equal(reads, 1);
});

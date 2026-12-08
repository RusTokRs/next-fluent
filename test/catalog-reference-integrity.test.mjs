import test from 'node:test';
import assert from 'node:assert/strict';

import { checkCatalogs, formatCheckReport } from '../dist/check.js';
import { listMessageKeys, pickMessages } from '../dist/pick-messages.js';

test('checkCatalogs reports missing message and term references in every locale', () => {
  const source = [
    'checkout-title = { missing-title }',
    'checkout-brand = { -brand }',
  ].join('\n');
  const report = checkCatalogs({ en: source, ru: source });
  const issues = report.issues.filter((issue) => issue.kind === 'missing-reference');

  assert.deepEqual(
    issues.map(({ locale, key, message }) => ({ locale, key, message })),
    [
      {
        locale: 'en',
        key: 'checkout-title',
        message: '"checkout-title" references missing message "missing-title".',
      },
      {
        locale: 'en',
        key: 'checkout-brand',
        message: '"checkout-brand" references missing term "-brand".',
      },
      {
        locale: 'ru',
        key: 'checkout-title',
        message: '"checkout-title" references missing message "missing-title".',
      },
      {
        locale: 'ru',
        key: 'checkout-brand',
        message: '"checkout-brand" references missing term "-brand".',
      },
    ]
  );
  assert.match(formatCheckReport(report), /\[missing-reference\]/);
});

test('checkCatalogs validates message attributes and valueless messages', () => {
  const source = [
    'checkout-title = { button.label }',
    'checkout-empty = { empty-message }',
    'button = Button',
    'empty-message =',
    '    .label = Label',
  ].join('\n');
  const issues = checkCatalogs({ en: source }).issues
    .filter((issue) => issue.kind === 'missing-reference');

  assert.deepEqual(
    issues.map((issue) => issue.message),
    [
      '"checkout-title" references missing attribute ".label" on message "button".',
      '"checkout-empty" references message "empty-message" which has no value.',
    ]
  );
});

test('checkCatalogs resolves references across resource arrays and final overrides', () => {
  const valid = checkCatalogs({
    en: [
      'common-title = Common\n-brand = Acme',
      'checkout-title = { common-title } { -brand }',
    ],
  });
  assert.equal(valid.issues.filter((issue) => issue.kind === 'missing-reference').length, 0);

  const obsoleteReference = checkCatalogs({
    en: [
      'checkout-title = { removed-title }',
      'checkout-title = Ready',
    ],
  });
  assert.equal(obsoleteReference.issues.filter((issue) => issue.kind === 'missing-reference').length, 0);

  const removedAttribute = checkCatalogs({
    en: [
      'button = Old\n    .label = Old label',
      'button = New\ncheckout-title = { button.label }',
    ],
  });
  assert.deepEqual(
    removedAttribute.issues
      .filter((issue) => issue.kind === 'missing-reference')
      .map((issue) => issue.message),
    ['"checkout-title" references missing attribute ".label" on message "button".']
  );
});

test('checkCatalogs reports duplicate Fluent terms and avoids cascades from Junk entries', () => {
  const duplicate = checkCatalogs({
    en: '-brand = Old\n-brand = New',
  });
  assert.deepEqual(
    duplicate.issues.filter((issue) => issue.kind === 'duplicate').map((issue) => issue.key),
    ['-brand']
  );

  const malformed = checkCatalogs({
    en: 'checkout-title = { broken-title }\nbroken-title = {',
  });
  assert.equal(malformed.issues.filter((issue) => issue.kind === 'parse-error').length, 1);
  assert.equal(malformed.issues.filter((issue) => issue.kind === 'missing-reference').length, 0);
});

test('pickMessages normalizes dotted namespaces like translator key resolution', () => {
  const source = [
    'app-nav = Navigation',
    'app-nav-title = Title',
    'app-nav-item = Item',
    'app-navigation-title = Not part of app.nav',
  ].join('\n');
  const selected = pickMessages(source, 'app.nav');
  assert.deepEqual(listMessageKeys(selected).sort(), [
    'app-nav',
    'app-nav-item',
    'app-nav-title',
  ]);
});

test('pickMessages rejects missing message, term, and attribute references', () => {
  assert.throws(
    () => pickMessages('checkout-title = { missing-title }', 'checkout'),
    /references missing message "missing-title"/
  );
  assert.throws(
    () => pickMessages('checkout-title = { -brand }', 'checkout'),
    /references missing term "-brand"/
  );
  assert.throws(
    () => pickMessages('checkout-title = { button.label }\nbutton = Button', 'checkout'),
    /missing attribute ".label" on message "button"/
  );
});

test('checkCatalogs reports cyclic message and term references', () => {
  const messageCycle = checkCatalogs({
    en: 'checkout-title = { shared-title }\\nshared-title = { checkout-title }',
  });
  assert.deepEqual(
    messageCycle.issues.filter((issue) => issue.kind === 'cyclic-reference')
      .map((issue) => issue.message),
    ['Cyclic Fluent reference: "checkout-title" -> "shared-title" -> "checkout-title".']
  );

  const termCycle = checkCatalogs({
    en: 'checkout-title = { -brand }\\n-brand = { checkout-title }',
  });
  assert.equal(termCycle.issues.filter((issue) => issue.kind === 'cyclic-reference').length, 1);
});

test('pickMessages rejects reachable cycles but prunes unrelated cyclic namespaces', () => {
  const reachableCycle = 'checkout-title = { shared-title }\\nshared-title = { checkout-title }';
  assert.throws(
    () => pickMessages(reachableCycle, 'checkout'),
    /Cyclic Fluent reference/
  );

  const unrelatedCycle = [
    'checkout-title = Ready',
    'marketing-one = { marketing-two }',
    'marketing-two = { marketing-one }',
  ].join('\\n');
  assert.doesNotThrow(() => pickMessages(unrelatedCycle, 'checkout'));
});

test('pickMessages checks transitive references inside referenced terms', () => {
  const source = [
    'checkout-title = { shared-title }',
    'shared-title = { -brand }',
    '-brand = { missing-title }',
  ].join('\n');
  assert.throws(
    () => pickMessages(source, 'checkout'),
    /"-brand" references missing message "missing-title"/
  );
});

test('pickMessages reports parser errors instead of cascading missing references', () => {
  const source = 'checkout-title = { broken-title }\nbroken-title = {';
  assert.throws(
    () => pickMessages(source, 'checkout'),
    (error) => {
      assert.match(error.message, /Fluent parser cannot read/);
      assert.doesNotMatch(error.message, /references missing message/);
      return true;
    }
  );
});

test('pickMessages preserves the explicit keepTerms opt-out', () => {
  const source = 'checkout-title = { -brand }\n-brand = Acme';
  assert.doesNotThrow(() => pickMessages(source, 'checkout', { keepTerms: false }));
});

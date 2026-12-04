import test from 'node:test';
import assert from 'node:assert/strict';

import {
  configureServerI18n,
  getFormatter,
  getLocale,
  getMessages,
  getRequestConfigSnapshot,
  getTranslations,
  setRequestConfig,
} from '../dist/server.js';
import { createI18n } from '../dist/factory.js';

test('V31-01 the global request-config loader serves all server entry points', async () => {
  const now = new Date('2026-12-04T08:00:00.000Z');
  const requested = [];
  setRequestConfig(({ locale }) => {
    requested.push(locale);
    return {
      locale,
      messages: `hello = ${locale}\n`,
      timeZone: 'UTC',
      now,
    };
  });

  assert.equal(await getMessages('en'), 'hello = en\n');

  const translate = await getTranslations({ locale: 'en' });
  assert.equal(translate('hello'), 'en');

  const formatter = await getFormatter({ locale: 'en' });
  assert.equal(formatter.timeZone, 'UTC');

  const snapshot = await getRequestConfigSnapshot('en');
  assert.equal(snapshot.timeZone, 'UTC');
  assert.equal(snapshot.now.getTime(), now.getTime());
  assert.ok(requested.includes('en'));
});

test('V31-01 createI18n keeps its instance-scoped message loader', async () => {
  const runtime = createI18n({
    locales: ['en'],
    defaultLocale: 'en',
    loadMessages: (locale) => `hello = ${locale}\n`,
  });
  const translate = await runtime.forLocale('en');
  assert.equal(translate('hello'), 'en');
});

test('V31-02 configureServerI18n snapshots the caller locale array', async () => {
  const locales = ['en', 'ru'];
  configureServerI18n({ locales, defaultLocale: 'en' });
  locales.push('de');

  await assert.rejects(
    () => getLocale({ defaultLocale: 'de' }),
    /defaultLocale.*included/
  );
});

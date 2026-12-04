import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { prerender } from 'react-dom/static';

import * as server from '../dist/server.js';

const BASELINE = { locales: ['en'], defaultLocale: 'en' };

async function render(element) {
  const { prelude } = await prerender(element);
  const decoder = new TextDecoder();
  let html = '';
  for await (const chunk of prelude) html += decoder.decode(chunk, { stream: true });
  return html + decoder.decode();
}

test('request-scoped locale, config defaults and snapshots stay isolated across locales', async () => {
  const previousConfig = server.getRequestConfig();
  server.configureServerI18n({ locales: ['en', 'ru'], defaultLocale: 'en' });
  const activeNow = new Date('2026-12-04T12:34:56.000Z');
  const otherNow = new Date('2026-12-05T01:02:03.000Z');
  server.setRequestConfig(async ({ locale }) => ({
    locale,
    messages: 'greeting = Hello { $name }\n',
    defaultTranslationValues: { name: locale === 'ru' ? 'Russian' : 'English' },
    timeZone: locale === 'ru' ? 'UTC' : 'Pacific/Auckland',
    now: locale === 'ru' ? activeNow : otherNow,
    formats: { number: { compact: { notation: 'compact' } } },
    useIsolating: false,
  }));

  try {
    async function Probe() {
      server.setRequestLocale('ru');
      const locale = await server.getLocale({ locales: ['en', 'ru'], defaultLocale: 'en' });
      const activeSnapshot = await server.getRequestConfigSnapshot(locale);
      const translator = await server.getTranslations();
      const activeMessage = translator('greeting');
      const formats = await server.getFormats();
      const formatter = await server.getFormatter();
      const activeTimeZone = server.getTimeZone();
      const activeInstant = server.getNow();

      const otherSnapshot = await server.getRequestConfigSnapshot('en');
      const otherMessage = (await server.getTranslations({ locale: 'en' }))('greeting');
      const timeZoneAfterOtherLocale = server.getTimeZone();
      const instantAfterOtherLocale = server.getNow();

      activeInstant.setUTCFullYear(2000);
      const instantAfterMutatingCopy = server.getNow();

      return React.createElement(
        'output',
        null,
        JSON.stringify({
          locale,
          activeMessage,
          otherMessage,
          activeSnapshotLocale: activeSnapshot.locale,
          activeSnapshotTimeZone: activeSnapshot.timeZone,
          activeSnapshotNow: activeSnapshot.now.toISOString(),
          otherSnapshotTimeZone: otherSnapshot.timeZone,
          otherSnapshotNow: otherSnapshot.now.toISOString(),
          activeTimeZone,
          timeZoneAfterOtherLocale,
          activeInstant: activeSnapshot.now.toISOString(),
          instantAfterOtherLocale: instantAfterOtherLocale.toISOString(),
          instantAfterMutatingCopy: instantAfterMutatingCopy.toISOString(),
          formatNames: Object.keys(formats?.number ?? {}),
          formatterLocale: formatter.locale,
          formatterTimeZone: formatter.timeZone,
        })
      );
    }

    const html = await render(React.createElement(Probe));
    const payload = JSON.parse(html.match(/>(\{.*\})<\/output>/)?.[1] ?? 'null');
    assert.ok(payload, html);
    assert.equal(payload.locale, 'ru');
    assert.equal(payload.activeMessage, 'Hello Russian');
    assert.equal(payload.otherMessage, 'Hello English');
    assert.equal(payload.activeSnapshotLocale, 'ru');
    assert.equal(payload.activeSnapshotTimeZone, 'UTC');
    assert.equal(payload.activeSnapshotNow, activeNow.toISOString());
    assert.equal(payload.otherSnapshotTimeZone, 'Pacific/Auckland');
    assert.equal(payload.otherSnapshotNow, otherNow.toISOString());
    assert.equal(payload.activeTimeZone, 'UTC');
    assert.equal(payload.timeZoneAfterOtherLocale, 'UTC');
    assert.equal(payload.instantAfterOtherLocale, activeNow.toISOString());
    assert.equal(payload.instantAfterMutatingCopy, activeNow.toISOString());
    assert.deepEqual(payload.formatNames, ['compact']);
    assert.equal(payload.formatterLocale, 'ru');
    assert.equal(payload.formatterTimeZone, 'UTC');
  } finally {
    if (previousConfig) server.setRequestConfig(previousConfig);
    else server.setRequestConfig(undefined);
    server.configureServerI18n(BASELINE);
  }
});

test('setRequestLocale validates tags and preserves the production outside-request warning', () => {
  const previousEnv = process.env.NODE_ENV;
  const previousWarn = console.warn;
  const warnings = [];
  server.configureServerI18n({ locales: ['en', 'ru'], defaultLocale: 'en' });
  try {
    assert.throws(() => server.setRequestLocale('not_a_locale!!'), /Invalid request locale/);
    assert.throws(() => server.setRequestLocale('fr'), /Unsupported request locale: fr/);

    process.env.NODE_ENV = 'production';
    console.warn = (...args) => warnings.push(args.join(' '));
    server.setRequestLocale('ru');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /outside a request scope/);
  } finally {
    console.warn = previousWarn;
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
    server.configureServerI18n(BASELINE);
  }
});

test('server locale and request-config validation rejects malformed options and results', async () => {
  server.configureServerI18n(BASELINE);
  assert.throws(() => server.getLocale([]), /plain object/);
  await assert.rejects(() => server.getLocale({ locales: 'en' }), /locales.*array/);
  await assert.rejects(() => server.getLocale({ cookieNames: 'NEXT_LOCALE' }), /cookieNames.*array/);
  await assert.rejects(() => server.getLocale({ cookieNames: new Array(1) }), /cookieNames.*valid HTTP cookie names/);

  const previousConfig = server.getRequestConfig();
  try {
    server.setRequestConfig(async () => null);
    await assert.rejects(() => server.getMessages('en'), /must return messages/);

    server.setRequestConfig(async () => ({ locale: 'not_a_locale!!', messages: '' }));
    await assert.rejects(() => server.getMessages('en'), /invalid locale/);

    server.setRequestConfig(async () => ({ locale: 'en', messages: '', now: 'not-a-date' }));
    await assert.rejects(() => server.getMessages('en'), /now.*valid Date/);
  } finally {
    if (previousConfig) server.setRequestConfig(previousConfig);
    else server.setRequestConfig(undefined);
  }
});

test('getTimeZone falls back to UTC when the host Intl implementation throws', () => {
  const original = Intl.DateTimeFormat;
  try {
    Intl.DateTimeFormat = function DateTimeFormat() {
      throw new Error('Intl unavailable');
    };
    assert.equal(server.getTimeZone(), 'UTC');
  } finally {
    Intl.DateTimeFormat = original;
  }
});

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
  await assert.rejects(() => server.getLocale([]), /plain object/);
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

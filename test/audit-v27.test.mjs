import test from 'node:test';
import assert from 'node:assert/strict';

import { createI18nMiddleware } from '../dist/middleware.js';
import { configureServerI18n, getLocale } from '../dist/server.js';

test('V27-01 server default locale is canonicalized to its configured spelling', async () => {
  configureServerI18n({ locales: ['en-US'], defaultLocale: 'en_US' });
  assert.equal(await getLocale(), 'en-US');
});

test('V27-02 per-call server locale and cookie options are validated before request APIs are read', async () => {
  await assert.rejects(
    () => getLocale({ locales: ['fr-FR'], defaultLocale: 'en' }),
    /defaultLocale.*included/
  );
  await assert.rejects(
    () => getLocale({ cookieNames: ['bad;name'] }),
    /cookieNames.*valid HTTP cookie names/
  );
  await assert.rejects(
    () => getLocale({ headerName: 'bad header' }),
    /headerName.*valid HTTP header name/
  );
  await assert.rejects(
    () => getLocale({ cookieName: 'bad;name' }),
    /cookieName.*valid HTTP cookie name/
  );
});

test('V27-03 middleware validates localeCookie shape and cookie name', () => {
  const base = { locales: ['en'], defaultLocale: 'en' };
  assert.throws(
    () => createI18nMiddleware({ ...base, localeCookie: { name: 'bad;name' } }),
    /localeCookie\.name.*valid HTTP cookie name/
  );
  assert.throws(
    () => createI18nMiddleware({ ...base, localeCookie: [] }),
    /localeCookie.*plain cookie-options object/
  );
  assert.throws(
    () => createI18nMiddleware({ ...base, localeCookie: null }),
    /localeCookie.*plain cookie-options object/
  );
  assert.doesNotThrow(() =>
    createI18nMiddleware({ ...base, localeCookie: { name: 'APP_LOCALE' } })
  );
});

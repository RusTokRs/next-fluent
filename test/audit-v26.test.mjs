import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createFluentBundle } from '../dist/bundle.js';
import { watchCatalogs, writeTypeDeclarations } from '../dist/catalog-io.js';
import { resolveLocalizedPathname } from '../dist/nav-url.js';
import { validatePathnames, validateRouteEnvironment } from '../dist/route-engine.js';
import { generateTypeDeclarations } from '../dist/typegen.js';
import { validateI18nConfig, validateLocalePrefix } from '../dist/utils.js';

test('V26-01 typegen accepts readonly mixed MessageSource arrays without unsafe narrowing', () => {
  const sources = Object.freeze([
    Object.freeze(['greeting = Hello { $name }']),
    Object.freeze({ farewell: 'Goodbye' }),
  ]);
  const declarations = generateTypeDeclarations(sources);
  assert.match(declarations, /greeting/);
  assert.match(declarations, /farewell/);
});

test('V26-02 sparse catalog and locale arrays are rejected instead of silently skipping holes', () => {
  const catalogSources = new Array(2);
  catalogSources[0] = 'greeting = Hello';
  assert.throws(
    () => createFluentBundle('en', catalogSources),
    /Catalog arrays must contain only own FTL source strings/
  );

  const locales = new Array(2);
  locales[0] = 'en';
  assert.throws(
    () => validateI18nConfig({ locales, defaultLocale: 'en' }),
    /locales.*non-empty array/
  );
});

test('V26-03 localePrefix rejects invalid container shapes and unsafe encoded segments', () => {
  for (const invalid of [null, 42, [], new Date()]) {
    assert.throws(() => validateLocalePrefix(['en', 'ru'], invalid), /localePrefix/);
  }
  assert.throws(
    () => validateLocalePrefix(['en', 'ru'], { prefixes: [] }),
    /prefixes.*plain object/
  );
  assert.throws(
    () => validateLocalePrefix(['en', 'ru'], { prefixes: { ru: '/%2e%2e/admin' } }),
    /traversal or encoded separator/
  );
  assert.doesNotThrow(() =>
    validateLocalePrefix(['en', 'ru'], {
      mode: 'as-needed',
      prefixes: Object.assign(Object.create(null), { ru: '/russian' }),
    })
  );
});

test('V26-04 removed catalog directories never erase generated declarations and can recover', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-fluent-v26-watch-'));
  const input = path.join(root, 'messages');
  const output = path.join(root, 'fluent.d.ts');
  fs.mkdirSync(input);
  fs.writeFileSync(path.join(input, 'en.ftl'), 'greeting = Hello\n');
  writeTypeDeclarations(input, output);
  const original = fs.readFileSync(output, 'utf8');
  const errors = [];
  const stop = watchCatalogs(input, output, {
    unref: true,
    intervalMs: 10,
    onError: (error) => errors.push(error),
  });

  try {
    fs.rmSync(input, { recursive: true, force: true });
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(fs.readFileSync(output, 'utf8'), original);
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /directory is missing or unreadable/);

    fs.mkdirSync(input);
    fs.writeFileSync(path.join(input, 'en.ftl'), 'restored = Back online\n');
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.match(fs.readFileSync(output, 'utf8'), /restored/);
    assert.equal(errors.length, 1);
  } finally {
    stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('V26-05 pathnames and basePath reject URL delimiters, traversal and encoded separators', () => {
  const invalid = [
    '/about?tab=1',
    '/about#section',
    '/about\\admin',
    '/../admin',
    '/%2e%2e/admin',
    '/foo//bar',
    '/foo%2Fbar',
    '/foo%5Cbar',
    '/foo%00bar',
    '/foo%',
  ];
  for (const external of invalid) {
    assert.throws(
      () => validatePathnames(['en'], { '/about': external }),
      /Pathnames must be internal absolute paths/,
      'expected ' + JSON.stringify(external) + ' to be rejected'
    );
  }
  assert.throws(
    () => validatePathnames(['en'], { '/../about': '/about' }),
    /Pathnames must be internal absolute paths/
  );
  assert.throws(() => validatePathnames(['en'], null), /Pathnames must be a plain object/);
  assert.throws(
    () => validateRouteEnvironment(['en'], undefined, '/app/../private'),
    /basePath/
  );
  assert.doesNotThrow(() =>
    validatePathnames(['en', 'ru'], {
      '/docs/[id]': { en: '/docs/[id]', ru: '/dokumenty/[id]' },
    })
  );
});

test('V26-06 URL objects cannot smuggle a foreign host through pathname or auth', () => {
  const config = { locales: ['en'], defaultLocale: 'en', localePrefix: 'always' };
  const pathnameHref = resolveLocalizedPathname({
    href: { protocol: 'https:', hostname: 'example.com', pathname: '@evil.example' },
    locale: 'en',
  }, config);
  assert.equal(new URL(pathnameHref).origin, 'https://example.com');
  assert.equal(new URL(pathnameHref).pathname, '/@evil.example');

  const authHref = resolveLocalizedPathname({
    href: {
      protocol: 'https:',
      hostname: 'example.com',
      auth: 'user#@evil.example',
      pathname: '/docs',
    },
    locale: 'en',
  }, config);
  assert.equal(new URL(authHref).origin, 'https://example.com');
  assert.equal(new URL(authHref).hostname, 'example.com');

  assert.throws(
    () => resolveLocalizedPathname({
      href: { protocol: 'https:', hostname: 'example.com', pathname: '//evil.example' },
      locale: 'en',
    }, config),
    /URL object pathname/
  );
  assert.throws(
    () => resolveLocalizedPathname({
      href: { protocol: 'https:', hostname: 'example.com', pathname: '/%2e%2e/evil.example' },
      locale: 'en',
    }, config),
    /traversal or encoded separators/
  );
  assert.throws(
    () => resolveLocalizedPathname({
      href: { protocol: 'https:', hostname: 'example.com', port: 65536, pathname: '/docs' },
      locale: 'en',
    }, config),
    /port/
  );
});

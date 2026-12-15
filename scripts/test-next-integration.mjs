import { cp, mkdir, rm, symlink, unlink, rename, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { cleanNpmEnv, inheritedNpmConfigKeys } from './npm-env.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixture = join(root, 'test', 'fixtures', 'next-app');
const target = join(root, `.next-integration-${process.pid}`);
const browserMode = process.argv.includes('--browser') || process.env.NEXT_FLUENT_BROWSER === '1';
let linked = false;

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function checkBrowser(base) {
  const npmEntry = process.env.npm_execpath;
  if (!npmEntry) throw new Error('Browser integration requires an npm script.');
  const npxCli = join(dirname(npmEntry), 'npx-cli.js');
  const session = `-s=next-fluent-${process.pid}`;
  const run = (...args) => {
    const result = spawnSync(process.execPath, [
      npxCli, '--yes', '--package', '@playwright/cli@0.1.21',
      'playwright-cli', session, ...args,
    ], { cwd: target, encoding: 'utf8', timeout: 45000 });
    if (result.error) throw result.error;
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    if (result.status !== 0) throw new Error(`Playwright CLI failed: ${args.join(' ')}\n${output}`);
    return output;
  };
  try {
    run('open', `${base}/ru`);
    const snapshot = run('snapshot');
    const link = /link "Switch to English" \[ref=([^\]]+)\]/.exec(snapshot);
    if (!snapshot.includes('heading "Привет') || !snapshot.includes('paragraph') || !link) {
      throw new Error(`Browser did not hydrate the Russian page correctly.\n${snapshot}`);
    }
    const beforeErrors = run('console', 'error').split('\n').filter((line) =>
      line.startsWith('[ERROR]') && !line.includes('/favicon.ico')
    );
    if (beforeErrors.length) throw new Error(`Browser errors before navigation:\n${beforeErrors.join('\n')}`);
    run('click', link[1]);
    const after = run('snapshot');
    const afterErrors = run('console', 'error').split('\n').filter((line) =>
      line.startsWith('[ERROR]') && !line.includes('/favicon.ico')
    );
    // The console text is part of every failure here: the snapshot alone shows
    // where the browser ended up, but not why.
    const consoleReport = `Console errors (${afterErrors.length}):\n${afterErrors.join('\n') || '(none)'}`;
    if (!after.includes('Page URL:') || !after.includes('/about-us') || !after.includes('About route')) {
      throw new Error(`Browser locale switch failed.\n${after}\n${consoleReport}`);
    }
    if (!run('cookie-get', 'NEXT_LOCALE').includes('NEXT_LOCALE=en')) {
      throw new Error(`Browser locale switch did not update the cookie.\n${consoleReport}`);
    }
    if (afterErrors.length) throw new Error(`Browser errors after navigation:\n${afterErrors.join('\n')}`);
    console.log('[next-fluent] Browser hydration and locale switch checks passed.');
  } finally {
    try { run('close'); } catch { /* Preserve the original check error. */ }
  }
}

/**
 * Explicit server subpaths must remain unavailable to Client Components.
 * The root export is browser-safe by design, but consumers can also import
 * `@rustokrs/next-fluent/server` and `@rustokrs/next-fluent/server-provider` directly. Exercise
 * those subpaths through the actual Next compiler instead of relying on the
 * export-map type test: the dependency graph must be rejected before shipping
 * a client bundle that contains request APIs or async Server Components.
 */
async function checkServerClientBoundary(nextCli) {
  const clientFile = join(target, 'app', '[locale]', 'client.tsx');
  const original = readFileSync(clientFile, 'utf8');
  const cases = [
    {
      specifier: '@rustokrs/next-fluent/factory',
      source: [
        "'use client';",
        "import { createI18n } from '@rustokrs/next-fluent/factory';",
        'export default function ClientMessage() { return <p>{String(createI18n)}</p>; }',
      ].join('\n'),
    },
    {
      specifier: '@rustokrs/next-fluent/middleware',
      source: [
        "'use client';",
        "import { createI18nMiddleware } from '@rustokrs/next-fluent/middleware';",
        'export default function ClientMessage() { return <p>{String(createI18nMiddleware)}</p>; }',
      ].join('\n'),
    },
    {
      specifier: '@rustokrs/next-fluent/server',
      source: [
        "'use client';",
        "import { getLocale } from '@rustokrs/next-fluent/server';",
        'export default function ClientMessage() { return <p>{String(getLocale)}</p>; }',
      ].join('\n'),
    },
    {
      specifier: '@rustokrs/next-fluent/server-provider',
      source: [
        "'use client';",
        "import { FluentServerProvider } from '@rustokrs/next-fluent/server-provider';",
        'export default function ClientMessage() { return <FluentServerProvider><p>Client</p></FluentServerProvider>; }',
      ].join('\n'),
    },
  ];

  try {
    for (const item of cases) {
      await writeFile(clientFile, item.source);
      await rm(join(target, '.next'), { recursive: true, force: true });
      const result = spawnSync(process.execPath, [nextCli, 'build'], {
        cwd: target,
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
        env: cleanNpmEnv({ NEXT_TELEMETRY_DISABLED: '1' }),
      });
      if (result.error) throw result.error;
      const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
      if (result.status === 0) {
        throw new Error(
          `Client boundary regression: importing ${item.specifier} from a Client Component unexpectedly built successfully.`
        );
      }
      if (!/(next\/headers|Server Component|server-only|Client Component|async.*client)/i.test(output)) {
        throw new Error(
          `The ${item.specifier} negative build failed for an unrelated reason.\n${output.slice(-6000)}`
        );
      }
      console.log(`[next-fluent] Client import rejected for ${item.specifier}.`);
    }
  } finally {
    await writeFile(clientFile, original);
  }
}

/**
 * Static rendering is a headline requirement: with `setRequestLocale` in every
 * page and layout, the localized routes must be prerendered at build time.
 * The route table is decorative, so read the prerender manifest instead.
 */
function checkPrerenderedRoutes(target) {
  const manifestPath = join(target, '.next', 'prerender-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const routes = Object.keys(manifest.routes ?? {});
  const expected = ['/en', '/ru', '/en/about', '/ru/about'];
  const missing = expected.filter((route) => !routes.includes(route));
  if (missing.length > 0) {
    throw new Error(
      `Static rendering regression: ${missing.join(', ')} were not prerendered. Prerendered routes: ${routes.join(', ') || '<none>'}`
    );
  }
  if (routes.some((route) => route.endsWith('/live'))) {
    throw new Error('The intentionally dynamic /live route was prerendered.');
  }
  console.log(`[next-fluent] Static rendering verified for: ${expected.join(', ')}`);
}

/**
 * The locale-detection branch of `getLocale()`, in the only environment where it
 * can run. Every other fixture route pins the locale in `[locale]/layout.tsx`,
 * so `getLocale()` returns the stored locale and the detection code — the
 * forwarded header, the cookie, `accept-language`, the default — is never
 * entered. Node tests cannot enter it either: `next/headers` does not resolve
 * outside a request, and the helper swallows that as "no request".
 *
 * `/probe` has its own root layout without `setRequestLocale`, and the
 * middleware matcher skips it, so each row below is the server helper's own
 * decision. The row order *is* the precedence: header, then cookie, then
 * `accept-language`, then the configured default.
 */
async function checkLocaleDetection(base, output) {
  const cases = [
    {
      label: 'no signal at all',
      headers: {},
      locale: 'en',
      hello: 'Hello Next Fluent',
    },
    {
      label: 'mutating the locale allow-list cannot admit an unsupported request header',
      headers: { 'x-probe-mutable-locales': '1', 'x-next-locale': 'fr' },
      locale: 'en',
      hello: 'Hello Next Fluent',
    },
    {
      label: 'mutating the cookie-name list cannot enable an unconfigured cookie',
      headers: { 'x-probe-mutable-cookie-names': '1', cookie: 'NEXT_LOCALE=ru' },
      locale: 'en',
      hello: 'Hello Next Fluent',
    },
    {
      label: 'mutating the header name cannot change the selected request header',
      headers: {
        'x-probe-mutable-header-name': '1',
        'x-probe-original-locale': 'ru',
        'x-next-locale': 'fr',
      },
      locale: 'ru',
      hello: 'Привет Next Fluent',
    },
    {
      label: 'accept-language',
      headers: { 'accept-language': 'ru-RU,ru;q=0.9' },
      locale: 'ru',
      hello: 'Привет Next Fluent',
    },
    {
      label: 'cookie beats accept-language',
      headers: { cookie: 'NEXT_LOCALE=ru', 'accept-language': 'en-US,en;q=0.9' },
      locale: 'ru',
      hello: 'Привет Next Fluent',
    },
    {
      label: 'an unsupported cookie falls through to accept-language',
      headers: { cookie: 'NEXT_LOCALE=de', 'accept-language': 'ru' },
      locale: 'ru',
      hello: 'Привет Next Fluent',
    },
    {
      label: 'an unsupported cookie with no header falls back to the default',
      headers: { cookie: 'NEXT_LOCALE=de' },
      locale: 'en',
      hello: 'Hello Next Fluent',
    },
    {
      label: 'the forwarded header beats the cookie',
      headers: { 'x-next-locale': 'ru', cookie: 'NEXT_LOCALE=en' },
      locale: 'ru',
      hello: 'Привет Next Fluent',
    },
    {
      label: 'an unsupported header falls through to the cookie',
      headers: { 'x-next-locale': 'de', cookie: 'NEXT_LOCALE=ru' },
      locale: 'ru',
      hello: 'Привет Next Fluent',
    },
  ];

  for (const { label, headers, locale, hello } of cases) {
    const response = await fetch(`${base}/probe`, { redirect: 'manual', headers });
    // Fluent isolates a variable reference with U+2068/U+2069 by default; the
    // catalog text itself is plain, so the marks are removed before comparing.
    const html = (await response.text()).replace(/[\u2068\u2069]/g, '');
    if (response.status !== 200) {
      throw new Error(`Locale detection: ${label} returned ${response.status}.\n${output}`);
    }
    // The synchronous helpers only carry the configured instant if the config
    // reached the request store, and the formatter only formats in UTC if the
    // configured zone did. Outside a request scope there is no store to write
    // to, which is why this can only be checked here.
    const localeConfig = locale === 'ru'
      ? {
          now: '2024-02-01T00:00:00.000Z',
          timeZone: 'Europe/Moscow',
          formats: 'price,ruProbe',
          configMarker: 'ru-config',
        }
      : {
          now: '2024-01-01T00:00:00.000Z',
          timeZone: 'UTC',
          formats: 'enProbe,price',
          configMarker: 'en-config',
        };
    const expected = [
      `data-probe-locale="${locale}"`,
      `data-probe-now="${localeConfig.now}"`,
      `data-probe-timezone="${localeConfig.timeZone}"`,
      `data-probe-formats="${localeConfig.formats}"`,
      `data-probe-config-marker="${localeConfig.configMarker}"`,
      `data-probe-hello="${hello}"`,
    ];
    for (const marker of expected) {
      if (!html.includes(marker)) {
        throw new Error(
          `Locale detection: ${label} rendered without ${marker}.\n${html.slice(0, 800)}\n${output}`
        );
      }
    }
  }


  // A request-config result may resolve the requested tag to a different
  // effective locale. Its snapshot must not seed the active request's
  // time-zone/clock side channels.
  const instanceProbe = await fetch(`${base}/probe/override`, {
    headers: { 'x-probe-resolved-locale': 'instances', 'x-instance-a': 'en', 'x-instance-b': 'ru' },
  });
  const instanceHtml = await instanceProbe.text();
  if (instanceProbe.status !== 200 || ![
    'data-instance-a="A-en"', 'data-instance-b="B-ru"',
    'data-instance-a-locale="en"', 'data-instance-b-locale="ru"',
    'data-instance-global-before="unset"', 'data-instance-pinned="en"',
  ].every(marker => instanceHtml.includes(marker))) {
    const observedAttributes = [...instanceHtml.matchAll(/\bdata-[\w-]+="[^"]*"/g)]
      .map(([attribute]) => attribute);
    throw new Error(
      `Instance isolation probe failed (${instanceProbe.status}).\n` +
      `Observed data attributes: ${observedAttributes.join(', ') || '(none)'}\n` +
      `HTML tail: ${instanceHtml.slice(-4000)}\n${output}`
    );
  }

  const snapshotProbe = await fetch(`${base}/probe/override`, {
    redirect: 'manual',
    headers: { 'x-probe-resolved-locale': 'snapshot' },
  });
  const snapshotHtml = await snapshotProbe.text();
  const systemTimeZone = (() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
    catch { return 'UTC'; }
  })();
  const snapshotMarkers = [
    'data-probe-resolved-locale="fr"',
    'data-probe-snapshot-timezone="Pacific/Kiritimati"',
    'data-probe-snapshot-now="2001-02-03T04:05:06.000Z"',
    `data-probe-request-timezone="${systemTimeZone}"`,
  ];
  if (snapshotProbe.status !== 200 || snapshotMarkers.some((marker) => !snapshotHtml.includes(marker)) ||
      snapshotHtml.includes('data-probe-request-now="2001-02-03T04:05:06.000Z"')) {
    throw new Error(`Resolved-locale snapshot leaked into the active request store.\n${snapshotHtml.slice(0, 1000)}\n${output}`);
  }

  // Formatter and translator helpers must not borrow the active locale's
  // ambient defaults when the request config resolves to another locale.
  const formatterProbe = await fetch(`${base}/probe/override`, {
    redirect: 'manual',
    headers: { 'x-probe-resolved-locale': 'formatter' },
  });
  const formatterHtml = await formatterProbe.text();
  const formatterMarkers = [
    'data-probe-formatter-locale="fr"',
    `data-probe-formatter-timezone="${systemTimeZone}"`,
    'data-probe-request-timezone="Europe/London"',
    'data-probe-request-now="2001-02-03T04:05:06.000Z"',
  ];
  if (formatterProbe.status !== 200 || formatterMarkers.some((marker) => !formatterHtml.includes(marker)) ||
      formatterHtml.includes('data-probe-translation="Bonjour Active English"')) {
    throw new Error(`Resolved-locale formatter/translator borrowed active-locale defaults.\n${formatterHtml.slice(0, 1000)}\n${output}`);
  }

  const providerProbe = await fetch(`${base}/probe/override`, {
    redirect: 'manual',
    headers: { 'x-probe-resolved-locale': 'provider-defaults' },
  });
  const providerHtml = await providerProbe.text();
  const providerMarkers = [
    'data-provider-default="Ambient"',
    'data-provider-format="USD"',
    'data-provider-isolating="false"',
    'data-provider-strict="true"',
    'data-provider-translation="Hello Ambient"',
    'data-provider-side-isolated="true"',
  ];
  if (providerProbe.status !== 200 || providerMarkers.some((marker) => !providerHtml.includes(marker))) {
    const observedAttributes = [...providerHtml.matchAll(/\bdata-[\w-]+="[^"]*"/g)]
      .map(([attribute]) => attribute);
    throw new Error(
      `Provider snapshot disagrees with server request defaults.\n` +
      `Observed data attributes: ${observedAttributes.join(', ') || '(none)'}\n${output}`
    );
  }

  const changeProbe = await fetch(`${base}/probe/override`, {
    redirect: 'manual',
    headers: { 'x-probe-resolved-locale': 'locale-change' },
  });
  const changeHtml = await changeProbe.text();
  const changeMarkers = [
    'data-probe-before="UTC"',
    'data-probe-alias="UTC"',
    'data-probe-after="Europe/Moscow"',
    'data-probe-now="2024-02-01T00:00:00.000Z"',
    'data-probe-marker="ru-config"',
    'data-probe-formats="price,ruProbe"',
  ];
  if (changeProbe.status !== 200 || changeMarkers.some((marker) => !changeHtml.includes(marker))) {
    throw new Error(`Locale change retained stale request defaults.\n${changeHtml.slice(0, 1000)}\n${output}`);
  }

  const abaProbe = await fetch(`${base}/probe/override`, {
    redirect: 'manual',
    headers: { 'x-probe-resolved-locale': 'locale-aba' },
  });
  const abaHtml = await abaProbe.text();
  if (abaProbe.status !== 200 || !abaHtml.includes('data-aba-alias="true"') ||
      !abaHtml.includes('data-aba-fresh="true"')) {
    throw new Error(`Locale ABA reused a previous request-config generation.\n${abaHtml.slice(0, 1000)}\n${output}`);
  }

  const cacheProbe = await fetch(`${base}/probe`, {
    redirect: 'manual',
    headers: { 'accept-language': 'ru', 'x-probe-cache-mutation': '1' },
  });
  const cacheHtml = (await cacheProbe.text()).replace(/[\u2068\u2069]/g, '');
  const cacheMarkers = [
    'data-probe-cache-before="Привет Next Fluent"',
    'data-probe-cache-after-mutation="Привет Next Fluent"',
    'data-probe-cache-after-clear="Привет Next Fluent"',
    'data-probe-explicit-cache-before="Explicit Original"',
    'data-probe-explicit-cache-after-mutation="Explicit Updated"',
    'data-probe-explicit-cache-after-clear="Explicit Cleared"',
  ];
  if (cacheProbe.status !== 200 || cacheMarkers.some((marker) => !cacheHtml.includes(marker))) {
    throw new Error(`Request snapshots leaked catalog mutations or the explicit bundle cache returned stale content.\n${cacheHtml.slice(0, 1200)}\n${output}`);
  }

  const fallbackFunctionProbe = await fetch(`${base}/probe`, {
    redirect: 'manual',
    headers: { 'accept-language': 'ru', 'x-probe-fallback-function': '1' },
  });
  const fallbackFunctionHtml = (await fallbackFunctionProbe.text()).replace(/[\u2068\u2069]/g, '');
  if (fallbackFunctionProbe.status !== 200 ||
      !fallbackFunctionHtml.includes('data-probe-fallback-function-before="first"') ||
      !fallbackFunctionHtml.includes('data-probe-fallback-function-after="first"') ||
      !fallbackFunctionHtml.includes('data-probe-fallback-function-frozen="false"') ||
      !fallbackFunctionHtml.includes('data-probe-fallback-function-snapshot-after-mutation="second"')) {
    const markers = Object.fromEntries(
      [...fallbackFunctionHtml.matchAll(/data-probe-fallback-function-([a-z-]+)="([^"]*)"/g)]
        .map(([, key, value]) => [key, value])
    );
    throw new Error(`Public function snapshot mutation leaked into the fallback bundle or the snapshot was not independently mutable: ${JSON.stringify(markers)}.\n${output}`);
  }

  // A format-only consumer must negotiate the request locale before loading
  // its catalog, even if no translation or provider was requested yet.
  const formatsFirst = await fetch(`${base}/probe`, {
    redirect: 'manual',
    headers: { 'accept-language': 'ru', 'x-probe-formats-first': '1' },
  });
  const formatsHtml = await formatsFirst.text();
  if (formatsFirst.status !== 200 || !formatsHtml.includes('data-probe-formats-first="price,ruProbe"')) {
    throw new Error(`getFormats() loaded the wrong locale before translation: ${formatsFirst.status}\n${formatsHtml.slice(0, 1000)}`);
  }

  // Two requests in flight at once must not share the memoized store: one asks
  // for Russian, the other for English, and both render their own catalog.
  const [ru, en] = await Promise.all(
    [
      { headers: { 'accept-language': 'ru' }, marker: 'data-probe-locale="ru"' },
      { headers: { 'accept-language': 'en' }, marker: 'data-probe-locale="en"' },
    ].map(async ({ headers, marker }) => {
      const response = await fetch(`${base}/probe`, { redirect: 'manual', headers });
      return { html: await response.text(), marker };
    })
  );
  for (const { html, marker } of [ru, en]) {
    if (!html.includes(marker)) {
      throw new Error(
        `Concurrent locale detection leaked between requests (no ${marker}).\n${html.slice(0, 400)}\n${output}`
      );
    }
  }
  console.log('[next-fluent] Server-side locale detection verified against live requests.');
}

async function checkRuntime(nextCli) {
  const port = await availablePort();
  const base = `http://localhost:${port}`;
  const child = spawn(process.execPath, [nextCli, 'start', '--hostname', 'localhost', '--port', String(port)], {
    cwd: target,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: cleanNpmEnv({ NEXT_TELEMETRY_DISABLED: '1', NEXT_FLUENT_DEBUG: '1' }),
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk) => { output += chunk.toString(); });
  try {
    const deadline = Date.now() + 30000;
    let home;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`Next server exited early.\n${output}`);
      try {
        home = await fetch(base, { redirect: 'manual', signal: AbortSignal.timeout(2000) });
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    if (!home) throw new Error(`Next server did not start.\n${output}`);
    const homeHtml = await home.text();
    if (home.status !== 200 || homeHtml.split('Next Fluent').length < 3 || homeHtml.split('Hello').length < 3) {
      throw new Error(`Default locale root failed (${home.status}, location: ${home.headers.get('location')}).\n${output}`);
    }
    const russian = await fetch(`${base}/ru`, { redirect: 'manual' });
    const russianHtml = await russian.text();
    if (russian.status !== 200 || russianHtml.split('Привет').length < 3 ||
        !russianHtml.includes('data-server-locale="ru"')) {
      throw new Error(`Russian RSC/client locale mismatch (${russian.status}).\n${russianHtml.slice(0, 1500)}\n${output}`);
    }
    // The middleware must still forward the resolved locale to the app, and the
    // request scope must reach the page (V4-16).
    const live = await fetch(`${base}/ru/live`, { redirect: 'manual' });
    const liveHtml = await live.text();
    if (live.status !== 200 || !liveHtml.includes('data-header-locale="ru"') ||
        !liveHtml.includes('data-scope-locale="ru"')) {
      throw new Error(`Locale request header or request scope was not forwarded (${live.status}).\n${liveHtml.slice(0, 500)}\n${output}`);
    }
    // A snapshot for another locale is a side-channel query: it reports that
    // locale but must not replace the request's own (V6-07).
    if (!liveHtml.includes('data-snapshot-locale="en"') ||
        !liveHtml.includes('data-scope-locale-after-snapshot="ru"') ||
        !liveHtml.includes('data-own-snapshot-timezone="Europe/Moscow"') ||
        !liveHtml.includes('data-own-snapshot-now="2024-02-01T00:00:00.000Z"') ||
        !liveHtml.includes('data-scope-now-after-mutation="2024-02-01T00:00:00.000Z"') ||
        !liveHtml.includes('data-scope-timezone-after-snapshot="Europe/Moscow"') ||
        !liveHtml.includes('data-scope-now-after-snapshot="2024-02-01T00:00:00.000Z"') ||
        liveHtml.includes('data-side-snapshot-timezone="Europe/Moscow"') ||
        liveHtml.includes('data-side-snapshot-now="2024-02-01T00:00:00.000Z"') ||
        liveHtml.includes('data-side-formatter-timezone="Europe/Moscow"') ||
        !liveHtml.includes('data-side-formatter-price="1,234.5"')) {
      const observedAttributes = [...liveHtml.matchAll(/\bdata-[\w-]+="[^"]*"/g)]
        .map(([attribute]) => attribute);
      throw new Error(
        `A snapshot for another locale changed the active request state (${live.status}).\n` +
        `Observed data attributes: ${observedAttributes.join(', ') || '(none)'}\n${output}`
      );
    }
    // Concurrent requests for different locales: React's request scope is
    // per-request, so neither the memoized store nor the bundle cache of one
    // render may leak into another.
    const concurrentRoutes = [
      { route: '/', locale: 'en', headers: { 'accept-language': 'en' } },
      { route: '/ru', locale: 'ru' },
      { route: '/live', locale: 'en', headers: { 'accept-language': 'en' } },
      { route: '/ru/live', locale: 'ru' },
    ];
    const concurrent = await Promise.all(
      concurrentRoutes.map(async ({ route, locale, headers }) => {
        const response = await fetch(`${base}${route}`, { redirect: 'manual', headers });
        return { route, locale, status: response.status, html: await response.text() };
      })
    );
    for (const { route, locale, status, html } of concurrent) {
      if (status !== 200) {
        throw new Error(`Concurrent request ${route} failed (${status}).\n${output}`);
      }
      const expected = [`lang="${locale}"`];
      if (route.endsWith('/live')) {
        // The dynamic route has no server-locale marker; it proves the request
        // scope, the forwarded header and that a snapshot of another locale
        // does not leak into the request's own locale (V6-07).
        const localeConfig = locale === 'ru'
          ? { timeZone: 'Europe/Moscow', now: '2024-02-01T00:00:00.000Z' }
          : { timeZone: 'UTC', now: '2024-01-01T00:00:00.000Z' };
        expected.push(
          `data-header-locale="${locale}"`,
          `data-scope-locale="${locale}"`,
          `data-scope-locale-after-snapshot="${locale}"`,
          `data-own-snapshot-timezone="${localeConfig.timeZone}"`,
          `data-own-snapshot-now="${localeConfig.now}"`,
          `data-scope-now-after-mutation="${localeConfig.now}"`,
          `data-scope-timezone-after-snapshot="${localeConfig.timeZone}"`,
          `data-scope-now-after-snapshot="${localeConfig.now}"`
        );
      } else {
        expected.push(`data-server-locale="${locale}"`);
      }
      for (const marker of expected) {
        if (!html.includes(marker)) {
          throw new Error(`Concurrent ${route} rendered the wrong locale (no ${marker}).\n${html.slice(0, 500)}\n${output}`);
        }
      }
    }
    console.log('[next-fluent] Concurrent request scopes stayed isolated.');
    await checkLocaleDetection(base, output);
    const localized = await fetch(`${base}/ru/o-nas`, { redirect: 'manual' });
    const localizedHtml = await localized.text();
    if (localized.status !== 200 || !localizedHtml.includes('About route') || !localizedHtml.includes('lang="ru"')) {
      throw new Error(`Localized route failed (${localized.status}).\n${localizedHtml.slice(0, 500)}\n${output}`);
    }
    // hreflang alternates for search engines.
    const link = localized.headers.get('link') ?? '';
    if (!link.includes('hreflang="en"') || !link.includes('hreflang="ru"') || !link.includes('hreflang="x-default"')) {
      throw new Error(`Missing hreflang alternates on the localized route.\n${link}\n${output}`);
    }
    // The document direction is rendered from the locale, so an app adding an
    // RTL locale gets `<html dir>` without keeping a list. Both fixture locales
    // are LTR; the RTL side of the helper is covered by `test/audit-v19`.
    if (!localizedHtml.includes('dir="ltr"')) {
      throw new Error(`Localized route did not render a document direction.\n${localizedHtml.slice(0, 300)}\n${output}`);
    }
    console.log('[next-fluent] Document direction rendered from the locale.');

    // `redirect()` without an explicit locale must resolve against the request
    // locale, not the default one. Both routes call `redirect('/about')`; only
    // `setRequestLocale` tells them apart, and the pathname mapping
    // (`/about` → `/about-us` / `/o-nas`) makes the difference observable.
    // A request scope only exists inside a real Next.js render, so this
    // assertion cannot be made from `node --test`.
    for (const [route, pathname] of [['/go-about', '/about-us'], ['/ru/go-about', '/ru/o-nas']]) {
      const jumped = await fetch(`${base}${route}`, { redirect: 'manual' });
      const location = jumped.headers.get('location');
      if (![302, 303, 307, 308].includes(jumped.status)) {
        throw new Error(`redirect() from ${route} did not redirect (${jumped.status}).\n${output}`);
      }
      if (new URL(location, base).pathname !== pathname) {
        throw new Error(
          `redirect() from ${route} ignored the request locale: expected ${pathname}, got ${location}.\n${output}`
        );
      }
    }
    console.log('[next-fluent] redirect() follows the request locale.');

    // A request that already carries the effective locale must stay cacheable.
    const cached = await fetch(`${base}/ru/o-nas`, {
      redirect: 'manual',
      headers: { cookie: 'NEXT_LOCALE=ru', 'sec-fetch-dest': 'document' },
    });
    if (cached.headers.get('set-cookie')) {
      throw new Error(`Unchanged locale still wrote a cookie.\n${cached.headers.get('set-cookie')}\n${output}`);
    }
    const switched = await fetch(`${base}/en/about-us`, {
      redirect: 'manual',
      headers: { cookie: 'NEXT_LOCALE=ru' },
    });
    if (![307, 308].includes(switched.status) || new URL(switched.headers.get('location'), base).pathname !== '/about-us') {
      throw new Error(`Explicit default locale switch failed (${switched.status}).\n${output}`);
    }
    if (!switched.headers.get('set-cookie')?.includes('NEXT_LOCALE=en')) {
      throw new Error('Explicit locale switch did not update the locale cookie.');
    }
    console.log('[next-fluent] Next runtime routing and RSC checks passed.');
    if (browserMode) checkBrowser(base);
  } finally {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
  }
}

// `NEXT_FLUENT_NEXT_VERSION` installs a different Next major into the throwaway
// app, so the very same fixture can be exercised against Next 16 without the
// repository giving up its own Next 15 install. That matters because the two
// majors differ in ways this fixture touches: `middleware.ts` becomes
// `proxy.ts`, and Turbopack is the default bundler for `next build`.
const nextOverride = process.env.NEXT_FLUENT_NEXT_VERSION;

/** Absolute path of the `next` package the target app will build with. */
function nextRoot() {
  return nextOverride
    ? join(target, 'node_modules', 'next')
    : join(root, 'node_modules', 'next');
}

try {
  await cp(fixture, target, { recursive: true });
  await mkdir(join(target, 'node_modules'), { recursive: true });

  if (nextOverride) {
    const install = spawnSync(
      process.env.npm_execpath ? process.execPath : 'npm',
      process.env.npm_execpath
        ? [process.env.npm_execpath, 'install', '--no-save', '--no-audit', '--no-fund',
           `next@${nextOverride}`, 'react@19', 'react-dom@19']
        : ['install', '--no-save', '--no-audit', '--no-fund',
           `next@${nextOverride}`, 'react@19', 'react-dom@19'],
      { cwd: target, stdio: 'inherit', env: cleanNpmEnv({ NEXT_TELEMETRY_DISABLED: '1' }) }
    );
    if (install.status !== 0) throw new Error(`Installing next@${nextOverride} failed.`);
    // `npm install` reports success in dry-run mode while writing nothing, so a
    // leaked `npm_config_*` turns into an ENOENT deep inside the later build.
    // Name the cause while it is still recognizable. `cleanNpmEnv` already
    // filters those keys out; if one still reaches this point, say which.
    if (!existsSync(join(nextRoot(), 'package.json'))) {
      const leaked = inheritedNpmConfigKeys();
      throw new Error(
        'Installing next@' + nextOverride + ' wrote no node_modules/next. ' +
          (leaked.length > 0
            ? `Inherited npm configuration that npm applies to nested installs: ${leaked.join(', ')}.`
            : 'The install reported success without installing anything.')
      );
    }
  }

  // Linked after any install: npm prunes packages it does not know about, which
  // would silently drop this symlink. Create the scope directory first.
  await mkdir(join(target, 'node_modules', '@rustokrs'), { recursive: true });
  await symlink(root, join(target, 'node_modules', '@rustokrs', 'next-fluent'),
    process.platform === 'win32' ? 'junction' : 'dir');
  linked = true;

  const nextPackage = JSON.parse(readFileSync(join(nextRoot(), 'package.json'), 'utf8'));
  console.log(`[next-fluent] Integration fixture against Next ${nextPackage.version}.`);
  // The CI matrix installs the Next major its job is named after, then runs the
  // fixture against whatever `node_modules/next` turned out to be. Reporting the
  // version is not the same as checking it: if the install did not take effect,
  // a job labelled "Next 16" would exercise Next 15 and still pass, and the
  // peer-range claim this matrix exists to verify would go untested. Turning the
  // printed line into an assertion costs one comparison; `npm_config_dry_run`
  // leaking into a nested install is the failure mode pass 7 already had to fix
  // inside this script.
  const expectedMajor =
    process.env.NEXT_FLUENT_NEXT_MAJOR ??
    // A harness told to install a major can check itself; otherwise only CI
    // knows which major the job is named after.
    (nextOverride ? String(Number.parseInt(nextOverride, 10)) : undefined);
  if (expectedMajor !== undefined) {
    const actualMajor = String(Number.parseInt(nextPackage.version, 10));
    if (actualMajor !== expectedMajor) {
      throw new Error(
        `The fixture was asked to test Next ${expectedMajor} but node_modules/next is ` +
          `${nextPackage.version}. The matrix label would not match what was verified.`
      );
    }
  }
  if (Number.parseInt(nextPackage.version, 10) >= 16) {
    // Next 16 renamed the network-boundary file and runs it on Node, not edge.
    await rename(join(target, 'middleware.ts'), join(target, 'proxy.ts'));
  }
  const nextCli = join(nextRoot(), 'dist', 'bin', 'next');
  const result = spawnSync(process.execPath, [nextCli, 'build'], {
    cwd: target,
    stdio: 'inherit',
    env: cleanNpmEnv({ NEXT_TELEMETRY_DISABLED: '1' }),
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Next integration build failed (${result.status}).`);
  checkPrerenderedRoutes(target);
  await checkRuntime(nextCli);
  if (process.env.NEXT_FLUENT_SERVER_BOUNDARY === '1') {
    await checkServerClientBoundary(nextCli);
  }
} finally {
  const resolvedRoot = realpathSync(root);
  const resolvedTarget = existsSync(target) ? realpathSync(target) : target;
  const isInsideRepo = resolvedTarget.toLowerCase().startsWith((resolvedRoot + sep).toLowerCase());
  if (isInsideRepo) {
    if (linked) await unlink(join(resolvedTarget, 'node_modules', '@rustokrs', 'next-fluent')).catch(() => {});
    await rm(resolvedTarget, { recursive: true, force: true });
  } else {
    console.error(`[next-fluent] Refusing to clean up an unexpected path: ${resolvedTarget}`);
  }
}

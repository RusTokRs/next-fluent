import { headers } from 'next/headers';
import { clearBundleCache } from '@rustokrs/next-fluent';
import {
  getFormatter,
  getFormats,
  getLocale,
  getMessages,
  getNow,
  getRequestConfigSnapshot,
  getRequestStore,
  getTimeZone,
  getTranslations,
} from '@rustokrs/next-fluent/server';

// Nothing here pins the locale, so getLocale() has to resolve it the way an
// app that does not call setRequestLocale does. The route is excluded from
// the middleware matcher (see middleware.ts) so that the decision is the
// server helper's own and not the middleware's forwarded header.
//
// Load the other locale first, then the active one. Its request config must not
// seed shared defaults, time zone, instant or format presets for this request.
export const dynamic = 'force-dynamic';

export default async function Probe() {
  const requestHeaders = await headers();
  let localeFromOptions: string | undefined;
  if (requestHeaders.get('x-probe-mutable-locales') === '1') {
    const locales = ['en', 'ru'];
    const pendingLocale = getLocale({ locales, defaultLocale: 'en' });
    locales.splice(0, locales.length, 'fr');
    localeFromOptions = await pendingLocale;
  } else if (requestHeaders.get('x-probe-mutable-cookie-names') === '1') {
    const cookieNames: string[] = [];
    const pendingLocale = getLocale({ locales: ['en', 'ru'], defaultLocale: 'en', cookieNames });
    cookieNames.push('NEXT_LOCALE');
    localeFromOptions = await pendingLocale;
  } else if (requestHeaders.get('x-probe-mutable-header-name') === '1') {
    const options = { locales: ['en', 'ru'], defaultLocale: 'en', headerName: 'x-probe-original-locale' };
    const pendingLocale = getLocale(options);
    options.headerName = 'x-next-locale';
    localeFromOptions = await pendingLocale;
  }
  const formatsFirst = requestHeaders.get('x-probe-formats-first') === '1' ? await getFormats() : undefined;
  let cacheBefore = '';
  let cacheAfterMutation = '';
  let cacheAfterClear = '';
  let explicitCacheBefore = '';
  let explicitCacheAfterMutation = '';
  let explicitCacheAfterClear = '';
  if (requestHeaders.get('x-probe-cache-mutation') === '1') {
    const snapshot = await getRequestConfigSnapshot(await getLocale());
    const before = await getTranslations();
    cacheBefore = before('hello');
    if (Array.isArray(snapshot.messages)) {
      snapshot.messages[0] = snapshot.messages[0].replace('hello =', 'hello = Updated');
    }
    cacheAfterMutation = (await getTranslations())('hello');
    clearBundleCache();
    if (Array.isArray(snapshot.messages)) {
      snapshot.messages[0] = snapshot.messages[0].replace('Updated', 'Cleared');
    }
    cacheAfterClear = (await getTranslations())('hello');

    // Public request snapshots are isolated from the loader's private catalog.
    // Explicit per-call sources still participate in exact bundle-cache identity.
    const explicitMessages = ['hello = Explicit Original'];
    explicitCacheBefore = (await getTranslations({
      locale: 'ru', messages: explicitMessages, useIsolating: false,
    }))('hello');
    explicitMessages[0] = 'hello = Explicit Updated';
    explicitCacheAfterMutation = (await getTranslations({
      locale: 'ru', messages: explicitMessages, useIsolating: false,
    }))('hello');
    clearBundleCache();
    explicitMessages[0] = 'hello = Explicit Cleared';
    explicitCacheAfterClear = (await getTranslations({
      locale: 'ru', messages: explicitMessages, useIsolating: false,
    }))('hello');
  }
  let fallbackFunctionBefore = '';
  let fallbackFunctionAfter = '';
  let fallbackFunctionSnapshotFrozen = '';
  let fallbackFunctionSnapshotMutation = '';
  if (requestHeaders.get('x-probe-fallback-function') === '1') {
    fallbackFunctionBefore = (await getTranslations({ locale: 'ru-x-cache' }))('computed');
    const fallbackConfig = await getRequestConfigSnapshot('en-x-cache');
    fallbackFunctionSnapshotFrozen = String(Boolean(
      fallbackConfig.functions && Object.isFrozen(fallbackConfig.functions)
    ));
    if (fallbackConfig.functions) {
      const replacementFunction = () => 'second';
      fallbackConfig.functions.MARKER = replacementFunction;
      fallbackFunctionSnapshotMutation = fallbackConfig.functions.MARKER === replacementFunction ? 'second' : 'first';
    }
    fallbackFunctionAfter = (await getTranslations({ locale: 'ru-x-cache' }))('computed');
  }
  const locale = localeFromOptions ?? await getLocale();
  const otherLocale = locale === 'ru' ? 'en' : 'ru';
  await getTranslations({ locale: otherLocale });

  const t = await getTranslations();
  const now = getNow();
  const timeZone = getTimeZone();
  const formatter = await getFormatter();
  const formats = await getFormats();
  const messages = await getMessages();
  const store = getRequestStore();

  return (
    <main
      data-probe-locale={locale}
      data-probe-header={requestHeaders.get('x-next-locale') ?? ''}
      data-probe-cookie={requestHeaders.get('cookie') ?? ''}
      data-probe-accept-language={requestHeaders.get('accept-language') ?? ''}
      data-probe-now={now.toISOString()}
      data-probe-timezone={timeZone}
      data-probe-formatted-date={formatter.dateTime(now)}
      data-probe-formats={formats?.number ? Object.keys(formats.number).sort().join(',') : ''}
      data-probe-formats-first={formatsFirst?.number ? Object.keys(formatsFirst.number).sort().join(',') : ''}
      data-probe-cache-before={cacheBefore}
      data-probe-cache-after-mutation={cacheAfterMutation}
      data-probe-cache-after-clear={cacheAfterClear}
      data-probe-explicit-cache-before={explicitCacheBefore}
      data-probe-explicit-cache-after-mutation={explicitCacheAfterMutation}
      data-probe-explicit-cache-after-clear={explicitCacheAfterClear}
      data-probe-fallback-function-before={fallbackFunctionBefore}
      data-probe-fallback-function-after={fallbackFunctionAfter}
      data-probe-fallback-function-frozen={fallbackFunctionSnapshotFrozen}
      data-probe-fallback-function-snapshot-after-mutation={fallbackFunctionSnapshotMutation}
      data-probe-config-marker={String(store.defaultTranslationValues?.configMarker ?? '')}
      data-probe-price={formatter.number(1234.5, 'price')}
      data-probe-messages={Array.isArray(messages) ? 'array' : typeof messages === 'string' ? String(messages.length) : 'json'}
      data-probe-hello={t('hello')}
    >
      probe
    </main>
  );
}

import { headers } from 'next/headers';
import { clearBundleCache } from 'next-fluent';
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
  setRequestLocale,
} from 'next-fluent/server';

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
  const resolvedLocaleProbe = requestHeaders.get('x-probe-resolved-locale');
  if (resolvedLocaleProbe === 'snapshot') {
    setRequestLocale('en-x-snap', ['en-x-snap']);
    const snapshot = await getRequestConfigSnapshot('en-x-snap');
    return (
      <main
        data-probe-resolved-locale={snapshot.locale}
        data-probe-snapshot-timezone={snapshot.timeZone}
        data-probe-snapshot-now={snapshot.now.toISOString()}
        data-probe-request-timezone={getTimeZone()}
        data-probe-request-now={getNow().toISOString()}
      >
        locale snapshot isolation
      </main>
    );
  }
  if (resolvedLocaleProbe === 'formatter') {
    setRequestLocale('en-x-fmt', ['en-x-fmt']);
    const store = getRequestStore();
    store.timeZone = 'Europe/London';
    store.now = new Date('2001-02-03T04:05:06.000Z');
    store.defaultTranslationValues = { appName: 'Active English' };
    const formatter = await getFormatter({ locale: 'en-x-fmt' });
    const translations = await getTranslations({ locale: 'en-x-fmt' });
    return (
      <main
        data-probe-formatter-timezone={formatter.timeZone}
        data-probe-request-timezone={getTimeZone()}
        data-probe-request-now={getNow().toISOString()}
        data-probe-translation={translations('hello')}
      >
        formatter locale isolation
      </main>
    );
  }
  const formatsFirst = requestHeaders.get('x-probe-formats-first') === '1' ? await getFormats() : undefined;
  let cacheBefore = '';
  let cacheAfterMutation = '';
  let cacheAfterClear = '';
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
  }
  let fallbackFunctionBefore = '';
  let fallbackFunctionAfter = '';
  if (requestHeaders.get('x-probe-fallback-function') === '1') {
    fallbackFunctionBefore = (await getTranslations({ locale: 'ru-x-cache' }))('computed');
    const fallbackConfig = await getRequestConfigSnapshot('en-x-cache');
    if (fallbackConfig.functions) {
      fallbackConfig.functions.MARKER = () => 'second';
    }
    fallbackFunctionAfter = (await getTranslations({ locale: 'ru-x-cache' }))('computed');
  }
  const locale = await getLocale();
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
      data-probe-fallback-function-before={fallbackFunctionBefore}
      data-probe-fallback-function-after={fallbackFunctionAfter}
      data-probe-config-marker={String(store.defaultTranslationValues?.configMarker ?? '')}
      data-probe-price={formatter.number(1234.5, 'price')}
      data-probe-messages={Array.isArray(messages) ? 'array' : typeof messages === 'string' ? String(messages.length) : 'json'}
      data-probe-hello={t('hello')}
    >
      probe
    </main>
  );
}

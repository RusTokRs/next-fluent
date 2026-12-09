import { headers } from 'next/headers';
import {
  getFormatter,
  getRequestConfigSnapshot,
  getRequestStore,
  getTimeZone,
  getNow,
  getTranslations,
  setRequestLocale,
} from '@rustokrs/next-fluent/server';

export const dynamic = 'force-dynamic';

export default async function ResolvedLocaleProbe() {
  const requestHeaders = await headers();
  const probe = requestHeaders.get('x-probe-resolved-locale');

  if (probe === 'snapshot') {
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

  if (probe === 'formatter') {
    setRequestLocale('en-x-fmt', ['en-x-fmt']);
    const store = getRequestStore();
    store.timeZone = 'Europe/London';
    store.now = new Date('2001-02-03T04:05:06.000Z');
    store.defaultTranslationValues = { appName: 'Active English' };
    const formatter = await getFormatter({ locale: 'en-x-fmt' });
    const translations = await getTranslations({ locale: 'en-x-fmt' });
    return (
      <main
        data-probe-formatter-locale={formatter.locale}
        data-probe-formatter-timezone={formatter.timeZone}
        data-probe-request-timezone={getTimeZone()}
        data-probe-request-now={getNow().toISOString()}
        data-probe-translation={translations('hello')}
      >
        formatter locale isolation
      </main>
    );
  }

  if (probe === 'locale-change') {
    setRequestLocale('en', ['en', 'ru']);
    await getTranslations();
    const before = getTimeZone();
    // An alias of the same locale must preserve the defaults.
    setRequestLocale('EN', ['en', 'ru']);
    const alias = getTimeZone();
    setRequestLocale('ru', ['en', 'ru']);
    await getTranslations();
    const store = getRequestStore();
    return (
      <main
        data-probe-before={before}
        data-probe-alias={alias}
        data-probe-after={getTimeZone()}
        data-probe-now={getNow().toISOString()}
        data-probe-marker={String(store.defaultTranslationValues?.configMarker)}
        data-probe-formats={Object.keys(store.formats?.number ?? {}).sort().join(',')}
      >
        locale change isolation
      </main>
    );
  }

  return <main data-probe-error="unknown scenario">Unknown probe</main>;
}

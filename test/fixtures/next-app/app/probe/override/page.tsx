import { headers } from 'next/headers';
import { createI18n } from '@rustokrs/next-fluent/factory';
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

  if (probe === 'instances') {
    let stage = 'create runtimes';
    try {
    const a = createI18n({ locales: ['en', 'ru'], defaultLocale: 'en',
      trustedHosts: ['localhost'], headerName: 'x-instance-a',
      loadMessages: (locale) => 'hello = A-' + locale });
    const b = createI18n({ locales: ['en', 'ru'], defaultLocale: 'ru',
      trustedHosts: ['localhost'], headerName: 'x-instance-b',
      loadMessages: (locale) => 'hello = B-' + locale });
    stage = 'load instance translators';
    const [first, second] = await Promise.all([a.getTranslations(), b.getTranslations()]);
    stage = 'read instance locales';
    const aLocale = await a.getLocale();
    const bLocale = await b.getLocale();
    stage = 'read global request store';
    const globalBefore = getRequestStore().locale ?? 'unset';
    stage = 'pin request locale';
    setRequestLocale('en', ['en', 'ru']);
    const pinned = await b.getLocale();
    return <main data-instance-a={first('hello')} data-instance-b={second('hello')}
      data-instance-a-locale={aLocale} data-instance-b-locale={bLocale}
      data-instance-global-before={globalBefore} data-instance-pinned={pinned}>instance isolation</main>;
  
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const digest = typeof error === 'object' && error !== null && 'digest' in error
        ? String(error.digest)
        : '';
      return <main data-instance-error-stage={stage}
        data-instance-error={message} data-instance-error-digest={digest}>instance probe failed</main>;
    }
  }

  if (probe === 'provider-defaults') {
    setRequestLocale('en-x-ctx', ['en-x-ctx']);
    const store = getRequestStore();
    store.defaultTranslationValues = { appName: 'Ambient' };
    store.formats = { number: { price: { style: 'currency', currency: 'USD' } } };
    store.useIsolating = false;
    store.strictNamespace = true;
    const snapshot = await getRequestConfigSnapshot('en-x-ctx');
    const storeLocale = getRequestStore().locale ?? 'unset';
    const storeDefault = getRequestStore().defaultTranslationValues?.appName ?? 'unset';
    const t = await getTranslations();
    const side = await getRequestConfigSnapshot('en-x-fmt');
    return <main data-provider-default={String(snapshot.defaultTranslationValues?.appName)}
      data-provider-format={snapshot.formats?.number?.price?.currency}
      data-provider-isolating={String(snapshot.useIsolating)}
      data-provider-strict={String(snapshot.strictNamespace)}
      data-provider-store-locale={storeLocale}
      data-provider-store-default={String(storeDefault)}
      data-provider-store-timezone={String(getRequestStore().timeZone ?? 'unset')}
      data-provider-store-now={getRequestStore().now?.toISOString() ?? 'unset'}
      data-provider-translation={t('hello')}
      data-provider-side-isolated={String(side.defaultTranslationValues === undefined && side.formats === undefined &&
        side.useIsolating === undefined && side.strictNamespace === undefined)}>provider defaults</main>;
  }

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

  if (probe === 'locale-aba') {
    const locales = ['en-x-aba', 'ru'];
    setRequestLocale('en-x-aba', locales);
    const before = (await getTranslations())('hello');
    setRequestLocale('EN-x-aba', locales);
    const alias = (await getTranslations())('hello');
    setRequestLocale('ru', locales);
    setRequestLocale('en-x-aba', locales);
    const after = (await getTranslations())('hello');
    const expected = 'Revision ' + (getRequestStore().localeRevision ?? 0);
    return <main data-aba-alias={String(before === alias)}
      data-aba-fresh={String(before !== after && after === expected)}>locale ABA isolation</main>;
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

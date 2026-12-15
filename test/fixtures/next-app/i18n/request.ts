import { getRequestStore, setRequestConfig } from '@rustokrs/next-fluent/server';

export default setRequestConfig(({ locale }) => {
  const resolvedLocale = locale ?? 'en';
  const isRussian = resolvedLocale === 'ru';

  if (resolvedLocale === 'en-x-aba') {
    const revision = getRequestStore().localeRevision ?? 0;
    return { locale: resolvedLocale, messages: ['hello = Revision ' + revision] };
  }
  if (resolvedLocale === 'en-x-ctx') {
    return { locale: resolvedLocale, messages: ['hello = Hello { $appName }'] };
  }
  if (resolvedLocale === 'en-x-snap') {
    return {
      locale: 'fr',
      messages: ['hello = French snapshot'],
      timeZone: 'Pacific/Kiritimati',
      now: new Date('2001-02-03T04:05:06.000Z'),
    };
  }
  if (resolvedLocale === 'en-x-fmt') {
    return {
      locale: 'fr',
      messages: ['hello = Bonjour { $appName }'],
    };
  }
  if (resolvedLocale === 'ru-x-cache') {
    return {
      locale: resolvedLocale,
      messages: ['base = Base'],
      fallbackLocale: 'en-x-cache',
    };
  }
  if (resolvedLocale === 'en-x-cache') {
    return {
      locale: resolvedLocale,
      messages: ['computed = { MARKER() }'],
      functions: { MARKER: () => 'first' },
    };
  }

  const isSideQuery = resolvedLocale === 'en-x-side';
  return {
    locale: resolvedLocale,
    messages: [
      isRussian
        ? 'hello = Привет { $appName }'
        : 'hello = Hello { $appName }',
    ],
    defaultTranslationValues: {
      appName: 'Next Fluent',
      configMarker: isRussian ? 'ru-config' : 'en-config',
    },
    timeZone: isSideQuery ? undefined : isRussian ? 'Europe/Moscow' : 'UTC',
    now: isSideQuery
      ? undefined
      : new Date(isRussian ? '2024-02-01T00:00:00.000Z' : '2024-01-01T00:00:00.000Z'),
    // Distinct per-locale preset names make a wrong request-store write visible.
    formats: isSideQuery
      ? undefined
      : {
          number: {
            price: { style: 'currency', currency: isRussian ? 'RUB' : 'EUR' },
            [isRussian ? 'ruProbe' : 'enProbe']: { style: 'decimal' },
          },
        },
  };
});

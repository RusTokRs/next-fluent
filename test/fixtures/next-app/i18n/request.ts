import { setRequestConfig } from 'next-fluent/server';

export default setRequestConfig(({ locale }) => {
  const resolvedLocale = locale ?? 'en';
  const isRussian = resolvedLocale === 'ru';

  return {
    locale: resolvedLocale,
    messages: isRussian
      ? 'hello = Привет { $appName }'
      : 'hello = Hello { $appName }',
    defaultTranslationValues: {
      appName: 'Next Fluent',
      configMarker: isRussian ? 'ru-config' : 'en-config',
    },
    timeZone: isRussian ? 'Europe/Moscow' : 'UTC',
    now: new Date(
      isRussian ? '2024-02-01T00:00:00.000Z' : '2024-01-01T00:00:00.000Z'
    ),
    // Distinct per-locale preset names make a wrong request-store write visible.
    formats: {
      number: {
        price: { style: 'currency', currency: isRussian ? 'RUB' : 'EUR' },
        [isRussian ? 'ruProbe' : 'enProbe']: { style: 'decimal' },
      },
    },
  };
});

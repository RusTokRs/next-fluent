import { defineRouting } from '@rustokrs/next-fluent/routing';

export const routing = defineRouting({
  locales: ['en', 'ru'] as const,
  defaultLocale: 'en',
  // The production integration fixture is served only on this local host.
  trustedHosts: ['localhost', '127.0.0.1', '[::1]'],
  localePrefix: 'as-needed',
  pathnames: {
    '/about': { en: '/about-us', ru: '/o-nas' },
  },
});

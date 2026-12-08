import type {
  Formatter,
  GetTranslationsOptions,
  I18nConfig,
  Navigation,
  RequestConfigParams,
  Translations,
} from './types';
import { createI18nMiddleware } from './middleware';
import { createNavigation } from './navigation';
import {
  forLocale,
  getFormatter as getServerFormatter,
  getLocale,
  getMessages as getServerMessages,
  type ForLocaleOptions,
} from './server';
import { canonicalizeLocale, matchSupportedLocale, validateI18nConfig } from './utils';
import { snapshotRoutingConfig } from './routing';
import type { MessageSource } from './catalog';

/**
 * Options accepted by `I18nRuntime.forLocale()`: everything the server entry
 * takes, minus the instance-scoped request loader the runtime supplies itself.
 */
export type RuntimeForLocaleOptions = Omit<ForLocaleOptions, 'requestConfig'>;

export interface I18nRuntime {
  readonly config: I18nConfig;
  readonly middleware: ReturnType<typeof createI18nMiddleware>;
  readonly getLocale: () => Promise<string>;
  readonly getTranslations: (options?: string | GetTranslationsOptions) => Promise<Translations>;
  readonly forLocale: (
    locale: string,
    options?: string | RuntimeForLocaleOptions
  ) => Promise<Translations>;
  readonly getMessages: (locale?: string) => Promise<MessageSource>;
  readonly getFormatter: (options?: { locale?: string; timeZone?: string }) => Promise<Formatter>;
  readonly getStaticParams: () => { locale: string }[];
  readonly navigation: Navigation;
}

export function createI18n(input: I18nConfig): I18nRuntime {
  const config = snapshotRoutingConfig(input);
  validateI18nConfig(config);

  const middlewareFn = createI18nMiddleware(config);

  const loadMessages = config.loadMessages;
  const defaultLocale = config.defaultLocale;
  // Instance APIs must resolve explicit locales through the same configured
  // allow-list as request negotiation. Otherwise a valid but unsupported tag
  // could still reach an application loader and select an unconfigured file.
  const resolveConfiguredLocale = (locale: unknown): string => {
    const canonical = canonicalizeLocale(typeof locale === 'string' ? locale : undefined);
    if (!canonical) throw new Error('[next-fluent] Invalid request locale.');
    const matched = matchSupportedLocale(canonical, config.locales);
    if (!matched) throw new Error('[next-fluent] Unsupported request locale: ' + canonical);
    return matched;
  };

  const requestConfig = loadMessages
    ? async ({ locale, namespace }: RequestConfigParams) => {
      // Fallback loads enter through this callback too, without going through
      // the public instance methods. Enforce the allow-list at the loader boundary.
      const target = resolveConfiguredLocale(locale === undefined ? defaultLocale : locale);
      const msgs = await loadMessages(target, namespace);
      return {
        locale: target,
        messages: msgs,
      };
    }
    : undefined;

  const serverOptions = {
    locales: config.locales,
    defaultLocale: config.defaultLocale,
    headerName: config.headerName,
    cookieName: config.cookieName,
  };

  const navigationInstance = createNavigation({
    locales: config.locales,
    defaultLocale: config.defaultLocale,
    localePrefix: config.localePrefix,
    pathnames: config.pathnames,
    domains: config.domains,
    basePath: config.basePath,
  });

  return {
    config,
    middleware: middlewareFn,
    navigation: navigationInstance,
    getLocale: () => getLocale(serverOptions),
    getTranslations: async (options?: string | GetTranslationsOptions) => {
      // Snapshot mutable fallback locales before getLocale() yields. Otherwise
      // a caller mutation can change the fallback catalog loaded for this call.
      const snapshot = typeof options === 'object' && options
        ? {
            ...options,
            fallbackLocales: Array.isArray(options.fallbackLocales)
              ? options.fallbackLocales.slice()
              : options.fallbackLocales,
          }
        : options;
      const explicitLocale = typeof snapshot === 'object' && snapshot ? snapshot.locale : undefined;
      const locale = explicitLocale === undefined
        ? await getLocale(serverOptions)
        : resolveConfiguredLocale(explicitLocale);
      return forLocale(locale, typeof snapshot === 'string'
        ? { namespace: snapshot, requestConfig }
        : { ...snapshot, requestConfig });
    },
    forLocale: (
      locale: string,
      options?: string | RuntimeForLocaleOptions
    ) => {
      const targetLocale = resolveConfiguredLocale(locale);
      return forLocale(targetLocale, typeof options === 'string'
        ? { namespace: options, requestConfig }
        : { ...options, requestConfig });
    },
    getMessages: async (locale?: string) => {
      const targetLocale = locale === undefined
        ? await getLocale(serverOptions)
        : resolveConfiguredLocale(locale);
      if (loadMessages) {
        return loadMessages(targetLocale);
      }
      // Fall back to the global request config so this never silently returns
      // an empty catalog for apps configured via `setRequestConfig`.
      return getServerMessages(targetLocale);
    },
    getFormatter: async (options?: { locale?: string; timeZone?: string }) => {
      const locale = options?.locale === undefined
        ? await getLocale(serverOptions)
        : resolveConfiguredLocale(options.locale);
      // Respect the request configuration: a formatter that ignores the
      // configured `timeZone` renders server-local wall-clock times.
      return getServerFormatter({ locale, timeZone: options?.timeZone });
    },
    getStaticParams: () => {
      return config.locales.map((locale) => ({ locale }));
    },
  };
}

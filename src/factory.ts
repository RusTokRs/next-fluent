import type {
  Formatter,
  GetTranslationsOptions,
  I18nConfig,
  Navigation,
  RequestConfigParams,
  Translations,
} from './types';
import { createI18nMiddleware } from './middleware';
import { createNavigationWithLocale } from './navigation';
import { cache } from 'react';
import { getRequestStore } from './request-store';
import { createFormatter } from './formatter';
import {
  forLocale,
  getFormatter as getServerFormatter,
  getInstanceLocale,
  getInstanceMessages,
  getMessages as getServerMessages,
  type ForLocaleOptions,
} from './server';
import { canonicalizeLocale, matchSupportedLocale, validateI18nConfig } from './utils';
import { snapshotRoutingConfig } from './routing';
import type { MessageSource } from './catalog';
import { snapshotTranslationOptions } from './translation-options';
import { automaticCatalogFallbacks } from './catalog-fallbacks';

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

function systemTimeZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone; }
  catch { return 'UTC'; }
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

  const toForLocaleOptions = (
    locale: string,
    options?: string | (RuntimeForLocaleOptions & Pick<GetTranslationsOptions, 'locale'>)
  ): ForLocaleOptions => {
    let base: ForLocaleOptions;
    if (typeof options === 'string') {
      base = { namespace: options };
    } else {
      const { locale: _locale, ...rest } = options ?? {};
      void _locale;
      base = rest;
    }

    if (base.fallbackLocale === undefined) {
      if (base.fallbackMessages !== undefined) {
        base.fallbackLocale = defaultLocale;
      } else if (loadMessages !== undefined && base.fallbackLocales === undefined) {
        const [first, ...rest] = automaticCatalogFallbacks(locale, config.locales, defaultLocale);
        base.fallbackLocale = first;
        base.fallbackLocales = rest;
      }
    }
    return { ...base, requestConfig };
  };

  const serverOptions = {
    locales: config.locales,
    defaultLocale: config.defaultLocale,
    headerName: config.headerName,
    cookieName: config.cookieName,
  };

  // React cache keeps the automatically detected locale scoped to this
  // particular runtime and render, not the shared application request store.
  const instanceStore = cache((): { locale?: string; revision?: number } => ({}));
  const resolveLocale = async (): Promise<string> => {
    const locale = await getInstanceLocale(serverOptions);
    const local = instanceStore();
    local.locale = locale;
    local.revision = getRequestStore().localeRevision ?? 0;
    return locale;
  };
  const navigationInstance = createNavigationWithLocale({
    locales: config.locales,
    defaultLocale: config.defaultLocale,
    localePrefix: config.localePrefix,
    pathnames: config.pathnames,
    domains: config.domains,
    basePath: config.basePath,
  }, () => {
    const request = getRequestStore();
    if (request.localeExplicit) return request.locale;
    const local = instanceStore();
    return local.revision === (request.localeRevision ?? 0) ? local.locale : undefined;
  });

  return {
    config,
    middleware: middlewareFn,
    navigation: navigationInstance,
    getLocale: resolveLocale,
    getTranslations: async (options?: string | GetTranslationsOptions) => {
      // Snapshot all caller-owned translation data before getLocale() yields.
      // Otherwise mutation can change the catalog or defaults for this call.
      const snapshot = typeof options === 'object' && options
        ? snapshotTranslationOptions(options)
        : options;
      const explicitLocale = typeof snapshot === 'object' && snapshot ? snapshot.locale : undefined;
      const locale = explicitLocale === undefined
        ? await resolveLocale()
        : resolveConfiguredLocale(explicitLocale);
      return forLocale(locale, toForLocaleOptions(locale, snapshot));
    },
    forLocale: (
      locale: string,
      options?: string | RuntimeForLocaleOptions
    ) => {
      const targetLocale = resolveConfiguredLocale(locale);
      return forLocale(targetLocale, toForLocaleOptions(targetLocale, options));
    },
    getMessages: async (locale?: string) => {
      const targetLocale = locale === undefined
        ? await resolveLocale()
        : resolveConfiguredLocale(locale);
      if (requestConfig) return getInstanceMessages(targetLocale, requestConfig);
      // Fall back to the global request config so this never silently returns
      // an empty catalog for apps configured via `setRequestConfig`.
      return getServerMessages(targetLocale);
    },
    getFormatter: async (options?: { locale?: string; timeZone?: string }) => {
      // Capture caller-owned values before request locale detection yields.
      const requestedLocale = options?.locale;
      const requestedTimeZone = options?.timeZone;
      const locale = requestedLocale === undefined
        ? await resolveLocale()
        : resolveConfiguredLocale(requestedLocale);
      // A local catalog loader has no global request configuration. Do not
      // call another application's loader or inherit its locale/format presets.
      if (requestConfig) return createFormatter({
        locale,
        timeZone: requestedTimeZone ?? systemTimeZone(),
      });
      return getServerFormatter({ locale, timeZone: requestedTimeZone });
    },
    getStaticParams: () => {
      return config.locales.map((locale) => ({ locale }));
    },
  };
}

import { createI18nMiddleware } from "./middleware.js";
import { createNavigation } from "./navigation.js";
import {
  forLocale,
  getFormatter as getServerFormatter,
  getLocale,
  getMessages as getServerMessages
} from "./server.js";
import { canonicalizeLocale, matchSupportedLocale, validateI18nConfig } from "./utils.js";
import { snapshotRoutingConfig } from "./routing.js";
import { isFluentSourceArray, isJsonCatalog } from "./catalog.js";
import { snapshotRequestConfigResult } from "./request-config-snapshot.js";
import { snapshotTranslationOptions } from "./translation-options.js";
import { automaticCatalogFallbacks } from "./catalog-fallbacks.js";
function createI18n(input) {
  const config = snapshotRoutingConfig(input);
  validateI18nConfig(config);
  const middlewareFn = createI18nMiddleware(config);
  const loadMessages = config.loadMessages;
  const defaultLocale = config.defaultLocale;
  const resolveConfiguredLocale = (locale) => {
    const canonical = canonicalizeLocale(typeof locale === "string" ? locale : void 0);
    if (!canonical) throw new Error("[next-fluent] Invalid request locale.");
    const matched = matchSupportedLocale(canonical, config.locales);
    if (!matched) throw new Error("[next-fluent] Unsupported request locale: " + canonical);
    return matched;
  };
  const requestConfig = loadMessages ? async ({ locale, namespace }) => {
    const target = resolveConfiguredLocale(locale === void 0 ? defaultLocale : locale);
    const msgs = await loadMessages(target, namespace);
    return {
      locale: target,
      messages: msgs
    };
  } : void 0;
  const toForLocaleOptions = (locale, options) => {
    let base;
    if (typeof options === "string") {
      base = { namespace: options };
    } else {
      const { locale: _locale, ...rest } = options ?? {};
      void _locale;
      base = rest;
    }
    if (base.fallbackLocale === void 0) {
      if (base.fallbackMessages !== void 0) {
        base.fallbackLocale = defaultLocale;
      } else if (loadMessages !== void 0 && base.fallbackLocales === void 0) {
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
    cookieName: config.cookieName
  };
  const navigationInstance = createNavigation({
    locales: config.locales,
    defaultLocale: config.defaultLocale,
    localePrefix: config.localePrefix,
    pathnames: config.pathnames,
    domains: config.domains,
    basePath: config.basePath
  });
  return {
    config,
    middleware: middlewareFn,
    navigation: navigationInstance,
    getLocale: () => getLocale(serverOptions),
    getTranslations: async (options) => {
      const snapshot = typeof options === "object" && options ? snapshotTranslationOptions(options) : options;
      const explicitLocale = typeof snapshot === "object" && snapshot ? snapshot.locale : void 0;
      const locale = explicitLocale === void 0 ? await getLocale(serverOptions) : resolveConfiguredLocale(explicitLocale);
      return forLocale(locale, toForLocaleOptions(locale, snapshot));
    },
    forLocale: (locale, options) => {
      const targetLocale = resolveConfiguredLocale(locale);
      return forLocale(targetLocale, toForLocaleOptions(targetLocale, options));
    },
    getMessages: async (locale) => {
      const targetLocale = locale === void 0 ? await getLocale(serverOptions) : resolveConfiguredLocale(locale);
      if (loadMessages) {
        const messages = await loadMessages(targetLocale);
        if (typeof messages !== "string" && !isFluentSourceArray(messages) && !isJsonCatalog(messages)) {
          throw new Error(
            "[next-fluent] Request config must return messages as FTL text, an array of FTL sources, or a JSON catalog object."
          );
        }
        return snapshotRequestConfigResult({ messages }).messages;
      }
      return getServerMessages(targetLocale);
    },
    getFormatter: async (options) => {
      const requestedLocale = options?.locale;
      const requestedTimeZone = options?.timeZone;
      const locale = requestedLocale === void 0 ? await getLocale(serverOptions) : resolveConfiguredLocale(requestedLocale);
      return getServerFormatter({ locale, timeZone: requestedTimeZone });
    },
    getStaticParams: () => {
      return config.locales.map((locale) => ({ locale }));
    }
  };
}
export {
  createI18n
};

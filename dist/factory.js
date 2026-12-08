import { createI18nMiddleware } from "./middleware.js";
import { createNavigation } from "./navigation.js";
import {
  forLocale,
  getFormatter as getServerFormatter,
  getLocale,
  getMessages as getServerMessages
} from "./server.js";
import { canonicalizeLocale, validateI18nConfig } from "./utils.js";
import { snapshotRoutingConfig } from "./routing.js";
function createI18n(input) {
  const config = snapshotRoutingConfig(input);
  validateI18nConfig(config);
  const middlewareFn = createI18nMiddleware(config);
  const loadMessages = config.loadMessages;
  const defaultLocale = config.defaultLocale;
  const requestConfig = loadMessages ? async ({ locale, namespace }) => {
    const target = locale ?? defaultLocale;
    const msgs = await loadMessages(target, namespace);
    return {
      locale: target,
      messages: msgs
    };
  } : void 0;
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
      const snapshot = typeof options === "object" && options ? {
        ...options,
        fallbackLocales: Array.isArray(options.fallbackLocales) ? options.fallbackLocales.slice() : options.fallbackLocales
      } : options;
      const explicitLocale = typeof snapshot === "object" && snapshot ? snapshot.locale : void 0;
      const locale = explicitLocale ?? await getLocale(serverOptions);
      return forLocale(locale, typeof snapshot === "string" ? { namespace: snapshot, requestConfig } : { ...snapshot, requestConfig });
    },
    forLocale: (locale, options) => {
      return forLocale(locale, typeof options === "string" ? { namespace: options, requestConfig } : { ...options, requestConfig });
    },
    getMessages: async (locale) => {
      const targetLocale = locale ?? await getLocale(serverOptions);
      if (!canonicalizeLocale(targetLocale)) {
        throw new Error("[next-fluent] Invalid request locale.");
      }
      if (loadMessages) {
        return loadMessages(targetLocale);
      }
      return getServerMessages(targetLocale);
    },
    getFormatter: async (options) => {
      const locale = options?.locale ?? await getLocale(serverOptions);
      return getServerFormatter({ locale, timeZone: options?.timeZone });
    },
    getStaticParams: () => {
      return config.locales.map((locale) => ({ locale }));
    }
  };
}
export {
  createI18n
};

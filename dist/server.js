import { createFluentBundle, createTranslator } from "./bundle.js";
import { warnAboutDroppedEntries } from "./catalog-integrity.js";
import { isFluentSourceArray, isJsonCatalog, toFluentSource } from "./catalog.js";
import { createFormatter } from "./formatter.js";
import {
  canonicalizeLocale,
  matchSupportedLocale,
  resolveAcceptLanguage,
  validateI18nConfig
} from "./utils.js";
import { cache } from "react";
import { getRequestStore, isRequestScopeActive, clearRequestDefaults, syncRequestConfigRevision } from "./request-store.js";
import {
  namespaceSelectionCacheKey,
  namespaceSelectionFromCacheKey,
  normalizeNamespaceSelection
} from "./namespace-selection.js";
import { snapshotRichTranslationValues, snapshotTranslationOptions, validateFallbackLocale } from "./translation-options.js";
import { cloneFormats, snapshotRequestConfigResult } from "./request-config-snapshot.js";
import { resolveStoredRequestLocale } from "./request-locale.js";
import { automaticCatalogFallbacks, fallbackLoadLocales } from "./catalog-fallbacks.js";
let globalConfigFn = null;
let globalLocales = ["en"];
let globalDefaultLocale = "en";
let globalLocalesConfigured = false;
let globalConfigRevision = 0;
function getConfigRequestStore() {
  return syncRequestConfigRevision(getRequestStore(), globalConfigRevision);
}
const VALID_SERVER_COOKIE_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
function snapshotServerLocales(locales) {
  if (locales === void 0) return void 0;
  if (!Array.isArray(locales) || locales.length === 0) {
    throw new Error('[next-fluent] "locales" must be a non-empty array.');
  }
  const entries = locales;
  const snapshot = [];
  for (let index = 0; index < entries.length; index++) {
    const locale = entries[index];
    if (!Object.hasOwn(entries, index) || typeof locale !== "string") {
      throw new Error('[next-fluent] "locales" must contain only locale strings.');
    }
    snapshot.push(locale);
  }
  return snapshot;
}
function snapshotServerCookieNames(cookieNames) {
  if (cookieNames === void 0) return void 0;
  if (!Array.isArray(cookieNames)) {
    throw new Error('[next-fluent] "cookieNames" must be an array of valid HTTP cookie names.');
  }
  const names = cookieNames;
  const snapshot = [];
  for (let index = 0; index < names.length; index++) {
    const name = names[index];
    if (!Object.hasOwn(names, index) || typeof name !== "string" || !VALID_SERVER_COOKIE_NAME.test(name)) {
      throw new Error('[next-fluent] "cookieNames" must contain only valid HTTP cookie names.');
    }
    snapshot.push(name);
  }
  return snapshot;
}
function configureServerI18n(config) {
  const suppliedLocales = snapshotServerLocales(config.locales);
  const localesProvided = suppliedLocales !== void 0;
  const locales = suppliedLocales ?? globalLocales;
  const defaultLocale = config.defaultLocale !== void 0 ? config.defaultLocale : globalDefaultLocale;
  if (localesProvided || globalLocalesConfigured) {
    validateI18nConfig({ locales, defaultLocale });
  } else if (config.defaultLocale !== void 0 && !canonicalizeLocale(config.defaultLocale)) {
    throw new Error(
      `[next-fluent] Invalid "defaultLocale": ${JSON.stringify(config.defaultLocale)}`
    );
  }
  if (localesProvided) {
    globalLocales = Object.freeze(locales);
    globalLocalesConfigured = true;
  }
  globalDefaultLocale = localesProvided || globalLocalesConfigured ? matchSupportedLocale(defaultLocale, locales) ?? defaultLocale : canonicalizeLocale(defaultLocale) ?? defaultLocale;
  globalConfigRevision++;
}
function setRequestConfig(fn) {
  globalConfigFn = fn ?? null;
  globalConfigRevision++;
  return fn;
}
function getRequestConfig() {
  return globalConfigFn;
}
function mergeFluentFunctions(base, overrides) {
  if (!base || Object.keys(base).length === 0) return overrides;
  if (!overrides || Object.keys(overrides).length === 0 || base === overrides) return base;
  return { ...base, ...overrides };
}
function createServerBundle(locale, source, options) {
  const normalized = toFluentSource(source);
  warnAboutDroppedEntries(locale, normalized);
  return createFluentBundle(locale, normalized, options);
}
import { getRequestStore as getRequestStore2 } from "./request-store.js";
function setRequestLocale(locale, locales) {
  const canonical = canonicalizeLocale(locale);
  if (!canonical) throw new Error("[next-fluent] Invalid request locale.");
  const suppliedLocales = snapshotServerLocales(locales);
  if (suppliedLocales !== void 0) {
    validateI18nConfig({ locales: suppliedLocales, defaultLocale: suppliedLocales[0] });
  }
  const allowed = suppliedLocales ?? (globalLocalesConfigured ? globalLocales : void 0);
  const matched = allowed ? matchSupportedLocale(canonical, allowed) : canonical;
  if (!matched) throw new Error(`[next-fluent] Unsupported request locale: ${canonical}`);
  if (!isRequestScopeActive()) {
    const message = `[next-fluent] setRequestLocale("${canonical}") was called outside a request scope, so the locale cannot be stored. Call it while rendering a page, layout, generateMetadata or generateStaticParams entry \u2014 not at module scope.`;
    if (typeof process !== "undefined" && process.env?.NODE_ENV !== "production") {
      throw new Error(message);
    }
    console.warn(message);
    return;
  }
  const store = getRequestStore();
  if (store.locale !== void 0 && canonicalizeLocale(store.locale) !== canonicalizeLocale(matched)) {
    store.localeRevision = (store.localeRevision ?? 0) + 1;
    clearRequestDefaults(store);
  }
  store.locale = matched;
  store.localeExplicit = true;
}
function getLocale(options) {
  return resolveRequestLocale(options, false);
}
function getInstanceLocale(options) {
  return resolveRequestLocale(options, true);
}
async function resolveRequestLocale(options, instanceScoped) {
  if (options !== void 0) {
    if (typeof options !== "object" || options === null || Array.isArray(options)) {
      throw new Error("[next-fluent] getLocale options must be a plain object.");
    }
    const prototype = Object.getPrototypeOf(options);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error("[next-fluent] getLocale options must be a plain object.");
    }
  }
  const suppliedLocales = options !== void 0 && Object.hasOwn(options, "locales") ? options.locales : void 0;
  const suppliedDefaultLocale = options !== void 0 && Object.hasOwn(options, "defaultLocale") ? options.defaultLocale : void 0;
  const suppliedCookieName = options !== void 0 && Object.hasOwn(options, "cookieName") ? options.cookieName : void 0;
  const suppliedCookieNames = options !== void 0 && Object.hasOwn(options, "cookieNames") ? options.cookieNames : void 0;
  const suppliedHeaderName = options !== void 0 && Object.hasOwn(options, "headerName") ? options.headerName : void 0;
  const requestedLocales = snapshotServerLocales(suppliedLocales);
  const requestedCookieNames = snapshotServerCookieNames(suppliedCookieNames);
  const configuredLocales = globalLocales;
  const allowedLocales = requestedLocales ?? (globalLocalesConfigured && globalLocales.length > 0 ? globalLocales : void 0);
  const requestedDefaultLocale = suppliedDefaultLocale === void 0 ? globalDefaultLocale : suppliedDefaultLocale;
  if (options !== void 0) {
    validateI18nConfig({
      locales: allowedLocales ?? [requestedDefaultLocale],
      defaultLocale: requestedDefaultLocale,
      cookieName: suppliedCookieName,
      headerName: suppliedHeaderName
    });
  }
  const defLocale = allowedLocales ? matchSupportedLocale(requestedDefaultLocale, allowedLocales) ?? requestedDefaultLocale : canonicalizeLocale(requestedDefaultLocale) ?? requestedDefaultLocale;
  const store = getRequestStore();
  const resolveStoredLocale = () => resolveStoredRequestLocale(
    instanceScoped && !store.localeExplicit ? void 0 : store.locale,
    allowedLocales ?? configuredLocales,
    requestedLocales
  );
  const remember = (locale) => {
    if (!instanceScoped) store.locale = locale;
    return locale;
  };
  const storedLocale = resolveStoredLocale();
  if (storedLocale !== void 0) return storedLocale;
  const headerKey = suppliedHeaderName ?? "x-next-locale";
  const cookieList = requestedCookieNames ?? [
    ...suppliedCookieName ? [suppliedCookieName] : [],
    "NEXT_LOCALE"
  ];
  let headerStore;
  let cookieStore;
  try {
    const { headers, cookies } = await import("next/headers.js").catch(() => import("next/headers"));
    [headerStore, cookieStore] = await Promise.all([
      Promise.resolve().then(() => headers()).catch(() => void 0),
      Promise.resolve().then(() => cookies()).catch(() => void 0)
    ]);
  } catch {
  }
  const concurrentStoredLocale = resolveStoredLocale();
  if (concurrentStoredLocale !== void 0) return concurrentStoredLocale;
  if (headerStore || cookieStore) {
    const rawHeader = headerStore?.get(headerKey);
    if (allowedLocales) {
      const validHeaderLocale = matchSupportedLocale(rawHeader, allowedLocales);
      if (validHeaderLocale) {
        return remember(validHeaderLocale);
      }
    } else if (rawHeader) {
      const canonical = canonicalizeLocale(rawHeader);
      if (canonical) {
        return remember(canonical);
      }
    }
    for (const cName of cookieList) {
      const cVal = cookieStore?.get(cName)?.value;
      if (allowedLocales) {
        const validCookieLocale = matchSupportedLocale(cVal, allowedLocales);
        if (validCookieLocale) {
          return remember(validCookieLocale);
        }
      } else if (cVal) {
        const canonical = canonicalizeLocale(cVal);
        if (canonical) {
          return remember(canonical);
        }
      }
    }
    const acceptLang = headerStore?.get("accept-language");
    if (acceptLang && allowedLocales) {
      const resolved = resolveAcceptLanguage(acceptLang, allowedLocales, defLocale);
      if (resolved) {
        return remember(resolved);
      }
    }
  }
  return remember(defLocale);
}
function isRequestConfigFn(value) {
  return typeof value === "function";
}
async function resolveConfigFn() {
  if (globalConfigFn) return globalConfigFn;
  try {
    const mod = await import("@rustokrs/next-fluent/config");
    if (globalConfigFn) return globalConfigFn;
    const candidate = typeof mod === "object" && mod !== null && "default" in mod ? mod.default : void 0;
    if (!isRequestConfigFn(candidate)) {
      throw new TypeError(
        "[next-fluent] The aliased request configuration must have a default function export."
      );
    }
    globalConfigFn = candidate;
    return candidate;
  } catch (error) {
    const message = error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error";
    const hasPackagePathErrorCode = typeof error === "object" && error !== null && "code" in error && error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED";
    const missingAlias = (/@rustokrs\/next-fluent\/config/.test(message) || message.includes("./config") && hasPackagePathErrorCode) && /not found|not exported|not defined|Cannot resolve|Can't resolve/i.test(message);
    if (!missingAlias) {
      throw new Error("[next-fluent] Failed to load request configuration.", { cause: error });
    }
  }
  return globalConfigFn;
}
function captureConfigRead(override) {
  const instanceScoped = override !== void 0;
  let revision = globalConfigRevision;
  const localeRevision = getConfigRequestStore().localeRevision ?? 0;
  let locales = globalLocales;
  let defaultLocale = globalDefaultLocale;
  let loader = override ?? globalConfigFn;
  let pending;
  const hadLoader = loader !== null;
  return {
    instanceScoped,
    get revision() {
      return instanceScoped ? 0 : revision;
    },
    localeRevision,
    get locales() {
      return locales;
    },
    get defaultLocale() {
      return defaultLocale;
    },
    hadLoader,
    getLoader() {
      if (loader) return Promise.resolve(loader);
      return pending ??= resolveConfigFn().then((resolved) => {
        loader = resolved;
        if (!instanceScoped && !hadLoader) {
          revision = globalConfigRevision;
          locales = globalLocales;
          defaultLocale = globalDefaultLocale;
        }
        return resolved;
      });
    },
    isCurrent() {
      return !instanceScoped && revision === globalConfigRevision && localeRevision === (getRequestStore().localeRevision ?? 0) && loader === globalConfigFn && locales === globalLocales && defaultLocale === globalDefaultLocale;
    }
  };
}
const runConfigFn = cache(
  (fn, locale, namespaceKey, _revision, _localeRevision) => {
    const namespace = namespaceSelectionFromCacheKey(namespaceKey);
    return Promise.resolve().then(() => fn({ locale, namespace })).then((result) => snapshotRequestConfigResult(result));
  }
);
function isCurrentRequestLocale(locale) {
  if (!isRequestScopeActive()) return false;
  const requestLocale = getRequestStore().locale;
  const canonical = canonicalizeLocale(locale);
  return requestLocale !== void 0 && canonical !== void 0 && canonical === canonicalizeLocale(requestLocale);
}
async function loadConfig(locale, read, namespace, inferFallback = true, publish = true) {
  if (!canonicalizeLocale(locale)) {
    throw new Error("[next-fluent] Invalid request locale.");
  }
  const namespaceKey = namespaceSelectionCacheKey(namespace);
  const configFn = await read.getLoader();
  if (!configFn) return { locale, messages: "" };
  const result = snapshotRequestConfigResult(
    await runConfigFn(configFn, locale, namespaceKey, read.revision, read.localeRevision)
  );
  if (!result || typeof result.messages !== "string" && !isFluentSourceArray(result.messages) && !isJsonCatalog(result.messages)) {
    throw new Error(
      "[next-fluent] Request config must return messages as FTL text, an array of FTL sources, or a JSON catalog object."
    );
  }
  const resultLocale = result.locale === void 0 ? void 0 : canonicalizeLocale(result.locale);
  if (result.locale !== void 0 && !resultLocale) {
    throw new Error("[next-fluent] Request config returned an invalid locale.");
  }
  validateFallbackLocale(result.fallbackLocale);
  if (result.fallbackMessages !== void 0 && typeof result.fallbackMessages !== "string" && !isFluentSourceArray(result.fallbackMessages) && !isJsonCatalog(result.fallbackMessages)) {
    throw new Error('[next-fluent] Request config "fallbackMessages" must be FTL text, an array of FTL sources, or a JSON catalog object.');
  }
  const normalizedResult = resultLocale !== void 0 && resultLocale !== result.locale ? { ...result, locale: resultLocale } : result;
  const effectiveLocale = normalizedResult.locale ?? locale;
  let resolvedResult = normalizedResult;
  if (normalizedResult.fallbackLocale === void 0 && !read.instanceScoped && inferFallback) {
    if (normalizedResult.fallbackMessages !== void 0) {
      resolvedResult = { ...normalizedResult, fallbackLocale: read.defaultLocale };
    } else if (normalizedResult.fallbackLocales === void 0) {
      const [first, ...rest] = automaticCatalogFallbacks(effectiveLocale, read.locales, read.defaultLocale);
      if (first !== void 0) {
        resolvedResult = {
          ...normalizedResult,
          fallbackLocale: first,
          fallbackLocales: [...rest, ...normalizedResult.fallbackLocales ?? []]
        };
      }
    }
  }
  if (normalizedResult.now !== void 0 && (!(normalizedResult.now instanceof Date) || !Number.isFinite(normalizedResult.now.getTime()))) {
    throw new Error('[next-fluent] Request config "now" must be a valid Date.');
  }
  if (publish && read.isCurrent() && isCurrentRequestLocale(locale) && isCurrentRequestLocale(effectiveLocale)) {
    const store = getConfigRequestStore();
    store.defaultTranslationValues ??= snapshotRichTranslationValues(normalizedResult.defaultTranslationValues);
    store.timeZone ??= normalizedResult.timeZone;
    if (store.now === void 0 && normalizedResult.now !== void 0) {
      store.now = new Date(normalizedResult.now.getTime());
    }
    store.formats ??= cloneFormats(normalizedResult.formats);
    store.useIsolating ??= normalizedResult.useIsolating;
    store.onError ??= normalizedResult.onError;
    store.getMessageFallback ??= normalizedResult.getMessageFallback;
    store.strictNamespace ??= normalizedResult.strictNamespace;
  }
  return resolvedResult;
}
async function getMessages(localeArg) {
  const read = captureConfigRead();
  const locale = localeArg === void 0 ? await getLocale() : localeArg;
  return (await loadConfig(locale, read)).messages;
}
async function getInstanceMessages(locale, loader) {
  return (await loadConfig(locale, captureConfigRead(loader), void 0, false, false)).messages;
}
async function getRequestConfigSnapshot(localeArg, namespace) {
  const read = captureConfigRead();
  const selectedNamespace = normalizeNamespaceSelection(namespace);
  const requestedLocale = localeArg === void 0 ? await getLocale() : localeArg;
  return readConfigSnapshot(requestedLocale, selectedNamespace, read);
}
async function readConfigSnapshot(requestedLocale, namespace, read, publish = true) {
  const result = await loadConfig(requestedLocale, read, namespace, publish, publish);
  const store = getConfigRequestStore();
  const locale = result.locale && canonicalizeLocale(result.locale) || requestedLocale;
  const belongsToRequest = publish && read.isCurrent() && isCurrentRequestLocale(requestedLocale) && isCurrentRequestLocale(locale);
  const timeZone = result.timeZone ?? (belongsToRequest ? store.timeZone ?? getTimeZone() : getSystemTimeZone());
  const configuredNow = result.now ?? (belongsToRequest ? store.now ?? getNow() : /* @__PURE__ */ new Date());
  const now = new Date(configuredNow.getTime());
  if (belongsToRequest) {
    store.timeZone = timeZone;
    store.now = new Date(now.getTime());
  }
  return {
    ...result,
    // Match getTranslations/getFormatter: only the active locale and current
    // config generation can inherit request-store defaults.
    defaultTranslationValues: snapshotRichTranslationValues(
      result.defaultTranslationValues ?? (belongsToRequest ? store.defaultTranslationValues : void 0)
    ),
    functions: result.functions ? { ...result.functions } : void 0,
    formats: cloneFormats(result.formats ?? (belongsToRequest ? store.formats : void 0)),
    useIsolating: result.useIsolating ?? (belongsToRequest ? store.useIsolating : void 0),
    strictNamespace: result.strictNamespace ?? (belongsToRequest ? store.strictNamespace : void 0),
    onError: result.onError ?? (belongsToRequest ? store.onError : void 0),
    getMessageFallback: result.getMessageFallback ?? (belongsToRequest ? store.getMessageFallback : void 0),
    locale,
    timeZone,
    now
  };
}
async function getRequestConfigChain(localeArg, namespace) {
  const read = captureConfigRead();
  const selected = normalizeNamespaceSelection(namespace);
  const locale = localeArg === void 0 ? await getLocale() : localeArg;
  const config = await readConfigSnapshot(locale, selected, read);
  const fallbackConfigs = await Promise.all(
    fallbackLoadLocales(
      config.locale,
      config.fallbackLocale,
      config.fallbackMessages !== void 0,
      config.fallbackLocales
    ).map((target) => readConfigSnapshot(target, selected, read, false))
  );
  return { config, fallbackConfigs };
}
function getSystemTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}
function getTimeZone() {
  const store = getConfigRequestStore();
  if (store.timeZone) return store.timeZone;
  return getSystemTimeZone();
}
function getNow() {
  const store = getConfigRequestStore();
  store.now ??= /* @__PURE__ */ new Date();
  return new Date(store.now.getTime());
}
async function getFormatter(options) {
  const read = captureConfigRead();
  const requestedLocale = options?.locale;
  const requestedTimeZone = options?.timeZone;
  const locale = requestedLocale === void 0 ? await getLocale() : requestedLocale;
  const config = await loadConfig(locale, read);
  const effectiveLocale = config.locale ?? locale;
  const store = getConfigRequestStore();
  const requestDefaults = read.isCurrent() && isCurrentRequestLocale(locale) && isCurrentRequestLocale(effectiveLocale) ? store : void 0;
  const timeZone = requestedTimeZone ?? config.timeZone ?? requestDefaults?.timeZone ?? getSystemTimeZone();
  return createFormatter({
    locale: effectiveLocale,
    timeZone,
    formats: config.formats ?? requestDefaults?.formats
  });
}
function getStaticParams(locales) {
  const list = Array.isArray(locales) && locales.length === 0 ? globalLocales : snapshotServerLocales(locales) ?? globalLocales;
  validateI18nConfig({ locales: list, defaultLocale: list[0] });
  return list.map((locale) => ({ locale }));
}
async function getFormats() {
  const store = getConfigRequestStore();
  if (store.formats) return cloneFormats(store.formats);
  const read = captureConfigRead();
  const locale = await getLocale();
  const config = await loadConfig(locale, read);
  const requestDefaults = read.isCurrent() && isCurrentRequestLocale(locale) && isCurrentRequestLocale(config.locale ?? locale) ? store.formats : void 0;
  return cloneFormats(config.formats ?? requestDefaults);
}
function forLocale(locale, options) {
  return translateForLocale(locale, options);
}
async function translateForLocale(locale, options, capturedRead) {
  let namespace;
  let fallbackLocale;
  let fallbackLocales;
  let fallbackMessages;
  let explicitMessages;
  let defaultTranslationValues;
  let debug = false;
  let strictNamespace;
  let customFunctions;
  let requestConfig;
  let useIsolating;
  let onError;
  let getMessageFallback;
  const snapshot = options && typeof options === "object" ? snapshotTranslationOptions(options) : options;
  if (typeof snapshot === "string") {
    namespace = snapshot;
  } else if (snapshot) {
    namespace = snapshot.namespace;
    fallbackLocale = snapshot.fallbackLocale;
    fallbackLocales = snapshot.fallbackLocales;
    fallbackMessages = snapshot.fallbackMessages;
    explicitMessages = snapshot.messages;
    defaultTranslationValues = snapshot.defaultTranslationValues;
    debug = snapshot.debug ?? false;
    strictNamespace = snapshot.strictNamespace;
    customFunctions = snapshot.functions;
    requestConfig = snapshot.requestConfig;
    useIsolating = snapshot.useIsolating;
    onError = snapshot.onError;
    getMessageFallback = snapshot.getMessageFallback;
  }
  if (namespace !== void 0 && typeof namespace !== "string") {
    throw new TypeError('[next-fluent] Translator "namespace" must be a single string.');
  }
  namespaceSelectionCacheKey(namespace);
  namespace = namespace?.trim() || void 0;
  const read = capturedRead ?? captureConfigRead(requestConfig);
  const store = getConfigRequestStore();
  const config = explicitMessages !== void 0 ? void 0 : await loadConfig(
    locale,
    read,
    namespace,
    fallbackLocale === void 0 && fallbackMessages === void 0 && fallbackLocales === void 0
  );
  const effectiveLocale = config?.locale ?? locale;
  fallbackLocale ??= config?.fallbackLocale;
  fallbackMessages ??= config?.fallbackMessages;
  fallbackLocales ??= config?.fallbackLocales;
  if (fallbackLocale === void 0 && fallbackMessages !== void 0) {
    fallbackLocale = read.defaultLocale;
  } else if (fallbackLocale === void 0 && fallbackLocales === void 0 && requestConfig === void 0 && explicitMessages !== void 0 && read.hadLoader) {
    const [first, ...rest] = automaticCatalogFallbacks(effectiveLocale, read.locales, read.defaultLocale);
    fallbackLocale = first;
    fallbackLocales = rest;
  }
  const requestDefaults = read.isCurrent() && isCurrentRequestLocale(locale) && isCurrentRequestLocale(effectiveLocale) ? store : void 0;
  if (process.env.NEXT_FLUENT_DEBUG === "1" && locale === "en-x-ctx") {
    console.log("[next-fluent debug]", {
      locale,
      effectiveLocale,
      readCurrent: read.isCurrent(),
      readLocaleRevision: read.localeRevision,
      storeLocale: store.locale,
      storeLocaleRevision: store.localeRevision,
      configDefault: typeof config?.defaultTranslationValues?.appName === "string" ? config.defaultTranslationValues.appName : "unset",
      requestDefault: typeof requestDefaults?.defaultTranslationValues?.appName === "string" ? requestDefaults.defaultTranslationValues.appName : "unset",
      configIsolating: String(config?.useIsolating ?? "unset"),
      requestIsolating: String(requestDefaults?.useIsolating ?? "unset")
    });
  }
  defaultTranslationValues ??= config?.defaultTranslationValues ?? requestDefaults?.defaultTranslationValues;
  strictNamespace ??= config?.strictNamespace ?? requestDefaults?.strictNamespace;
  useIsolating ??= config?.useIsolating ?? requestDefaults?.useIsolating;
  onError ??= config?.onError ?? requestDefaults?.onError;
  getMessageFallback ??= config?.getMessageFallback ?? requestDefaults?.getMessageFallback;
  const mergedFunctions = mergeFluentFunctions(config?.functions, customFunctions);
  const timeZone = config?.timeZone ?? requestDefaults?.timeZone ?? getSystemTimeZone();
  const bundleOptions = { functions: mergedFunctions, useIsolating, timeZone };
  const messageSource = explicitMessages !== void 0 ? explicitMessages : config?.messages ?? "";
  const bundle = createServerBundle(effectiveLocale, messageSource, bundleOptions);
  const fallbackBundleList = [];
  if (fallbackMessages !== void 0) {
    const fbLoc = fallbackLocale ?? "en";
    fallbackBundleList.push(createServerBundle(fbLoc, fallbackMessages, bundleOptions));
  }
  const fallbacksToLoad = fallbackLoadLocales(
    effectiveLocale,
    fallbackLocale,
    fallbackMessages !== void 0,
    fallbackLocales
  );
  if (fallbacksToLoad.length > 0) {
    const fallbackBundles = await Promise.all(
      fallbacksToLoad.map(async (fbLocale) => {
        const fbConfig = await loadConfig(fbLocale, read, namespace, false, false);
        const resolvedFallbackLocale = fbConfig.locale ?? fbLocale;
        const fallbackFunctions = mergeFluentFunctions(
          mergeFluentFunctions(config?.functions, fbConfig.functions),
          customFunctions
        );
        return createServerBundle(resolvedFallbackLocale, fbConfig.messages, {
          functions: fallbackFunctions,
          useIsolating,
          timeZone
        });
      })
    );
    fallbackBundleList.push(...fallbackBundles);
  }
  return createTranslator(bundle, {
    fallbackBundles: fallbackBundleList,
    namespace,
    debug,
    defaultTranslationValues,
    strictNamespace,
    onError,
    getMessageFallback
  });
}
async function getTranslations(options) {
  const snapshot = typeof options === "object" && options ? snapshotTranslationOptions(options) : options;
  const read = captureConfigRead();
  const explicitLocale = typeof snapshot === "object" && snapshot ? snapshot.locale : void 0;
  const locale = explicitLocale === void 0 ? await getLocale() : explicitLocale;
  return translateForLocale(locale, snapshot, read);
}
export {
  configureServerI18n,
  forLocale,
  getFormats,
  getFormatter,
  getInstanceLocale,
  getInstanceMessages,
  getLocale,
  getMessages,
  getNow,
  getRequestConfig,
  getRequestConfigChain,
  getRequestConfigSnapshot,
  getRequestStore2 as getRequestStore,
  getStaticParams,
  getTimeZone,
  getTranslations,
  setRequestConfig,
  setRequestLocale
};

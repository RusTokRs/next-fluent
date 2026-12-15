"use client";
import React, { createContext, forwardRef, useContext, useEffect, useMemo, useRef, useState } from "react";
import NextLink from "next/link.js";
import { domainLocalePrefix, findLocaleDomain } from "./domain-routing.js";
import { createFluentBundle, createTranslator } from "./bundle.js";
import { warnAboutDroppedEntries } from "./catalog-integrity.js";
import { isFluentSourceArray, isJsonCatalog, toFluentSource } from "./catalog.js";
import { snapshotRichTranslationValues } from "./translation-options.js";
import { cloneFormats } from "./request-config-snapshot.js";
import { createFormatter } from "./formatter.js";
import { resolveLocalizedPathname, switchLocaleHref } from "./nav-url.js";
const FluentContext = createContext({
  bundle: null,
  fallbackBundle: null,
  debug: false
});
function useStableFunctions(functions) {
  const ref = useRef(null);
  if (!functions) {
    ref.current = null;
    return void 0;
  }
  const keys = Object.keys(functions).sort();
  const values = keys.map((key) => functions[key]);
  const current = ref.current;
  if (current && current.keys.length === keys.length && keys.every((key, index) => current.keys[index] === key && current.values[index] === values[index])) {
    return current.stable;
  }
  const stable = Object.freeze(Object.fromEntries(keys.map((key, index) => [key, values[index]])));
  ref.current = { keys, values, stable };
  return stable;
}
function isCatalogText(source) {
  return typeof source === "string" || isFluentSourceArray(source);
}
function normalizeProviderSource(source) {
  if (source === void 0) return void 0;
  if (Array.isArray(source)) {
    const snapshot = toFluentSource(source);
    return typeof snapshot === "string" ? snapshot : Object.freeze(snapshot);
  }
  return isJsonCatalog(source) ? toFluentSource(source) : source;
}
function isFluentBundleArray(value) {
  return Array.isArray(value);
}
function warnAboutUnreadableEntries(locale, source) {
  if (process.env.NODE_ENV === "production") return;
  if (isCatalogText(source)) {
    warnAboutDroppedEntries(locale, source);
  }
}
function FluentProvider({
  locale,
  messages,
  fallbackLocale,
  fallbackMessages,
  fallbackCatalogs,
  fallbackBundles,
  timeZone,
  now,
  functions,
  defaultTranslationValues,
  debug,
  strictNamespace,
  formats,
  useIsolating,
  onError,
  getMessageFallback,
  children
}) {
  const normalizedMessages = useMemo(
    () => normalizeProviderSource(messages),
    [messages]
  );
  const normalizedFallbackMessages = useMemo(
    () => normalizeProviderSource(fallbackMessages),
    [fallbackMessages]
  );
  const stableFunctions = useStableFunctions(functions);
  const stableDefaults = useMemo(() => snapshotRichTranslationValues(defaultTranslationValues), [defaultTranslationValues]);
  const stableFormats = useMemo(() => cloneFormats(formats), [formats]);
  const nowInstant = now === void 0 ? void 0 : Date.prototype.getTime.call(now);
  if (nowInstant !== void 0 && !Number.isFinite(nowInstant)) {
    throw new Error('[next-fluent] Provider "now" must be a valid Date.');
  }
  const bundle = useMemo(() => {
    if (normalizedMessages === void 0) return null;
    if (isCatalogText(normalizedMessages)) {
      warnAboutUnreadableEntries(locale, normalizedMessages);
      return createFluentBundle(locale, normalizedMessages, {
        functions: stableFunctions,
        useIsolating,
        timeZone
      });
    }
    return normalizedMessages;
  }, [locale, normalizedMessages, stableFunctions, useIsolating, timeZone]);
  const fallbackBundle = useMemo(() => {
    if (normalizedFallbackMessages === void 0) return null;
    const fLocale = fallbackLocale || "en";
    if (isCatalogText(normalizedFallbackMessages)) {
      warnAboutUnreadableEntries(fLocale, normalizedFallbackMessages);
      return createFluentBundle(fLocale, normalizedFallbackMessages, {
        functions: stableFunctions,
        useIsolating,
        timeZone
      });
    }
    return normalizedFallbackMessages;
  }, [fallbackLocale, normalizedFallbackMessages, stableFunctions, useIsolating, timeZone]);
  const resolvedFallbackBundles = useMemo(() => {
    const resolved = [];
    if (fallbackBundle) resolved.push(fallbackBundle);
    for (const catalog of fallbackCatalogs ?? []) {
      const source = normalizeProviderSource(catalog.messages);
      if (!isCatalogText(source)) {
        throw new TypeError("[next-fluent] Fallback catalogs must contain FTL text, source arrays, or JSON catalogs.");
      }
      warnAboutUnreadableEntries(catalog.locale, source);
      resolved.push(createFluentBundle(catalog.locale, source, {
        functions: stableFunctions,
        useIsolating,
        timeZone
      }));
    }
    if (fallbackBundles) {
      const additional = isFluentBundleArray(fallbackBundles) ? fallbackBundles : [fallbackBundles];
      for (const candidate of additional) {
        if (candidate && !resolved.includes(candidate)) resolved.push(candidate);
      }
    }
    return resolved.length > 0 ? resolved : void 0;
  }, [fallbackBundles, fallbackBundle, fallbackCatalogs, stableFunctions, useIsolating, timeZone]);
  const value = useMemo(
    () => ({
      locale,
      bundle,
      messages: isCatalogText(normalizedMessages) ? normalizedMessages : void 0,
      fallbackLocale,
      fallbackBundle,
      fallbackBundles: resolvedFallbackBundles,
      timeZone,
      now: nowInstant,
      functions: stableFunctions,
      defaultTranslationValues: stableDefaults,
      debug,
      strictNamespace,
      formats: stableFormats,
      onError,
      getMessageFallback
    }),
    [
      locale,
      bundle,
      normalizedMessages,
      fallbackLocale,
      fallbackBundle,
      resolvedFallbackBundles,
      timeZone,
      nowInstant,
      stableFunctions,
      stableDefaults,
      debug,
      strictNamespace,
      stableFormats,
      onError,
      getMessageFallback
    ]
  );
  return React.createElement(FluentContext.Provider, { value }, children);
}
function useLocale(defaultLocale = "en") {
  const context = useContext(FluentContext);
  return context.locale ?? defaultLocale;
}
function useTimeZone() {
  const context = useContext(FluentContext);
  if (context.timeZone) {
    return context.timeZone;
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}
function useMessages() {
  const context = useContext(FluentContext);
  return context.messages;
}
function useFormatter() {
  const locale = useLocale();
  const timeZone = useTimeZone();
  const context = useContext(FluentContext);
  const formats = context.formats;
  return useMemo(
    () => createFormatter({ locale, timeZone, formats }),
    [locale, timeZone, formats]
  );
}
function useNow(options) {
  const context = useContext(FluentContext);
  const seed = context.now;
  const [clock, setClock] = useState(() => ({ seed, instant: seed ?? 0 }));
  const interval = options?.updateInterval;
  const ticking = interval !== void 0 && Number.isInteger(interval) && interval > 0 && interval <= 2147483647;
  useEffect(() => {
    setClock({ seed, instant: seed ?? Date.now() });
  }, [seed]);
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setClock({ seed, instant: Date.now() }), interval);
    return () => clearInterval(timer);
  }, [seed, ticking, interval]);
  const instant = seed !== void 0 && (!ticking || !Object.is(clock.seed, seed)) ? seed : clock.instant;
  return new Date(instant);
}
function useTranslations(namespace) {
  const context = useContext(FluentContext);
  return useMemo(
    () => createTranslator(context.bundle, {
      fallbackBundles: context.fallbackBundles ?? (context.fallbackBundle ? [context.fallbackBundle] : null),
      namespace,
      debug: context.debug,
      defaultTranslationValues: context.defaultTranslationValues,
      strictNamespace: context.strictNamespace,
      onError: context.onError,
      getMessageFallback: context.getMessageFallback
    }),
    [
      context.bundle,
      context.fallbackBundle,
      context.fallbackBundles,
      namespace,
      context.debug,
      context.defaultTranslationValues,
      context.strictNamespace,
      context.onError,
      context.getMessageFallback
    ]
  );
}
function FormattedMessage({
  id,
  args,
  values,
  fallback,
  className,
  as: Component
}) {
  const t = useTranslations();
  if (!t.has(id)) {
    if (fallback !== void 0) return fallback;
  }
  const combinedValues = {
    ...args ?? {},
    ...values
  };
  const content = t.rich(id, combinedValues);
  if (Component) {
    return React.createElement(Component, { className }, content);
  }
  if (className) {
    return React.createElement("span", { className }, content);
  }
  return content;
}
const LocalizedLink = forwardRef(
  function LocalizedLink2({ navConfig, href, locale: propLocale, forcePrefix, ...rest }, ref) {
    const currentLocale = useLocale(navConfig.defaultLocale);
    const targetLocale = propLocale ?? currentLocale;
    const localizedHref = switchLocaleHref(
      resolveLocalizedPathname({ href, locale: targetLocale, forcePrefix }, navConfig),
      propLocale,
      navConfig
    );
    return React.createElement(NextLink, {
      ...rest,
      href: localizedHref,
      // With an explicit locale the href can differ from the one the visitor is
      // on, and the middleware settles it with a redirect — prefetching that
      // would fetch a page nobody lands on. A forced prefix is already
      // unambiguous, so it prefetches like `always` does.
      prefetch: propLocale && !forcePrefix && domainLocalePrefix(
        navConfig.locales,
        navConfig.localePrefix,
        findLocaleDomain(navConfig.domains, targetLocale)
      ).mode !== "always" ? false : rest.prefetch,
      ref
    });
  }
);
LocalizedLink.displayName = "LocalizedLink";
export {
  FluentProvider,
  FormattedMessage,
  LocalizedLink,
  createFormatter,
  useFormatter,
  useLocale,
  useMessages,
  useNow,
  useTimeZone,
  useTranslations
};

'use client';

import React, { createContext, forwardRef, useContext, useEffect, useMemo, useRef, useState } from 'react';
import NextLink from 'next/link.js';
import { domainLocalePrefix, findLocaleDomain } from './domain-routing';
import type { FluentBundle, FluentFunction } from '@fluent/bundle';
import type {
  FormattedMessageProps,
  Formatter,
  Formats,
  GetMessageFallbackFn,
  NamespaceArgs,
  NamespaceAttributeArgs,
  NamespaceKeys,
  OnErrorFn,
  RichTranslationValues,
  Translations,
} from './types';
import { createFluentBundle, createTranslator } from './bundle';
import { warnAboutDroppedEntries } from './catalog-integrity';
import { isFluentSourceArray, isJsonCatalog, toFluentSource, type MessageSource } from './catalog';
import { snapshotRichTranslationValues } from './translation-options';
import { cloneFormats } from './request-config-snapshot';
import { createFormatter } from './formatter';
import { resolveLocalizedPathname, switchLocaleHref } from './nav-url';
import type { LocalizedLinkConfig, NavigationHref } from './types';

export type { FormattedMessageProps };
export { createFormatter };

interface FluentContextValue {
  locale?: string;
  bundle: FluentBundle | null;
  messages?: MessageSource;
  fallbackLocale?: string;
  fallbackBundle: FluentBundle | null;
  fallbackBundles?: readonly FluentBundle[];
  timeZone?: string;
  now?: number;
  functions?: Record<string, FluentFunction>;
  defaultTranslationValues?: RichTranslationValues;
  debug?: boolean;
  strictNamespace?: boolean;
  formats?: Formats;
  onError?: OnErrorFn;
  getMessageFallback?: GetMessageFallbackFn;
}

const FluentContext = createContext<FluentContextValue>({
  bundle: null,
  fallbackBundle: null,
  debug: false,
});

/**
 * Keeps the identity of a `functions` prop stable across renders.
 *
 * Custom-function bundles are cached by function-table identity, and the
 * provider memoizes on the `functions` reference — so the
 * common `functions={{ plural }}` literal rebuilt the whole catalog (and every
 * descendant translator) on each render. Comparing the entries lets the same
 * functions keep one identity; genuinely new closures still rebuild, as they
 * must.
 */
function useStableFunctions(
  functions?: Record<string, FluentFunction>
): Record<string, FluentFunction> | undefined {
  const ref = useRef<{
    keys: string[];
    values: FluentFunction[];
    stable: Record<string, FluentFunction>;
  } | null>(null);

  if (!functions) {
    ref.current = null;
    return undefined;
  }

  const keys = Object.keys(functions).sort();
  const values = keys.map((key) => functions[key]);
  const current = ref.current;
  if (
    current &&
    current.keys.length === keys.length &&
    keys.every((key, index) => current.keys[index] === key && current.values[index] === values[index])
  ) {
    return current.stable;
  }

  const stable = Object.freeze(Object.fromEntries(keys.map((key, index) => [key, values[index]])));
  ref.current = { keys, values, stable };
  return stable;
}

/**
 * Names catalog entries the Fluent parser cannot read, in development only.
 *
 * `@fluent/bundle` drops an unreadable message without an error, so a catalog
 * parsed in the browser (a JSON payload handed to `FluentProvider`, an FTL
 * string a client component fetched) would render that key silently — see
 * `./catalog-integrity`. The server runtime always reports it; in the browser
 * the scan is only worth its bytes while developing. Browser bundlers replace
 * `process.env.NODE_ENV` with a literal, so in a production build this function
 * body — and with it the whole diagnostics module — is dead code the minifier
 * removes. A bundler that does not replace it keeps the check, which is the
 * harmless direction to fail in.
 */
function isCatalogText(source: unknown): source is string | readonly string[] {
  return typeof source === 'string' || isFluentSourceArray(source);
}

function normalizeProviderSource(
  source: MessageSource | FluentBundle | undefined
): string | readonly string[] | FluentBundle | undefined {
  if (source === undefined) return undefined;
  if (Array.isArray(source)) {
    const snapshot = toFluentSource(source);
    return typeof snapshot === 'string' ? snapshot : Object.freeze(snapshot);
  }
  return isJsonCatalog(source) ? toFluentSource(source) : source;
}

function isFluentBundleArray(
  value: FluentBundle | readonly FluentBundle[]
): value is readonly FluentBundle[] {
  return Array.isArray(value);
}

function warnAboutUnreadableEntries(locale: string, source: MessageSource | FluentBundle): void {
  if (process.env.NODE_ENV === 'production') return;
  if (isCatalogText(source)) {
    warnAboutDroppedEntries(locale, source);
  }
}

export interface FluentProviderProps {
  locale: string;
  /** FTL text, an array of FTL sources, a JSON catalog, or a `FluentBundle`. */
  messages: MessageSource | FluentBundle;
  fallbackLocale?: string;
  fallbackMessages?: MessageSource | FluentBundle;
  /** Serializable additional fallback catalogs, in priority order. */
  fallbackCatalogs?: readonly { locale: string; messages: MessageSource }[];
  fallbackBundles?: FluentBundle | readonly FluentBundle[];
  timeZone?: string;
  now?: Date;
  functions?: Record<string, FluentFunction>;
  defaultTranslationValues?: RichTranslationValues;
  debug?: boolean;
  /** Only resolve `namespace.key` candidates (mirrors the server option). */
  strictNamespace?: boolean;
  /** Named `Intl` presets used by `useFormatter()`. */
  formats?: Formats;
  /** Disable Fluent's bidi isolates so `t()` is safe in non-HTML sinks. */
  useIsolating?: boolean;
  /** Client-side error reporting (define inside a `'use client'` wrapper). */
  onError?: OnErrorFn;
  /** Client-side fallback rendering (define inside a `'use client'` wrapper). */
  getMessageFallback?: GetMessageFallbackFn;
  children: React.ReactNode;
}

export function FluentProvider({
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
  children,
}: FluentProviderProps) {
  // JSON catalogs are converted once per payload change; everything else passes
  // through untouched (including pre-built bundles).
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
  // Store the immutable instant rather than a mutable Date from props.
  const nowInstant = now === undefined ? undefined : Date.prototype.getTime.call(now);
  if (nowInstant !== undefined && !Number.isFinite(nowInstant)) {
    throw new Error('[next-fluent] Provider "now" must be a valid Date.');
  }

  const bundle = useMemo<FluentBundle | null>(() => {
    if (normalizedMessages === undefined) return null;
    if (isCatalogText(normalizedMessages)) {
      warnAboutUnreadableEntries(locale, normalizedMessages);
      return createFluentBundle(locale, normalizedMessages, {
        functions: stableFunctions,
        useIsolating,
        timeZone,
      });
    }
    return normalizedMessages;
  }, [locale, normalizedMessages, stableFunctions, useIsolating, timeZone]);

  const fallbackBundle = useMemo<FluentBundle | null>(() => {
    if (normalizedFallbackMessages === undefined) return null;
    const fLocale = fallbackLocale || 'en';
    if (isCatalogText(normalizedFallbackMessages)) {
      warnAboutUnreadableEntries(fLocale, normalizedFallbackMessages);
      return createFluentBundle(fLocale, normalizedFallbackMessages, {
        functions: stableFunctions,
        useIsolating,
        timeZone,
      });
    }
    return normalizedFallbackMessages;
  }, [fallbackLocale, normalizedFallbackMessages, stableFunctions, useIsolating, timeZone]);

  const resolvedFallbackBundles = useMemo<readonly FluentBundle[] | undefined>(() => {
    const resolved: FluentBundle[] = [];
    if (fallbackBundle) resolved.push(fallbackBundle);
    for (const catalog of fallbackCatalogs ?? []) {
      const source = normalizeProviderSource(catalog.messages);
      if (!isCatalogText(source)) {
        throw new TypeError('[next-fluent] Fallback catalogs must contain FTL text, source arrays, or JSON catalogs.');
      }
      warnAboutUnreadableEntries(catalog.locale, source);
      resolved.push(createFluentBundle(catalog.locale, source, {
        functions: stableFunctions,
        useIsolating,
        timeZone,
      }));
    }
    if (fallbackBundles) {
      const additional = isFluentBundleArray(fallbackBundles) ? fallbackBundles : [fallbackBundles];
      for (const candidate of additional) {
        if (candidate && !resolved.includes(candidate)) resolved.push(candidate);
      }
    }
    return resolved.length > 0 ? resolved : undefined;
  }, [fallbackBundles, fallbackBundle, fallbackCatalogs, stableFunctions, useIsolating, timeZone]);

  const value = useMemo(
    () => ({
      locale,
      bundle,
      messages:
        isCatalogText(normalizedMessages)
          ? (normalizedMessages)
          : undefined,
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
      getMessageFallback,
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
      getMessageFallback,
    ]
  );

  return React.createElement(FluentContext.Provider, { value }, children);
}

export function useLocale(defaultLocale = 'en'): string {
  const context = useContext(FluentContext);
  return context.locale ?? defaultLocale;
}

export function useTimeZone(): string {
  const context = useContext(FluentContext);
  if (context.timeZone) {
    return context.timeZone;
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
}

/** Raw catalog (FTL text) provided to the current `FluentProvider`. */
export function useMessages(): MessageSource | undefined {
  const context = useContext(FluentContext);
  return context.messages;
}

export function useFormatter(): Formatter {
  const locale = useLocale();
  const timeZone = useTimeZone();
  const context = useContext(FluentContext);
  const formats = context.formats;
  return useMemo(
    () => createFormatter({ locale, timeZone, formats }),
    [locale, timeZone, formats]
  );
}

export function useNow(options?: { updateInterval?: number }): Date {
  const context = useContext(FluentContext);
  const seed = context.now;
  // Compare instants, not Date identities. Recreating the same Date prop
  // must not reset a running clock. New provider instants are visible in
  // the render that receives them, not only after an effect.
  const [clock, setClock] = useState(() => ({ seed, instant: seed ?? 0 }));
  const interval = options?.updateInterval;
  const ticking = interval !== undefined && Number.isInteger(interval) &&
    interval > 0 && interval <= 2_147_483_647;

  useEffect(() => {
    setClock({ seed, instant: seed ?? Date.now() });
  }, [seed]);

  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setClock({ seed, instant: Date.now() }), interval);
    return () => clearInterval(timer);
  }, [seed, ticking, interval]);

  const instant = seed !== undefined && (!ticking || !Object.is(clock.seed, seed))
    ? seed : clock.instant;
  return new Date(instant);
}

export function useTranslations<Namespace extends string>(
  namespace: Namespace
): Translations<NamespaceKeys<Namespace>, NamespaceArgs<Namespace>, NamespaceAttributeArgs<Namespace>>;
export function useTranslations(): Translations;
export function useTranslations(namespace?: string): Translations {
  const context = useContext(FluentContext);
  return useMemo(
    () =>
      createTranslator(context.bundle, {
        fallbackBundles:
          context.fallbackBundles ??
          (context.fallbackBundle ? [context.fallbackBundle] : null),
        namespace,
        debug: context.debug,
        defaultTranslationValues: context.defaultTranslationValues,
        strictNamespace: context.strictNamespace,
        onError: context.onError,
        getMessageFallback: context.getMessageFallback,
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
      context.getMessageFallback,
    ]
  );
}

export function FormattedMessage({
  id,
  args,
  values,
  fallback,
  className,
  as: Component,
}: FormattedMessageProps): React.ReactNode {
  // The public props union validates the key/argument pair. The implementation
  // is a concrete React component (rather than a generic component signature),
  // while its runtime lookup only needs a string key.
  const t = useTranslations();

  if (!t.has(id)) {
    if (fallback !== undefined) return fallback;
  }

  const combinedValues: RichTranslationValues = {
    ...(args ?? {}),
    ...values,
  };

  const content = t.rich(id, combinedValues);

  if (Component) {
    return React.createElement(Component, { className }, content);
  }

  if (className) {
    return React.createElement('span', { className }, content);
  }

  return content;
}

/**
 * Locale-aware link body. It lives in the client entry so that `createNavigation`
 * can expose a hook-free wrapper that Server Components may render.
 */
type LocalizedLinkProps = Omit<
  React.ComponentPropsWithoutRef<typeof NextLink>,
  'href' | 'locale'
> & {
  navConfig: LocalizedLinkConfig;
  href: NavigationHref;
  locale?: string;
  forcePrefix?: boolean;
};

export const LocalizedLink = forwardRef<HTMLAnchorElement, LocalizedLinkProps>(
  function LocalizedLink({ navConfig, href, locale: propLocale, forcePrefix, ...rest }, ref) {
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
      prefetch:
        propLocale && !forcePrefix && domainLocalePrefix(
          navConfig.locales, navConfig.localePrefix, findLocaleDomain(navConfig.domains, targetLocale)
        ).mode !== 'always'
          ? false
          : rest.prefetch,
      ref,
    });
  }
);
LocalizedLink.displayName = 'LocalizedLink';

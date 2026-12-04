'use client';

import React, { createContext, forwardRef, useContext, useEffect, useMemo, useRef, useState } from 'react';
import NextLink from 'next/link.js';
import { domainLocalePrefix, findLocaleDomain } from './domain-routing';
import type { FluentBundle, FluentFunction } from '@fluent/bundle';
import type {
  DefaultKey,
  FluentMessages,
  FormattedMessageProps,
  Formatter,
  Formats,
  GetMessageFallbackFn,
  NamespaceArgs,
  NamespaceKeys,
  OnErrorFn,
  RichTranslationValues,
  Translations,
} from './types';
import { createFluentBundle, createTranslator } from './bundle';
import { warnAboutDroppedEntries } from './catalog-integrity';
import { isFluentSourceArray, isJsonCatalog, jsonToFluent, type MessageSource } from './catalog';
import { createFormatter } from './formatter';
import { computeSourceHash } from './cache';
import { resolveLocalizedPathname, switchLocaleHref } from './nav-url';
import type { LocalizedLinkConfig, NavigationHref } from './types';

export type { FormattedMessageProps };
export { createFormatter };

interface FluentContextValue {
  locale: string;
  bundle: FluentBundle | null;
  messages?: MessageSource;
  fallbackLocale?: string;
  fallbackBundle: FluentBundle | null;
  fallbackBundles?: readonly FluentBundle[];
  timeZone?: string;
  now?: Date;
  functions?: Record<string, FluentFunction>;
  defaultTranslationValues?: RichTranslationValues;
  debug?: boolean;
  strictNamespace?: boolean;
  formats?: Formats;
  onError?: OnErrorFn;
  getMessageFallback?: GetMessageFallbackFn;
}

const FluentContext = createContext<FluentContextValue>({
  locale: 'en',
  bundle: null,
  fallbackBundle: null,
  debug: false,
});

/** Stable SSR/hydration fallback so `useNow()` never causes markup mismatch. */
const STATIC_NOW = new Date(0);

/**
 * Keeps the identity of a `functions` prop stable across renders.
 *
 * `getCachedFluentBundle` disables the bundle cache whenever custom functions
 * are present, and the provider memoizes on the `functions` reference — so the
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
  const current = ref.current;
  if (
    current &&
    current.keys.length === keys.length &&
    keys.every((key, index) => current.keys[index] === key && current.values[index] === functions[key])
  ) {
    return current.stable;
  }

  const stable = { ...functions };
  ref.current = { keys, values: keys.map((key) => functions[key]), stable };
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
  if (Array.isArray(source) && !isFluentSourceArray(source)) {
    throw new TypeError('[next-fluent] Catalog arrays must contain only FTL source strings.');
  }
  return isJsonCatalog(source) ? jsonToFluent(source) : source;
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

  // The hash is derived from `normalizedMessages`; the raw prop is only checked
  // for its shape, which cannot change without the normalized value changing.
  const messagesKey = useMemo(
    () =>
      isCatalogText(normalizedMessages)
        ? computeSourceHash(normalizedMessages)
        : null,
    [normalizedMessages]
  );

  const fallbackMessagesKey = useMemo(
    () =>
      isCatalogText(normalizedFallbackMessages)
        ? computeSourceHash(normalizedFallbackMessages)
        : null,
    [normalizedFallbackMessages]
  );

  // Bundles are keyed by a content hash, so an equal-but-new string reference
  // does not rebuild the catalog on every render.
  const bundleIdentity = messagesKey ?? normalizedMessages;
  const fallbackBundleIdentity = fallbackMessagesKey ?? normalizedFallbackMessages;

  const bundle = useMemo<FluentBundle | null>(() => {
    if (!normalizedMessages) return null;
    if (isCatalogText(normalizedMessages)) {
      warnAboutUnreadableEntries(locale, normalizedMessages);
      return createFluentBundle(locale, normalizedMessages, {
        functions: stableFunctions,
        useIsolating,
      });
    }
    return normalizedMessages;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, bundleIdentity, stableFunctions, useIsolating]);

  const fallbackBundle = useMemo<FluentBundle | null>(() => {
    if (!normalizedFallbackMessages) return null;
    const fLocale = fallbackLocale || 'en';
    if (isCatalogText(normalizedFallbackMessages)) {
      warnAboutUnreadableEntries(fLocale, normalizedFallbackMessages);
      return createFluentBundle(fLocale, normalizedFallbackMessages, {
        functions: stableFunctions,
        useIsolating,
      });
    }
    return normalizedFallbackMessages;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallbackLocale, fallbackBundleIdentity, stableFunctions, useIsolating]);

  const resolvedFallbackBundles = useMemo<readonly FluentBundle[] | undefined>(() => {
    if (fallbackBundles) {
      return isFluentBundleArray(fallbackBundles) ? fallbackBundles : [fallbackBundles];
    }
    if (fallbackBundle) {
      return [fallbackBundle];
    }
    return undefined;
  }, [fallbackBundles, fallbackBundle]);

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
      now,
      functions: stableFunctions,
      defaultTranslationValues,
      debug,
      strictNamespace,
      formats,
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
      now,
      stableFunctions,
      defaultTranslationValues,
      debug,
      strictNamespace,
      formats,
      onError,
      getMessageFallback,
    ]
  );

  return React.createElement(FluentContext.Provider, { value }, children);
}

export function useLocale(): string {
  const context = useContext(FluentContext);
  return context.locale;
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
  const contextNow = context.now;
  // A fixed, server/client-stable instant keeps hydration consistent. Without
  // a provider-supplied `now`, the live clock starts ticking after mount.
  const [now, setNow] = useState<Date>(() => contextNow ?? STATIC_NOW);
  const interval = options?.updateInterval;

  useEffect(() => {
    if (contextNow) {
      setNow(contextNow);
    } else {
      setNow(new Date());
    }
  }, [contextNow]);

  useEffect(() => {
    if (!interval || interval <= 0) return;
    const timer = setInterval(() => setNow(new Date()), interval);
    return () => clearInterval(timer);
  }, [interval]);

  return now;
}

export function useTranslations<Namespace extends string>(
  namespace: Namespace
): Translations<NamespaceKeys<Namespace>, NamespaceArgs<Namespace>>;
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

export function FormattedMessage<
  Key extends DefaultKey = DefaultKey,
  ArgsMap extends object = FluentMessages
>({
  id,
  args,
  values,
  fallback,
  className,
  as: Component,
}: FormattedMessageProps<Key, ArgsMap>): React.ReactNode {
  // The public props type already validates the key/argument pair. The runtime
  // lookup only needs a string key; keeping it broad avoids leaking the
  // unresolved distributive conditional type into this implementation under TS 7.
  const t = useTranslations() as Translations<string, ArgsMap>;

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
    const currentLocale = useLocale();
    const targetLocale = propLocale ?? currentLocale ?? navConfig.defaultLocale;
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

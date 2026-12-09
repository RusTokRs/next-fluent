import type { FluentBundle, FluentFunction } from '@fluent/bundle';
import type {
  DefaultKey,
  Formatter,
  Formats,
  FluentMessages,
  GetMessageFallbackFn,
  GetTranslationsOptions,
  OnErrorFn,
  RequestConfigFn,
  RequestConfigResult,
  RichTranslationValues,
  Translations,
  NamespaceArgs,
  NamespaceKeys,
  NamespaceSelection,
} from './types';
import { createFluentBundle, createTranslator } from './bundle';
import { warnAboutDroppedEntries } from './catalog-integrity';
import { isFluentSourceArray, isJsonCatalog, toFluentSource, type MessageSource } from './catalog';
import { createFormatter } from './formatter';
import {
  canonicalizeLocale,
  matchSupportedLocale,
  resolveAcceptLanguage,
  validateI18nConfig,
} from './utils';
import { cache } from 'react';
import { getRequestStore, isRequestScopeActive } from './request-store';
import {
  namespaceSelectionCacheKey,
  namespaceSelectionFromCacheKey,
  normalizeNamespaceSelection,
} from './namespace-selection';
import { snapshotRichTranslationValues, snapshotTranslationOptions, validateFallbackLocale } from './translation-options';
import { cloneFormats, snapshotRequestConfigResult } from './request-config-snapshot';
import { resolveStoredRequestLocale } from './request-locale';

let globalConfigFn: RequestConfigFn | null = null;
let globalLocales: readonly string[] = ['en'];
let globalDefaultLocale: string = 'en';
let globalLocalesConfigured = false;

const VALID_SERVER_COOKIE_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

function snapshotServerLocales(locales: unknown): readonly string[] | undefined {
  if (locales === undefined) return undefined;
  if (!Array.isArray(locales) || locales.length === 0) {
    throw new Error('[next-fluent] "locales" must be a non-empty array.');
  }
  const entries: readonly unknown[] = locales;
  const snapshot: string[] = [];
  for (let index = 0; index < entries.length; index++) {
    const locale = entries[index];
    if (!Object.hasOwn(entries, index) || typeof locale !== 'string') {
      throw new Error('[next-fluent] "locales" must contain only locale strings.');
    }
    snapshot.push(locale);
  }
  return snapshot;
}

function snapshotServerCookieNames(cookieNames: unknown): readonly string[] | undefined {
  if (cookieNames === undefined) return undefined;
  if (!Array.isArray(cookieNames)) {
    throw new Error('[next-fluent] "cookieNames" must be an array of valid HTTP cookie names.');
  }
  const names: readonly unknown[] = cookieNames;
  const snapshot: string[] = [];
  for (let index = 0; index < names.length; index++) {
    const name = names[index];
    if (!Object.hasOwn(names, index) || typeof name !== 'string' || !VALID_SERVER_COOKIE_NAME.test(name)) {
      throw new Error('[next-fluent] "cookieNames" must contain only valid HTTP cookie names.');
    }
    snapshot.push(name);
  }
  return snapshot;
}

export interface ServerI18nOptions {
  locales?: readonly string[];
  defaultLocale?: string;
  cookieName?: string;
  cookieNames?: readonly string[];
  headerName?: string;
}

/**
 * Establishes the locales the server side negotiates against.
 *
 * Validates the pair that will be in force after the call, the way every other
 * configuration entry point in the package does (`defineRouting`,
 * `createNavigation` and the middleware all run `validateI18nConfig`). This one
 * used to accept anything, and it is the entry point that decides which locale
 * a Server Component renders — so its silence was expensive:
 *
 * - `configureServerI18n({ locales: ['ru', 'de'] })`, with no `defaultLocale`,
 *   left the default at `'en'`. Every request whose locale was not pinned by
 *   `setRequestLocale`, a header or a cookie then resolved to a locale the app
 *   does not ship, `loadMessages('en')` found nothing, and the page rendered its
 *   own keys as text — with no warning anywhere.
 * - `defaultLocale: 'not a tag'` was stored verbatim and surfaced much later as
 *   `[next-fluent] Request config returned an invalid locale.`, blaming the
 *   request config for a value the caller passed here.
 *
 * Both are configuration errors, so both are rejected at the call site, which
 * is module scope and therefore fails on the first run rather than in
 * production.
 */
export function configureServerI18n(config: {
  locales?: readonly string[];
  defaultLocale?: string;
}): void {
  const suppliedLocales = snapshotServerLocales(config.locales);
  const localesProvided = suppliedLocales !== undefined;
  const locales = suppliedLocales ?? globalLocales;
  const defaultLocale = config.defaultLocale !== undefined ? config.defaultLocale : globalDefaultLocale;

  if (localesProvided || globalLocalesConfigured) {
    // Checks that every tag canonicalizes, that no two spellings claim one
    // locale, and that the default is one of them.
    validateI18nConfig({ locales, defaultLocale });
  } else if (config.defaultLocale !== undefined && !canonicalizeLocale(config.defaultLocale)) {
    // No locale list exists yet, so only the tag itself can be checked.
    throw new Error(
      `[next-fluent] Invalid "defaultLocale": ${JSON.stringify(config.defaultLocale)}`
    );
  }

  if (localesProvided) {
    globalLocales = Object.freeze(locales);
    globalLocalesConfigured = true;
  }
  globalDefaultLocale = (localesProvided || globalLocalesConfigured)
    ? matchSupportedLocale(defaultLocale, locales) ?? defaultLocale
    : canonicalizeLocale(defaultLocale) ?? defaultLocale;
}

export function setRequestConfig(fn: RequestConfigFn): RequestConfigFn {
  globalConfigFn = fn;
  return fn;
}

export function getRequestConfig(): RequestConfigFn | null {
  return globalConfigFn;
}

function mergeFluentFunctions(
  base?: Record<string, FluentFunction>,
  overrides?: Record<string, FluentFunction>
): Record<string, FluentFunction> | undefined {
  if (!base || Object.keys(base).length === 0) return overrides;
  if (!overrides || Object.keys(overrides).length === 0 || base === overrides) return base;
  return { ...base, ...overrides };
}

/**
 * Builds a request bundle, reporting entries the FTL parser silently dropped.
 *
 * `@fluent/bundle` skips a message it cannot parse without a trace, so the only
 * symptom is a MISSING_MESSAGE for a key the catalog defines. Every catalog the
 * server runtime renders comes through here, which is also where the catalog is
 * parsed for the first time in a Next.js request.
 */
function createServerBundle(
  locale: string,
  source: MessageSource,
  options: { functions?: Record<string, FluentFunction>; useIsolating?: boolean }
): FluentBundle {
  const normalized = toFluentSource(source);
  warnAboutDroppedEntries(locale, normalized);
  return createFluentBundle(locale, normalized, options);
}

// `getRequestStore` stays part of this module's public surface: the request
// store itself now lives in `request-store.ts` so the navigation helpers can
// read the request locale without importing this (server-only) module.
export { getRequestStore, type RequestStore } from './request-store';

export function setRequestLocale(locale: string, locales?: readonly string[]): void {
  const canonical = canonicalizeLocale(locale);
  if (!canonical) throw new Error('[next-fluent] Invalid request locale.');
  const suppliedLocales = snapshotServerLocales(locales);
  if (suppliedLocales !== undefined) {
    validateI18nConfig({ locales: suppliedLocales, defaultLocale: suppliedLocales[0] });
  }
  const allowed = suppliedLocales ?? (globalLocalesConfigured ? globalLocales : undefined);
  const matched = allowed ? matchSupportedLocale(canonical, allowed) : canonical;
  if (!matched) throw new Error(`[next-fluent] Unsupported request locale: ${canonical}`);

  if (!isRequestScopeActive()) {
    // Silently dropping the locale here turns into a prerendered page served in
    // the default language — far harder to debug than an error at the call site.
    const message =
      `[next-fluent] setRequestLocale("${canonical}") was called outside a request scope, ` +
      'so the locale cannot be stored. Call it while rendering a page, layout, ' +
      'generateMetadata or generateStaticParams entry — not at module scope.';
    if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
      throw new Error(message);
    }
    console.warn(message);
    return;
  }

  getRequestStore().locale = matched;
}

export async function getLocale(options?: ServerI18nOptions): Promise<string> {
  if (options !== undefined) {
    if (typeof options !== 'object' || options === null || Array.isArray(options)) {
      throw new Error('[next-fluent] getLocale options must be a plain object.');
    }
    const prototype: unknown = Object.getPrototypeOf(options);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error('[next-fluent] getLocale options must be a plain object.');
    }
  }

  // Capture own option values and clone caller-owned arrays before the first
  // await. Validation and request resolution must use the exact same snapshot.
  const suppliedLocales: unknown = options !== undefined && Object.hasOwn(options, 'locales')
    ? options.locales
    : undefined;
  const suppliedDefaultLocale = options !== undefined && Object.hasOwn(options, 'defaultLocale')
    ? options.defaultLocale
    : undefined;
  const suppliedCookieName = options !== undefined && Object.hasOwn(options, 'cookieName')
    ? options.cookieName
    : undefined;
  const suppliedCookieNames: unknown = options !== undefined && Object.hasOwn(options, 'cookieNames')
    ? options.cookieNames
    : undefined;
  const suppliedHeaderName = options !== undefined && Object.hasOwn(options, 'headerName')
    ? options.headerName
    : undefined;

  const requestedLocales = snapshotServerLocales(suppliedLocales);
  const requestedCookieNames = snapshotServerCookieNames(suppliedCookieNames);
  const allowedLocales = requestedLocales ?? (
    globalLocalesConfigured && globalLocales.length > 0 ? globalLocales : undefined
  );
  const requestedDefaultLocale = suppliedDefaultLocale === undefined
    ? globalDefaultLocale
    : suppliedDefaultLocale;

  if (options !== undefined) {
    validateI18nConfig({
      locales: allowedLocales ?? [requestedDefaultLocale],
      defaultLocale: requestedDefaultLocale,
      cookieName: suppliedCookieName,
      headerName: suppliedHeaderName,
    });
  }

  // Resolve aliases to the exact spelling configured in the allow-list. When
  // no list exists yet, use the canonical BCP 47 spelling instead of returning
  // an underscore or casing alias as the active locale.
  const defLocale = allowedLocales
    ? matchSupportedLocale(requestedDefaultLocale, allowedLocales) ?? requestedDefaultLocale
    : canonicalizeLocale(requestedDefaultLocale) ?? requestedDefaultLocale;

  const store = getRequestStore();
  const resolveStoredLocale = (): string | undefined =>
    resolveStoredRequestLocale(store.locale, allowedLocales ?? globalLocales, requestedLocales);
  const storedLocale = resolveStoredLocale();
  if (storedLocale !== undefined) return storedLocale;

  const headerKey = suppliedHeaderName ?? 'x-next-locale';
  const cookieList = requestedCookieNames ?? [
    ...(suppliedCookieName ? [suppliedCookieName] : []),
    'NEXT_LOCALE',
  ];

  let headerStore: { get(name: string): string | null } | undefined;
  let cookieStore: { get(name: string): { value: string } | undefined } | undefined;
  try {
    const { headers, cookies } = await import('next/headers.js').catch(() => import('next/headers'));
    headerStore = await headers();
    cookieStore = await cookies();
  } catch {
    // Outside request context (e.g. build time or static export)
  }

  // This check deliberately sits outside the request-API catch: an explicit
  // locale that conflicts with this call's allow-list must remain an error.
  // A sibling may have called setRequestLocale() while headers/cookies awaited.
  const concurrentStoredLocale = resolveStoredLocale();
  if (concurrentStoredLocale !== undefined) return concurrentStoredLocale;

  if (headerStore && cookieStore) {
    // 1. Primary effective header with allow-list validation
    const rawHeader = headerStore.get(headerKey);
    if (allowedLocales) {
      const validHeaderLocale = matchSupportedLocale(rawHeader, allowedLocales);
      if (validHeaderLocale) {
        store.locale = validHeaderLocale;
        return validHeaderLocale;
      }
    } else if (rawHeader) {
      const canonical = canonicalizeLocale(rawHeader);
      if (canonical) {
        store.locale = canonical;
        return canonical;
      }
    }

    // 2. Cookies with allow-list validation
    for (const cName of cookieList) {
      const cVal = cookieStore.get(cName)?.value;
      if (allowedLocales) {
        const validCookieLocale = matchSupportedLocale(cVal, allowedLocales);
        if (validCookieLocale) {
          store.locale = validCookieLocale;
          return validCookieLocale;
        }
      } else if (cVal) {
        const canonical = canonicalizeLocale(cVal);
        if (canonical) {
          store.locale = canonical;
          return canonical;
        }
      }
    }

    // 3. Accept-Language with allow-list negotiation
    const acceptLang = headerStore.get('accept-language');
    if (acceptLang && allowedLocales) {
      const resolved = resolveAcceptLanguage(acceptLang, allowedLocales, defLocale);
      if (resolved) {
        store.locale = resolved;
        return resolved;
      }
    }
  }

  store.locale = defLocale;
  return defLocale;
}
function isRequestConfigFn(value: unknown): value is RequestConfigFn {
  return typeof value === 'function';
}

async function resolveConfigFn(): Promise<RequestConfigFn | null> {
  if (globalConfigFn) return globalConfigFn;

  try {
    // Dynamically attempt to load plugin-aliased configuration if present.
    // @ts-expect-error Virtual alias created by next-fluent plugin
    const mod: unknown = await import('@rustokrs/next-fluent/config');
    const candidate =
      typeof mod === 'object' && mod !== null && 'default' in mod
        ? mod.default
        : undefined;
    if (!isRequestConfigFn(candidate)) {
      throw new TypeError(
        '[next-fluent] The aliased request configuration must have a default function export.'
      );
    }
    globalConfigFn = candidate;
    return candidate;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error';
    const hasPackagePathErrorCode =
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED';
    const missingAlias = (
      /@rustokrs\/next-fluent\/config/.test(message) ||
      (message.includes('./config') && hasPackagePathErrorCode)
    ) && /not found|not exported|not defined|Cannot resolve|Can't resolve/i.test(message);
    if (!missingAlias) {
      throw new Error('[next-fluent] Failed to load request configuration.', { cause: error });
    }
  }

  return null;
}

/**
 * Request-scoped dedupe of config loader invocations. `cache()` memoizes within
 * a React request/render scope, so repeated `getTranslations()` calls in one
 * request run `loadMessages` once per (loader, locale, namespace selection) — including the
 * instance-scoped loaders used by `createI18n`.
 */
const runConfigFn = cache(
  (fn: RequestConfigFn, locale: string, namespaceKey: string): Promise<RequestConfigResult> => {
    const namespace = namespaceSelectionFromCacheKey(namespaceKey);
    return Promise.resolve()
      .then(() => fn({ locale, namespace }))
      // Capture application-owned mutable data once per request-config cache
      // key. Subsequent consumers receive independent copies from loadConfig.
      .then((result) => snapshotRequestConfigResult(result) as RequestConfigResult);
  }
);

/**
 * Shared request-store defaults belong to the locale the current render is
 * actually serving. A component may load another locale for a language switcher
 * or shared widget; that config must remain a return value, not become ambient
 * state for the rest of the request.
 */
function isCurrentRequestLocale(locale: string): boolean {
  if (!isRequestScopeActive()) return false;
  const requestLocale = getRequestStore().locale;
  const canonical = canonicalizeLocale(locale);
  return requestLocale !== undefined && canonical !== undefined &&
    canonical === canonicalizeLocale(requestLocale);
}

async function loadConfig(
  locale: string,
  override?: RequestConfigFn,
  namespace?: NamespaceSelection
): Promise<RequestConfigResult> {
  // Locale values may originate in route params or explicit public API options.
  // Validate them before invoking application code: request configs commonly
  // use the locale to construct a catalog file path.
  if (!canonicalizeLocale(locale)) {
    throw new Error('[next-fluent] Invalid request locale.');
  }
  const namespaceKey = namespaceSelectionCacheKey(namespace);
  const configFn = override ?? await resolveConfigFn();
  if (!configFn) return { locale, messages: '' };
  // Never expose the React-cached snapshot itself: getMessages() and
  // getRequestConfigSnapshot() return caller-visible data, while later
  // translations in this render must continue to see the original config.
  const result = snapshotRequestConfigResult(
    await runConfigFn(configFn, locale, namespaceKey)
  ) as RequestConfigResult;
  if (
    !result ||
    (typeof result.messages !== 'string' &&
      !isFluentSourceArray(result.messages) &&
      !isJsonCatalog(result.messages))
  ) {
    throw new Error(
      '[next-fluent] Request config must return messages as FTL text, an array of FTL sources, or a JSON catalog object.'
    );
  }
  const resultLocale = result.locale === undefined ? undefined : canonicalizeLocale(result.locale);
  if (result.locale !== undefined && !resultLocale) {
    throw new Error('[next-fluent] Request config returned an invalid locale.');
  }
  // Validate fallback configuration before publishing any request-store defaults.
  validateFallbackLocale(result.fallbackLocale);
  if (result.fallbackMessages !== undefined &&
      typeof result.fallbackMessages !== 'string' &&
      !isFluentSourceArray(result.fallbackMessages) &&
      !isJsonCatalog(result.fallbackMessages)) {
    throw new Error('[next-fluent] Request config "fallbackMessages" must be FTL text, an array of FTL sources, or a JSON catalog object.');
  }
  const normalizedResult =
    resultLocale !== undefined && resultLocale !== result.locale
      ? { ...result, locale: resultLocale }
      : result;
  const effectiveLocale = normalizedResult.locale ?? locale;
  // A missing translation in a request locale falls back to the application's
  // default catalog. An explicit fallbackLocale remains authoritative.
  const effectiveFallbackLocale = normalizedResult.fallbackLocale ??
    (normalizedResult.fallbackMessages !== undefined ||
      canonicalizeLocale(effectiveLocale)?.toLowerCase() !== canonicalizeLocale(globalDefaultLocale)?.toLowerCase()
      ? globalDefaultLocale
      : undefined);
  const resolvedResult = normalizedResult.fallbackLocale === undefined && effectiveFallbackLocale !== undefined
    ? { ...normalizedResult, fallbackLocale: effectiveFallbackLocale }
    : normalizedResult;
  if (
    normalizedResult.now !== undefined &&
    (!(normalizedResult.now instanceof Date) || !Number.isFinite(normalizedResult.now.getTime()))
  ) {
    throw new Error('[next-fluent] Request config "now" must be a valid Date.');
  }
  // Instance-scoped loaders and configs for other locales must not leak
  // side-channel values into the active request's shared store.
  if (!override && isCurrentRequestLocale(effectiveLocale)) {
    const store = getRequestStore();
    store.defaultTranslationValues ??= snapshotRichTranslationValues(normalizedResult.defaultTranslationValues);
    store.timeZone ??= normalizedResult.timeZone;
    if (store.now === undefined && normalizedResult.now !== undefined) {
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

export async function getMessages(localeArg?: string): Promise<MessageSource> {
  const locale = localeArg === undefined ? await getLocale() : localeArg;
  return (await loadConfig(locale)).messages;
}

/**
 * Return caller-owned copies of request config data. The public `functions`
 * map is mutable, but changing it never changes the frozen private function
 * table or cached translations used by this request.
 */
export async function getRequestConfigSnapshot(
  localeArg?: string,
  namespace?: NamespaceSelection
): Promise<RequestConfigResult & {
  locale: string;
  timeZone: string;
  now: Date;
}> {
  // Normalize before locale detection yields: callers may pass a mutable namespace array.
  const selectedNamespace = normalizeNamespaceSelection(namespace);
  const requestedLocale = localeArg === undefined ? await getLocale() : localeArg;
  const result = await loadConfig(requestedLocale, undefined, selectedNamespace);
  const store = getRequestStore();
  const locale = (result.locale && canonicalizeLocale(result.locale)) || requestedLocale;
  const belongsToRequest = isCurrentRequestLocale(locale);
  const timeZone = result.timeZone ?? (
    belongsToRequest ? store.timeZone ?? getTimeZone() : getSystemTimeZone()
  );
  const configuredNow = result.now ?? (
    belongsToRequest ? store.now ?? getNow() : new Date()
  );
  const now = new Date(configuredNow.getTime());
  // A snapshot for another locale is a read-only side query. It may report its
  // own zone and instant to the caller, but must not replace the active request
  // values consumed by synchronous helpers later in this render.
  if (belongsToRequest) {
    store.timeZone = timeZone;
    store.now = new Date(now.getTime());
  }
  return {
    ...result,
    defaultTranslationValues: snapshotRichTranslationValues(result.defaultTranslationValues),
    functions: result.functions ? { ...result.functions } : undefined,
    formats: cloneFormats(result.formats),
    locale,
    timeZone,
    now,
  };
}

function getSystemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
}

export function getTimeZone(): string {
  const store = getRequestStore();
  if (store.timeZone) return store.timeZone;
  return getSystemTimeZone();
}

export function getNow(): Date {
  const store = getRequestStore();
  store.now ??= new Date();
  return new Date(store.now.getTime());
}

export async function getFormatter(options?: {
  locale?: string;
  timeZone?: string;
}): Promise<Formatter> {
  // Capture both caller-owned values before locale/config loading can await.
  const requestedLocale = options?.locale;
  const requestedTimeZone = options?.timeZone;
  const locale = requestedLocale === undefined ? await getLocale() : requestedLocale;
  const config = await loadConfig(locale);
  const effectiveLocale = config.locale ?? locale;
  const store = getRequestStore();
  const requestDefaults = isCurrentRequestLocale(effectiveLocale) ? store : undefined;
  const timeZone = requestedTimeZone ?? config.timeZone ??
    requestDefaults?.timeZone ?? getSystemTimeZone();
  return createFormatter({
    locale: effectiveLocale,
    timeZone,
    formats: config.formats ?? requestDefaults?.formats,
  });
}

export function getStaticParams(locales?: readonly string[]): { locale: string }[] {
  // Preserve the established empty-array default, but reject malformed
  // explicit lists instead of mapping caller-controlled or inherited entries.
  const list = Array.isArray(locales) && locales.length === 0
    ? globalLocales
    : snapshotServerLocales(locales) ?? globalLocales;
  validateI18nConfig({ locales: list, defaultLocale: list[0] });
  return list.map((locale) => ({ locale }));
}

/**
 * Named `Intl` presets resolved for the current locale, even before translations
 * or a provider have been loaded.
 */
export async function getFormats(): Promise<Formats | undefined> {
  const store = getRequestStore();
  if (store.formats) return cloneFormats(store.formats);
  const locale = await getLocale();
  const config = await loadConfig(locale);
  return cloneFormats(config.formats ?? store.formats);
}

export interface ForLocaleOptions {
  messages?: MessageSource;
  fallbackLocale?: string;
  fallbackLocales?: readonly string[];
  fallbackMessages?: MessageSource;
  defaultTranslationValues?: RichTranslationValues;
  namespace?: string;
  debug?: boolean;
  strictNamespace?: boolean;
  functions?: Record<string, FluentFunction>;
  /** Disable Fluent's U+2068/U+2069 bidi isolates for non-HTML sinks. */
  useIsolating?: boolean;
  onError?: OnErrorFn;
  getMessageFallback?: GetMessageFallbackFn;
  /** Instance-scoped request loader used by createI18n. */
  requestConfig?: RequestConfigFn;
}

export function forLocale<Namespace extends string>(
  locale: string,
  namespace: Namespace
): Promise<Translations<NamespaceKeys<Namespace>, NamespaceArgs<Namespace>>>;
export function forLocale<
  Key extends string = DefaultKey,
  ArgsMap extends object = FluentMessages
>(
  locale: string,
  options?: string | ForLocaleOptions
): Promise<Translations<Key, ArgsMap>>;
export async function forLocale(
  locale: string,
  options?: string | ForLocaleOptions
): Promise<Translations> {
  let namespace: string | undefined;
  let fallbackLocale: string | undefined;
  let fallbackLocales: readonly string[] | undefined;
  let fallbackMessages: MessageSource | undefined;
  let explicitMessages: MessageSource | undefined;
  let defaultTranslationValues: RichTranslationValues | undefined;
  let debug = false;
  let strictNamespace: boolean | undefined;
  let customFunctions: Record<string, FluentFunction> | undefined;
  let requestConfig: RequestConfigFn | undefined;
  let useIsolating: boolean | undefined;
  let onError: OnErrorFn | undefined;
  let getMessageFallback: GetMessageFallbackFn | undefined;
  const snapshot = options && typeof options === 'object'
    ? snapshotTranslationOptions(options)
    : options;

  if (typeof snapshot === 'string') {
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

  // Translators accept a single namespace, unlike provider catalog selection.
  // Reject malformed JavaScript callers before reaching a loader or .trim().
  if (namespace !== undefined && typeof namespace !== 'string') {
    throw new TypeError('[next-fluent] Translator "namespace" must be a single string.');
  }
  // Validate the raw string before trimming can hide control characters,
  // even when explicit messages bypass the request loader.
  namespaceSelectionCacheKey(namespace);
  namespace = namespace?.trim() || undefined;
  const store = getRequestStore();
  const config = explicitMessages !== undefined
    ? undefined
    : await loadConfig(locale, requestConfig, namespace);
  const effectiveLocale = config?.locale ?? locale;
  fallbackLocale ??= config?.fallbackLocale;
  fallbackMessages ??= config?.fallbackMessages;
  if (fallbackLocale === undefined && fallbackMessages !== undefined) {
    // A direct fallback catalog is associated with the configured default
    // locale unless the caller explicitly names another fallbackLocale.
    fallbackLocale = globalDefaultLocale;
  } else if (
    fallbackLocale === undefined &&
    (requestConfig !== undefined || globalConfigFn !== null) &&
    canonicalizeLocale(effectiveLocale)?.toLowerCase() !== canonicalizeLocale(globalDefaultLocale)?.toLowerCase()
  ) {
    // Explicit messages bypass loadConfig(), but still inherit the default
    // catalog whenever a request loader is available.
    fallbackLocale = globalDefaultLocale;
  }
  const requestDefaults = !requestConfig && isCurrentRequestLocale(effectiveLocale) ? store : undefined;
  defaultTranslationValues ??= config?.defaultTranslationValues ?? requestDefaults?.defaultTranslationValues;
  strictNamespace ??= config?.strictNamespace ?? requestDefaults?.strictNamespace;
  useIsolating ??= config?.useIsolating ?? requestDefaults?.useIsolating;
  onError ??= config?.onError ?? requestDefaults?.onError;
  getMessageFallback ??= config?.getMessageFallback ?? requestDefaults?.getMessageFallback;
  const mergedFunctions = mergeFluentFunctions(config?.functions, customFunctions);
  const bundleOptions = { functions: mergedFunctions, useIsolating };
  const messageSource = explicitMessages !== undefined ? explicitMessages : config?.messages ?? '';
  // Bundle identity, exact source equality, function identities, LRU bounds and
  // clearBundleCache() invalidation all belong to the shared bundle cache.
  // A second request-store Map bypassed those guarantees and could serve stale
  // messages after a mutable source changed within the same React render.
  const bundle = createServerBundle(effectiveLocale, messageSource, bundleOptions);

  const fallbackBundleList: FluentBundle[] = [];

  // 1. Explicit fallback messages
  if (fallbackMessages !== undefined) {
    const fbLoc = fallbackLocale ?? 'en';
    fallbackBundleList.push(createServerBundle(fbLoc, fallbackMessages, bundleOptions));
  }

  // 2. Fallback locales from request/config
  // Compare canonical identities, but keep the first spelling supplied to
  // the loader. Alias duplicates and the primary locale must not be reloaded.
  const fallbacksToLoad = new Map<string, string>();
  const effectiveIdentity = canonicalizeLocale(effectiveLocale);
  const addFallback = (fallback: string): void => {
    const identity = canonicalizeLocale(fallback);
    if (identity && identity !== effectiveIdentity && !fallbacksToLoad.has(identity)) {
      fallbacksToLoad.set(identity, fallback);
    }
  };
  if (fallbackLocale !== undefined && fallbackMessages === undefined) {
    addFallback(fallbackLocale);
  }
  if (fallbackLocales) {
    for (const fb of fallbackLocales) addFallback(fb);
  }

  if (fallbacksToLoad.size > 0) {
    // Config loaders are request-memoized by (function, locale). Resolve every
    // fallback concurrently while Promise.all preserves the declared priority
    // order used by createTranslator.
    const fallbackBundles = await Promise.all(
      [...fallbacksToLoad.values()].map(async (fbLocale) => {
        const fbConfig = await loadConfig(fbLocale, requestConfig, namespace);
        const resolvedFallbackLocale = fbConfig.locale ?? fbLocale;
        const fallbackFunctions = mergeFluentFunctions(fbConfig.functions, mergedFunctions);
        return createServerBundle(resolvedFallbackLocale, fbConfig.messages, {
          functions: fallbackFunctions,
          useIsolating,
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
    getMessageFallback,
  });
}

export function getTranslations<Namespace extends string>(
  namespace: Namespace
): Promise<Translations<NamespaceKeys<Namespace>, NamespaceArgs<Namespace>>>;
export function getTranslations<
  Key extends string = DefaultKey,
  ArgsMap extends object = FluentMessages
>(
  options?: string | ({ locale?: string } & GetTranslationsOptions)
): Promise<Translations<Key, ArgsMap>>;
export async function getTranslations(
  options?: string | ({ locale?: string } & GetTranslationsOptions)
): Promise<Translations> {
  // getLocale() is asynchronous. Snapshot all caller-owned translation data
  // before awaiting locale resolution, just as forLocale() does before loading
  // request configuration.
  const snapshot = typeof options === 'object' && options
    ? snapshotTranslationOptions(options)
    : options;
  const explicitLocale = typeof snapshot === 'object' && snapshot ? snapshot.locale : undefined;
  const locale = explicitLocale === undefined ? await getLocale() : explicitLocale;
  return forLocale(locale, snapshot);
}

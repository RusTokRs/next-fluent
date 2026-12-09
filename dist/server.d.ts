import type { FluentFunction } from '@fluent/bundle';
import type { DefaultKey, Formatter, Formats, FluentMessages, GetMessageFallbackFn, GetTranslationsOptions, OnErrorFn, RequestConfigFn, RequestConfigResult, RichTranslationValues, Translations, NamespaceArgs, NamespaceAttributeArgs, NamespaceKeys, NamespaceSelection } from './types.js';
import { type MessageSource } from './catalog.js';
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
export declare function configureServerI18n(config: {
    locales?: readonly string[];
    defaultLocale?: string;
}): void;
export declare function setRequestConfig(fn: RequestConfigFn): RequestConfigFn;
export declare function getRequestConfig(): RequestConfigFn | null;
export { getRequestStore, type RequestStore } from './request-store.js';
export declare function setRequestLocale(locale: string, locales?: readonly string[]): void;
export declare function getLocale(options?: ServerI18nOptions): Promise<string>;
/** @internal Resolve an instance without publishing automatic detection globally. */
export declare function getInstanceLocale(options: ServerI18nOptions): Promise<string>;
export declare function getMessages(localeArg?: string): Promise<MessageSource>;
/** @internal Read the same isolated loader snapshot used by instance translations. */
export declare function getInstanceMessages(locale: string, loader: RequestConfigFn): Promise<MessageSource>;
/**
 * Return caller-owned copies of request config data. The public `functions`
 * map is mutable, but changing it never changes the frozen private function
 * table or cached translations used by this request.
 */
export declare function getRequestConfigSnapshot(localeArg?: string, namespace?: NamespaceSelection): Promise<RequestConfigResult & {
    locale: string;
    timeZone: string;
    now: Date;
}>;
/** @internal Read the provider's full catalog chain using one configuration. */
export declare function getRequestConfigChain(localeArg?: string, namespace?: NamespaceSelection): Promise<{
    config: RequestConfigResult & {
        locale: string;
        timeZone: string;
        now: Date;
    };
    fallbackConfigs: (RequestConfigResult & {
        locale: string;
        timeZone: string;
        now: Date;
    })[];
}>;
export declare function getTimeZone(): string;
export declare function getNow(): Date;
export declare function getFormatter(options?: {
    locale?: string;
    timeZone?: string;
}): Promise<Formatter>;
export declare function getStaticParams(locales?: readonly string[]): {
    locale: string;
}[];
/**
 * Named `Intl` presets resolved for the current locale, even before translations
 * or a provider have been loaded.
 */
export declare function getFormats(): Promise<Formats | undefined>;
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
export declare function forLocale<Namespace extends string>(locale: string, namespace: Namespace): Promise<Translations<NamespaceKeys<Namespace>, NamespaceArgs<Namespace>, NamespaceAttributeArgs<Namespace>>>;
export declare function forLocale<Key extends string = DefaultKey, ArgsMap extends object = FluentMessages>(locale: string, options?: string | ForLocaleOptions): Promise<Translations<Key, ArgsMap>>;
export declare function getTranslations<Namespace extends string>(namespace: Namespace): Promise<Translations<NamespaceKeys<Namespace>, NamespaceArgs<Namespace>, NamespaceAttributeArgs<Namespace>>>;
export declare function getTranslations<Key extends string = DefaultKey, ArgsMap extends object = FluentMessages>(options?: string | ({
    locale?: string;
} & GetTranslationsOptions)): Promise<Translations<Key, ArgsMap>>;

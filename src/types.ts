import type { FluentBundle, FluentFunction, FluentVariable } from '@fluent/bundle';
import type React from 'react';
import type { GetMessageFallbackFn, OnErrorFn } from './errors';

export type { FluentBundle, FluentVariable, FluentFunction };
export type { JsonCatalog, MessageSource } from './catalog';
import type { MessageSource } from './catalog';
export type { OnErrorFn, GetMessageFallbackFn, MessageFallbackArgs } from './errors';
export { FluentError, FluentErrorCode } from './errors';

export type NonEmptyArray<T> = readonly [T, ...T[]];

/** One namespace or a set of namespaces requested from a message loader. */
export type NamespaceSelection = string | readonly string[];

export type FluentArgs = Record<string, FluentVariable>;

export type TagRenderFn = (children: React.ReactNode) => React.ReactNode;

export type RichTranslationValues = Record<
  string,
  FluentVariable | TagRenderFn | React.ReactNode
>;

/**
 * Declaration merging target for automatic full-app type safety.
 *
 * Example:
 * ```typescript
 * declare global {
 *   interface FluentMessages extends AppMessages {}
 * }
 * ```
 */
declare global {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface FluentMessages {}
  // Separate metadata for aggregate attribute lookups, including attribute-only messages.
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface FluentMessageAttributes {}
}

type AppFluentMessages = FluentMessages;
export type { AppFluentMessages as FluentMessages };

type FluentMessageKeys = Extract<keyof FluentMessages, string>;

export type DefaultKey = FluentMessageKeys extends never ? string : FluentMessageKeys;

// The runtime joins a namespace with a dot and tries the all-dashed alias
// first. Generated declarations expose both dashed and dotted spellings.
// Match both namespace spellings without admitting unknown suffixes.
type DottedNamespace<N extends string> =
  N extends `${infer Head}-${infer Tail}` ? `${Head}.${DottedNamespace<Tail>}` : N;

type DashedNamespace<N extends string> =
  N extends `${infer Head}.${infer Tail}` ? `${Head}-${DashedNamespace<Tail>}` : N;

type NamespaceSuffix<K extends string, N extends string> =
  N extends unknown
    ? K extends `${N}.${infer Rest}`
      ? Rest
      : K extends `${N}-${infer Rest}` ? Rest : never
    : never;

type NamespaceKey<K extends string, N extends string> =
  NamespaceSuffix<K, N | DottedNamespace<N> | DashedNamespace<N>>;

export type NamespaceKeys<Namespace extends string> = FluentMessageKeys extends never
  ? string
  : NamespaceKey<FluentMessageKeys, Namespace>;

export type NamespaceArgs<Namespace extends string> = FluentMessageKeys extends never
  ? FluentArgs
  : {
      [K in FluentMessageKeys as NamespaceKey<K, Namespace>]: FluentMessages[K];
    };

export type MessageArgsFor<K extends string, ArgsMap extends object> =
  K extends keyof ArgsMap
    ? ArgsMap[K] extends Record<string, never> | undefined
      ? [args?: never]
      : [args: ArgsMap[K]]
    : [args?: FluentArgs];

type AttributeMap = keyof FluentMessageAttributes extends never ? undefined : FluentMessageAttributes;

export type NamespaceAttributeArgs<Namespace extends string> =
  AttributeMap extends undefined ? undefined : {
    [K in Extract<keyof FluentMessageAttributes, string> as NamespaceKey<K, Namespace>]: FluentMessageAttributes[K];
  };

type RichArgsFor<K extends string, ArgsMap extends object> =
  K extends keyof ArgsMap
    ? ArgsMap[K] extends Record<string, never> | undefined
      ? [values?: RichTranslationValues]
      : [values: { [P in keyof ArgsMap[K]]: ArgsMap[K][P] | React.ReactElement } & RichTranslationValues]
    : [values?: RichTranslationValues];

export interface TranslationFn<
  Key extends string = DefaultKey,
  ArgsMap extends object = AppFluentMessages,
  AttrMap extends object | undefined = AttributeMap
> {
  <K extends Key>(key: K, ...args: MessageArgsFor<K, ArgsMap>): string;
  /** Raw values, or all declared attributes when a message has no value. */
  raw<K extends Key | (AttrMap extends object ? Extract<keyof AttrMap, string> : never)>(
    key: K,
    ...args: K extends Key
      ? MessageArgsFor<K, ArgsMap>
      : MessageArgsFor<K, AttrMap extends object ? AttrMap : ArgsMap>
  ): string[] | string;
  rich<K extends Key>(key: K, ...values: RichArgsFor<K, ArgsMap>): React.ReactNode;
  /** Every attribute of a message, in declaration order. */
  attrs<K extends AttrMap extends object ? Extract<keyof AttrMap, string> : Key>(
    key: K, ...args: MessageArgsFor<K, AttrMap extends object ? AttrMap : ArgsMap>
  ): Record<string, string>;
  /** Message text with rich-text markers removed. */
  plain<K extends Key>(key: K, ...args: MessageArgsFor<K, ArgsMap>): string;
  has<K extends Key>(key: K): boolean;
}

export type Translations<
  Key extends string = DefaultKey,
  ArgsMap extends object = AppFluentMessages,
  AttrMap extends object | undefined = AttributeMap
> = TranslationFn<Key, ArgsMap, AttrMap>;

type FormattedMessageArgs<Key extends DefaultKey, ArgsMap extends object> =
  Key extends keyof ArgsMap
    ? ArgsMap[Key] extends Record<string, never> | undefined
      ? { args?: never }
      : (
          | { args: ArgsMap[Key] }
          | {
              args?: Partial<ArgsMap[Key]>;
              values: { [P in keyof ArgsMap[Key]]: ArgsMap[Key][P] | React.ReactElement } & RichTranslationValues;
            }
        )
    : { args?: FluentArgs };

export type FormattedMessageProps<
  Key extends DefaultKey = DefaultKey,
  ArgsMap extends object = AppFluentMessages
> = Key extends unknown
  ? {
      id: Key;
      values?: RichTranslationValues;
      fallback?: React.ReactNode;
      className?: string;
      as?: React.ElementType;
    } & FormattedMessageArgs<Key, ArgsMap>
  : never;

export interface FormatterOptions {
  locale: string;
  timeZone?: string;
  /** Named formats resolvable by passing a string to the formatter methods. */
  formats?: Formats;
}

/**
 * Named `Intl` option presets, addressable from the formatter methods:
 * `format.dateTime(value, 'short')`.
 */
export interface Formats {
  dateTime?: Record<string, Intl.DateTimeFormatOptions>;
  number?: Record<string, Intl.NumberFormatOptions>;
  relativeTime?: Record<string, Intl.RelativeTimeFormatOptions>;
  list?: Record<string, Intl.ListFormatOptions>;
}

export type FormatName<T> = T extends Record<infer K, unknown> ? K : never;

export interface Formatter {
  readonly locale: string;
  readonly timeZone?: string;
  dateTime(
    value: Date | number | string,
    options?: Intl.DateTimeFormatOptions | string
  ): string;
  number(value: number | bigint, options?: Intl.NumberFormatOptions | string): string;
  relativeTime(
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    options?: Intl.RelativeTimeFormatOptions | string
  ): string;
  list(value: Iterable<string>, options?: Intl.ListFormatOptions | string): string;
}

export type LocalePrefixMode = 'always' | 'as-needed' | 'never';

/** Locale → URL prefix, e.g. `{ 'en-US': '/usa', de: '/deutsch' }`. */
export type LocalePrefixes = Partial<Record<string, string>>;

/**
 * `'always' | 'as-needed' | 'never'`, or the verbose form that also maps
 * individual locales to custom URL prefixes.
 */
export type LocalePrefixConfig =
  | LocalePrefixMode
  | { mode?: LocalePrefixMode; prefixes?: LocalePrefixes };

export type Pathnames<Locales extends readonly string[] = readonly string[]> = Record<
  string,
  string | Record<Locales[number] | string, string>
>;

/** Routing rules for a host (optionally including an explicit port). */
export interface DomainConfig {
  domain: string;
  defaultLocale: string;
  locales?: readonly string[];
  /** Overrides the global localePrefix in full; omitted values inherit it. */
  localePrefix?: LocalePrefixConfig;
}

export interface NavigationConfig<Locales extends readonly string[] = readonly string[]> {
  locales: Locales;
  defaultLocale: Locales[number] | string;
  localePrefix?: LocalePrefixConfig;
  pathnames?: Pathnames<Locales>;
  domains?: readonly DomainConfig[];
  basePath?: string;
}

/** Internal link config widened across locale-specific pathname maps. */
export type LocalizedLinkConfig = Omit<NavigationConfig, 'pathnames'> & {
  pathnames?: Pathnames;
};

export interface UrlObject {
  auth?: string | null;
  hash?: string | null;
  host?: string | null;
  hostname?: string | null;
  href?: string | null;
  pathname?: string | null;
  protocol?: string | null;
  search?: string | null;
  slashes?: boolean | null;
  port?: string | number | null;
  query?: Record<string, unknown> | string | null;
}

export type Href = string | UrlObject;

// Match whole route segments, just as the runtime parser does. Keep the
// optionality and cardinality of each parameter instead of reducing the
// template to a union of names.
type RouteScalar = string | number | bigint | boolean;
type RouteSegmentParams<Segment extends string> =
  Segment extends `[[...${infer Name}]]`
    ? { [K in Name]?: RouteScalar | readonly RouteScalar[] }
    : Segment extends `[...${infer Name}]`
      ? { [K in Name]: RouteScalar | readonly [RouteScalar, ...RouteScalar[]] }
      : Segment extends `[${infer Name}]`
        ? { [K in Name]: RouteScalar }
        : Record<never, never>;
type RouteParams<Path extends string> =
  Path extends `${infer Segment}/${infer Rest}`
    ? RouteSegmentParams<Segment> & RouteParams<Rest>
    : RouteSegmentParams<Path>;
type RouteQuery<Path extends string> =
  keyof RouteParams<Path> extends never
    ? { query?: UrlObject['query'] }
    : Record<never, never> extends RouteParams<Path>
      ? { query?: RouteParams<Path> & Record<string, unknown> }
      : { query: RouteParams<Path> & Record<string, unknown> };
type RouteUrlObject<Routes extends string> = {
  [Path in Routes]: Omit<UrlObject, 'pathname' | 'query'> & {
    pathname: Path;
  } & RouteQuery<Path>;
}[Routes];
type StaticRouteKeys<Routes extends string> =
  Routes extends unknown
    ? keyof RouteParams<Routes> extends never
      ? Routes
      : never
    : never;

export type NavigationHref<Routes extends string = string> = string extends Routes
  ? Href
  : StaticRouteKeys<Routes> |
    `${StaticRouteKeys<Routes>}?${string}` |
    `${StaticRouteKeys<Routes>}#${string}` |
    `https://${string}` | `http://${string}` | `mailto:${string}` | `#${string}` |
    RouteUrlObject<Routes>;

export interface GetPathnameOptions<Routes extends string = string> {
  href: NavigationHref<Routes>;
  locale?: string;
  /** Current host, including its port. Used to select domain rules and keep same-domain URLs relative. */
  domain?: string;
  /**
   * Add the locale prefix even for the default locale, which `as-needed`
   * otherwise omits. Useful when a URL must be unambiguous regardless of the
   * visitor's stored locale. A no-op in `never`, where prefixed URLs do not
   * exist and the middleware would strip one immediately.
   */
  forcePrefix?: boolean;
}

export interface Navigation<
  Locales extends readonly string[] = readonly string[],
  Routes extends string = string
> {
  Link: React.ForwardRefExoticComponent<
    Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
      href: NavigationHref<Routes>;
      locale?: Locales[number];
      /** Force the locale prefix even for the default locale. */
      forcePrefix?: boolean;
      replace?: boolean;
      scroll?: boolean;
      prefetch?: boolean;
      children?: React.ReactNode;
      className?: string;
    } & React.RefAttributes<HTMLAnchorElement>
  >;
  usePathname: () => string;
  useRouter: () => {
    push(
      href: NavigationHref<Routes>,
      options?: { locale?: Locales[number]; scroll?: boolean; forcePrefix?: boolean }
    ): void;
    replace(
      href: NavigationHref<Routes>,
      options?: { locale?: Locales[number]; scroll?: boolean; forcePrefix?: boolean }
    ): void;
    prefetch(
      href: NavigationHref<Routes>,
      options?: { locale?: Locales[number]; forcePrefix?: boolean }
    ): void;
    back(): void;
    forward(): void;
    refresh(): void;
  };
  redirect(
    url: NavigationHref<Routes> | ({ href: NavigationHref<Routes> } & NavigationRedirectOptions<Locales>),
    options?: NavigationRedirectOptions<Locales> | 'push' | 'replace'
  ): never;
  permanentRedirect(
    url: NavigationHref<Routes> | ({ href: NavigationHref<Routes> } & NavigationRedirectOptions<Locales>),
    options?: NavigationRedirectOptions<Locales> | 'push' | 'replace'
  ): never;
  getPathname(
    options: Omit<GetPathnameOptions<Routes>, 'locale'> & { locale?: Locales[number] }
  ): string;
  /** The routing configuration this navigation was created from. */
  config: NavigationConfig;
}

export interface NavigationRedirectOptions<Locales extends readonly string[] = readonly string[]> {
  locale?: Locales[number];
  type?: 'push' | 'replace';
  forcePrefix?: boolean;
}

export interface RequestConfigParams {
  locale?: string;
  /** Namespace(s) requested by a namespaced translator or FluentServerProvider. */
  namespace?: NamespaceSelection;
}

export interface RequestConfigResult {
  locale?: string;
  /** FTL text, an array of FTL sources, or a JSON catalog object. */
  messages: MessageSource;
  fallbackLocale?: string;
  /** Additional fallback catalogs in descending priority. */
  fallbackLocales?: readonly string[];
  fallbackMessages?: MessageSource;
  defaultTranslationValues?: RichTranslationValues;
  timeZone?: string;
  now?: Date;
  functions?: Record<string, FluentFunction>;
  /** Named `Intl` presets used by `getFormatter()` / `useFormatter()`. */
  formats?: Formats;
  /**
   * Fluent inserts U+2068/U+2069 bidi isolates around placeables by default.
   * Disable them for catalogs rendered into non-HTML sinks (`<title>`, meta
   * tags, JSON APIs, plain-text emails).
   */
  useIsolating?: boolean;
  /** Report missing/unformattable messages to your own monitoring. */
  onError?: OnErrorFn;
  /** Customize the string rendered when a message cannot be resolved. */
  getMessageFallback?: GetMessageFallbackFn;
  /** Only resolve `namespace.key` candidates (never the bare key). */
  strictNamespace?: boolean;
}

export type RequestConfigFn = (
  params: RequestConfigParams
) => Promise<RequestConfigResult> | RequestConfigResult;

export interface GetTranslationsOptions {
  locale?: string;
  messages?: MessageSource;
  fallbackLocale?: string;
  fallbackLocales?: readonly string[];
  fallbackMessages?: MessageSource;
  defaultTranslationValues?: RichTranslationValues;
  namespace?: string;
  debug?: boolean;
  strictNamespace?: boolean;
  functions?: Record<string, FluentFunction>;
  useIsolating?: boolean;
  onError?: OnErrorFn;
  getMessageFallback?: GetMessageFallbackFn;
}

/** Attributes accepted when configuring the locale cookie. */
export interface LocaleCookieConfig {
  /** Cookie name. Defaults to `cookieName` (`NEXT_LOCALE`). */
  name?: string;
  maxAge?: number;
  sameSite?: 'strict' | 'lax' | 'none' | boolean;
  secure?: boolean;
  domain?: string;
  path?: string;
  httpOnly?: boolean;
  partitioned?: boolean;
  priority?: 'low' | 'medium' | 'high';
}

export interface I18nMiddlewareOptions {
  locales: readonly string[];
  defaultLocale: string;
  localePrefix?: LocalePrefixConfig;
  cookieName?: string;
  headerName?: string;
  pathnames?: Pathnames;
  domains?: readonly DomainConfig[];
  basePath?: string;
  /**
   * Host allow-list for public URLs. Required by production middleware unless
   * domains are configured (their hosts then provide the default allow-list).
   * Entries accept an optional port and a subdomain-only *. wildcard.
   */
  trustedHosts?: readonly string[];
  /**
   * Disable or customize the locale cookie. `false` disables both reading and
   * writing it; locale selection then uses the URL, Accept-Language and default
   * locale according to `localeDetection`.
   */
  localeCookie?: boolean | LocaleCookieConfig;
  /**
   * Set to `false` to ignore the locale cookie and `Accept-Language` when the
   * URL carries no locale prefix.
   */
  localeDetection?: boolean;
  /**
   * Emit `Link: <url>; rel="alternate"; hreflang="…"` response headers for the
   * localized variants of the current route. Defaults to `true`.
   */
  alternateLinks?: boolean;
}

export interface I18nConfig {
  locales: readonly string[];
  defaultLocale: string;
  localePrefix?: LocalePrefixConfig;
  cookieName?: string;
  headerName?: string;
  pathnames?: Pathnames;
  domains?: readonly DomainConfig[];
  basePath?: string;
  /** Host allow-list; production middleware requires it unless domains provide one. */
  trustedHosts?: readonly string[];
  localeCookie?: boolean | LocaleCookieConfig;
  localeDetection?: boolean;
  alternateLinks?: boolean;
  /** Load the whole catalog when namespace is omitted, or the requested namespace(s) when supplied. */
  loadMessages?: (locale: string, namespace?: NamespaceSelection) => Promise<MessageSource> | MessageSource;
}

import type { I18nMiddlewareOptions, LocaleCookieConfig } from './types';
import {
  compileTrustedHosts,
  hostMatchesTrustedList,
  matchConfiguredLocale,
  matchSupportedLocale,
  resolveAcceptLanguage,
  validateI18nConfig,
} from './utils';
import {
  localeNeedsPrefix,
  matchLocalePrefix,
  normalizeLeadingSlashes,
  normalizeLocalePrefix,
  prefixForLocale,
} from './locale-prefix';
import {
  findInternalPath,
  localizePath,
  rewriteLocalizedPath,
  validatePathnames,
  validateRouteEnvironment,
} from './route-engine';
import { buildAlternateLinksHeader } from './alternate-links';
import { snapshotRoutingConfig } from './routing';
import { domainLocalePrefix, findLocaleDomain, replaceUrlHost } from './domain-routing';

/**
 * Internal request headers used to recognize the second middleware pass that
 * Next.js performs after `NextResponse.rewrite()`. The pathname alone is not a
 * secret — a client can send any header value — so it is paired with a random
 * per-process token that only a rewrite issued by this process can carry. The
 * passes run inside one request (Next re-routes internally and re-invokes the
 * middleware in the same process), so the token is stable for both of them.
 *
 * This is not the only loop-breaker: `sec-fetch-dest` covers the router fetches
 * Next 16 performs for a client-side navigation. Requests that *do* look like
 * documents must prove they came from a rewrite, otherwise a client could pin
 * a non-canonical URL (e.g. `/en/about` while the canonical form is
 * `/about-us`) and serve the alias as a duplicate.
 */
const REWRITE_SIGNAL_HEADER = 'x-next-fluent-rewrite';
const REWRITE_TOKEN_HEADER = 'x-next-fluent-rewrite-token';
const REWRITE_SIGNAL_TOKEN = (() => {
  const crypto = globalThis.crypto;
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
  if (typeof crypto?.getRandomValues === 'function') {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  throw new Error('[next-fluent] Web Crypto is required for secure middleware rewrite signals.');
})();

/**
 * Whether `process` is usable here. The middleware also runs on Web-standard
 * platforms (and in the edge smoke test) where `process` does not exist, so it
 * must never be dereferenced unguarded.
 */
function isProductionEnvironment(): boolean {
  return typeof process !== 'undefined' && process.env?.NODE_ENV === 'production';
}

function isDevelopmentEnvironment(): boolean {
  return typeof process !== 'undefined' && process.env?.NODE_ENV === 'development';
}

let warnedAboutTrustedHosts = false;

/**
 * Emits one development-only warning when the middleware is about to build a
 * public URL without `trustedHosts`: the `Location` of a redirect and the
 * alternates of the `Link` header then take their origin from the request's own
 * `Host` header, which a proxy or a crafted request controls.
 */
function warnMissingTrustedHosts(isDevelopment: boolean): void {
  if (!isDevelopment || warnedAboutTrustedHosts) return;
  warnedAboutTrustedHosts = true;
  console.warn(
    '[next-fluent] trustedHosts is not configured, so public URLs (redirect `Location`, ' +
      "alternate `Link`) are built from the request's Host header. Set " +
      "`trustedHosts: ['example.com']` in production to reject a foreign Host with 421."
  );
}

/** `localhost`, `127.0.0.1` and `[::1]`, with or without a port. */
const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

/**
 * `example.com.` is the absolute spelling of `example.com` — the same host to
 * every resolver — and clients, health checks and proxies do send it. Comparing
 * the two spellings as different hosts rejected the absolute form with 421 and
 * silently skipped domain routing for it.
 */
export function normalizeHostForMatching(host: string): string {
  const match = /^(\[[^\]]+\]|[^:]+)(:\d+)?$/.exec(host);
  if (!match) return host;
  const hostname = match[1].endsWith('.') ? match[1].slice(0, -1) : match[1];
  return hostname + (match[2] ?? '');
}

export interface NextMiddlewareRequestLike {
  url: string;
  nextUrl: {
    pathname: string;
    search: string;
    /** Next.js exposes basePath separately from pathname. */
    basePath?: string;
  };
  cookies: {
    get(name: string): { value: string } | undefined;
    set?(name: string, value: string, options?: unknown): void;
  };
  headers: {
    get(name: string): string | null;
    forEach?(callback: (value: string, key: string) => void): void;
    entries?(): IterableIterator<[string, string]>;
  };
}

interface ResolvedCookieConfig {
  name: string;
  options: Record<string, unknown>;
}

const VALID_LOCALE_COOKIE_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

// The locale header is written to both the forwarded request and response.
// It must not replace transport, authentication, cache or routing metadata.
const RESERVED_LOCALE_HEADERS = new Set([
  'host', 'cookie', 'set-cookie', 'authorization', 'proxy-authorization',
  'www-authenticate', 'proxy-authenticate', 'accept-language', 'location',
  'link', 'vary', 'cache-control', 'pragma', 'expires', 'age', 'etag',
  'last-modified', 'connection', 'keep-alive', 'transfer-encoding', 'te',
  'trailer', 'upgrade', 'forwarded', 'origin', 'referer', 'range',
  'rsc', 'next-url', 'next-action',
]);

function validateLocaleHeaderName(name: string): void {
  const lower = name.toLowerCase();
  if (RESERVED_LOCALE_HEADERS.has(lower) ||
      /^(?:content-|sec-|access-control-|x-forwarded-|x-middleware-|x-nextjs-|next-router-|x-next-fluent-)/.test(lower)) {
    throw new Error('[next-fluent] "headerName" must not use a reserved HTTP or internal routing header.');
  }
}

function validateLocaleCookieConfig(
  localeCookie: boolean | LocaleCookieConfig | undefined
): void {
  if (localeCookie === undefined || typeof localeCookie === 'boolean') return;
  if (typeof localeCookie !== 'object' || localeCookie === null || Array.isArray(localeCookie)) {
    throw new Error('[next-fluent] "localeCookie" must be a boolean or a plain cookie-options object.');
  }
  const prototype: unknown = Object.getPrototypeOf(localeCookie);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error('[next-fluent] "localeCookie" must be a boolean or a plain cookie-options object.');
  }
  if (Object.hasOwn(localeCookie, 'name')) {
    const name = localeCookie.name;
    if (typeof name !== 'string' || !VALID_LOCALE_COOKIE_NAME.test(name)) {
      throw new Error('[next-fluent] "localeCookie.name" must be a valid HTTP cookie name.');
    }
  }
}

function resolveCookieConfig(
  localeCookie: boolean | LocaleCookieConfig | undefined,
  cookieName: string,
  isProduction: boolean
): ResolvedCookieConfig | null {
  if (localeCookie === false) return null;
  const custom = typeof localeCookie === 'object' && localeCookie !== null ? localeCookie : {};
  const name = Object.hasOwn(custom, 'name') ? custom.name : undefined;
  const rest = { ...custom };
  delete rest.name;
  return {
    name: name ?? cookieName,
    options: {
      path: '/',
      maxAge: 31536000,
      sameSite: 'lax',
      // `Secure` in production by default: the cookie only carries the chosen
      // locale, but sending it over plain HTTP is still needless exposure.
      // Overridable with `localeCookie: { secure: false }`.
      secure: isProduction,
      ...rest,
    },
  };
}

export function createI18nMiddleware(input: I18nMiddlewareOptions) {
  const options = snapshotRoutingConfig(input);
  const isProduction = isProductionEnvironment();
  const isDevelopment = isDevelopmentEnvironment();
  validateI18nConfig(options);
  validateLocaleCookieConfig(options.localeCookie);
  validatePathnames(options.locales, options.pathnames);
  validateRouteEnvironment(options.locales, options.domains, options.basePath);

  const {
    locales: allLocales,
    defaultLocale: rawDefaultLocale,
    cookieName = 'NEXT_LOCALE',
    headerName = 'x-next-locale',
    pathnames,
    domains,
    basePath = '',
    trustedHosts,
    localeDetection = true,
    alternateLinks = true,
  } = options;

  validateLocaleHeaderName(headerName);

  // Production must never derive public redirect/alternate origins from an
  // arbitrary request Host. Explicit trustedHosts wins; configured domains are
  // a safe production default for multi-domain applications.
  const domainHostEntries = domains?.map((domain) => domain.domain);
  const domainHostPatterns = domains?.map((domain) => compileTrustedHosts([domain.domain])!);
  const trustedHostEntries = trustedHosts ??
    (isProduction && domainHostEntries && domainHostEntries.length > 0 ? domainHostEntries : undefined);
  const trustedHostPatterns = compileTrustedHosts(trustedHostEntries);
  if (isProduction && !trustedHostPatterns) {
    throw new Error(
      '[next-fluent] "trustedHosts" is required in production unless "domains" provides the host allow-list. ' +
        'Configure trustedHosts: ["example.com"] or add domain entries. If a reverse proxy rewrites Host, ' +
        'include both the proxy-facing Host and the public forwarded host.'
    );
  }

  /**
   * With `localeDetection: false` the locale comes from the URL and middleware
   * never reads the cookie back, so the default write only put a `Set-Cookie`
   * on the first response of every visitor and made the document uncacheable
   * for no one's benefit. An explicit `localeCookie` config is an opt-in and
   * still wins — that is the supported way to keep `getLocale()` working on the
   * routes the matcher excludes.
   */
  const cookieConfig = resolveCookieConfig(
    !localeDetection && options.localeCookie === undefined ? false : options.localeCookie,
    cookieName,
    isProduction
  );
  const globalPrefixConfig = normalizeLocalePrefix(allLocales, options.localePrefix);
  const internalPrefixConfig = normalizeLocalePrefix(allLocales);
  const domainPrefixes = new Map(domains?.map((domain) => [
    domain, domainLocalePrefix(allLocales, options.localePrefix, domain),
  ]));

  // Resolve defaultLocale to its exact spelling in `locales` so that string
  // comparisons (e.g. `matchedPrefix === defaultLocale` in as-needed mode)
  // work correctly even when defaultLocale was configured with a different
  // alias (e.g. `en_US` vs `en-US`). validateI18nConfig guarantees a match.
  const configuredDefaultLocale = matchConfiguredLocale(rawDefaultLocale, allLocales) ?? rawDefaultLocale;

  return async function middleware(request: NextMiddlewareRequestLike) {
    const { NextResponse } = await import('next/server.js');

    const { pathname: rawPathname, search } = request.nextUrl;
    const requestOrigin = new URL(request.url);
    const directHost = request.headers.get('host');
    const forwardedHost = request.headers.get('x-forwarded-host');
    // Validate the supplied authority itself before falling back to Next's URL.
    // A malformed or foreign Host must not become trusted merely because the
    // backend URL happens to contain an allow-listed hostname.
    if (trustedHostPatterns && directHost !== null &&
        !hostMatchesTrustedList(directHost, requestOrigin.protocol, trustedHostPatterns)) {
      return new NextResponse(null, { status: 421 });
    }
    const trustedForwardedHost = forwardedHost && (
      normalizeHostForMatching(forwardedHost.toLowerCase()) ===
        (directHost === null ? undefined : normalizeHostForMatching(directHost.toLowerCase())) ||
      (
        domainHostPatterns?.some((patterns) =>
          hostMatchesTrustedList(forwardedHost, requestOrigin.protocol, patterns, false)
        ) === true &&
        // A domain-matching forwarded host is how a proxy that does not rewrite
        // `Host` still names the public origin — but `x-forwarded-host` is a
        // request header, so a client can send it too. Letting it choose the
        // host would hand it the very pick `trustedHosts` exists to prevent:
        // `Host: evil.com` was rejected with 421, yet `Host: evil.com` plus
        // `x-forwarded-host: <a configured domain>` was served, and the 421 was
        // then decided against the attacker-chosen host. The host the request
        // actually arrived for therefore has to be trusted on its own.
        (trustedHostPatterns === undefined ||
          (directHost !== null &&
            hostMatchesTrustedList(directHost, requestOrigin.protocol, trustedHostPatterns)))
      ) ||
      // A loopback forwarded host is what a local development proxy sends. It
      // is honoured only when the connection itself came from loopback: a
      // public request that merely claims `x-forwarded-host: localhost:3000`
      // must not make every public URL point at localhost.
      (LOOPBACK_HOST.test(forwardedHost) && directHost !== null && LOOPBACK_HOST.test(directHost))
    );
    const rawHost = trustedForwardedHost ? forwardedHost : directHost;
    if (rawHost && /^[^\s/?#@\\]+$/.test(rawHost)) {
      try {
        const parsedHost = new URL(`${requestOrigin.protocol}//${rawHost}`);
        // The header has to survive the parser unchanged, or it names something
        // else: `a.test/b` parses to host `a.test`, and `//evil.test` resolves
        // to another origin. The one difference that is *not* a different
        // authority is the scheme's default port, which the parser drops —
        // `Host: a.test:443` on an https request is the same host as `a.test`,
        // and reading it as "did not round-trip" left the origin untouched, so
        // `trustedHosts: ['a.test']` answered 421 to the site's own name.
        const defaultPort = requestOrigin.protocol === 'https:' ? '443' : '80';
        const sameAuthority =
          parsedHost.host === rawHost.toLowerCase() ||
          (parsedHost.port === '' &&
            rawHost.toLowerCase() === `${parsedHost.hostname.toLowerCase()}:${defaultPort}`);
        if (sameAuthority) replaceUrlHost(requestOrigin, parsedHost.host);
      } catch { /* Keep NextRequest's origin for an invalid Host header. */ }
    }
    const requestHost = normalizeHostForMatching(requestOrigin.host.toLowerCase());
    if (
      trustedHostPatterns &&
      !hostMatchesTrustedList(requestHost, requestOrigin.protocol, trustedHostPatterns)
    ) {
      // Misdirected/foreign Host: never emit redirects that a poisoned cache
      // could replay on the real origin.
      return new NextResponse(null, { status: 421 });
    }
    /**
     * Builds a same-origin URL for a redirect/rewrite target. A path that would
     * resolve elsewhere (protocol-relative `//host`, `\\host`, or an absolute
     * URL smuggled through the pathname) is refused rather than followed.
     */
    const requestUrl = (path: string) => {
      // Resolve against the origin, not the current request path: empty and
      // query-only targets represent the root route and must not inherit the
      // pathname being canonicalized.
      const url = new URL(normalizeLeadingSlashes(path), requestOrigin.origin);
      return url.origin === requestOrigin.origin ? url : new URL('/', requestOrigin);
    };
    // `requestHost` is normalized (lowercase, trailing dot removed), so the
    // configured spellings must be too — otherwise `domains: [{ domain:
    // 'example.com.' }]` silently stops applying to every request.
    const domain = domains?.find((item, index) => {
      const patterns = domainHostPatterns?.[index];
      return patterns
        ? hostMatchesTrustedList(requestHost, requestOrigin.protocol, patterns, false)
        : false;
    });
    const locales = domain
      ? allLocales.filter((locale) => matchConfiguredLocale(locale, domain.locales ?? [domain.defaultLocale]))
      : allLocales;
    const prefixConfig = (domain && domainPrefixes.get(domain)) || globalPrefixConfig;
    const localePrefix = prefixConfig.mode;
    const defaultLocale = matchConfiguredLocale(
      domain?.defaultLocale ?? configuredDefaultLocale,
      locales
    ) ?? configuredDefaultLocale;
    const separatedBasePath = Boolean(basePath && request.nextUrl.basePath === basePath);
    const inlineBasePath = !separatedBasePath && Boolean(basePath && (
      rawPathname === basePath || rawPathname.startsWith(`${basePath}/`)
    ));
    const hasBasePath = inlineBasePath || separatedBasePath;
    const pathname = inlineBasePath ? rawPathname.slice(basePath.length) || '/' : rawPathname;
    const withBasePath = (path: string) => hasBasePath ? `${basePath}${path}` : path;
    const publicPrefixMatch = matchLocalePrefix(pathname, locales, prefixConfig);
    const internalPrefixMatch = matchLocalePrefix(pathname, locales, internalPrefixConfig);
    const prefixMatch = publicPrefixMatch ?? internalPrefixMatch;
    const matchedPrefix = prefixMatch?.locale;
    const pathnameWithoutPrefix = prefixMatch ? prefixMatch.rest : pathname;

    /**
     * Maps a public pathname to its internal route for a locale. Slugs of
     * *other* locales are resolved too, so `/ru/about-us` (the `en` slug) still
     * reaches `app/[locale]/about` instead of 404-ing.
     */
    const internalPath = (locale: string, externalPath: string) => {
      // An identity mapping is still a successful route match. Do not let a
      // different locale's public slug reinterpret that route.
      if (findInternalPath(externalPath, locale, pathnames, false)) {
        return rewriteLocalizedPath(externalPath, locale, pathnames);
      }
      for (const candidate of allLocales) {
        if (candidate === locale) continue;
        if (findInternalPath(externalPath, candidate, pathnames, false)) {
          return rewriteLocalizedPath(externalPath, candidate, pathnames);
        }
      }
      return externalPath;
    };

    /**
     * The public pathname a locale serves this route under.
     *
     * With `pathnames` configured, `/ru/about` and `/ru/o-nas` both reached the
     * same page, leaving two URLs for one page and no canonical one. Requests
     * are now redirected to the slug the locale actually defines.
     */
    const canonicalPath = (locale: string, externalPath: string): string =>
      pathnames
        ? localizePath(externalPath, locale, locale, pathnames, undefined, allLocales, false).pathname
        : externalPath;

    // Resolve the actual cookie name (localeCookie.name overrides cookieName).
    // Only consult the legacy name when the current preference is absent or invalid.
    const currentCookie = cookieConfig ? request.cookies.get(cookieConfig.name)?.value : undefined;
    const legacyCookieLocale = localeDetection && cookieConfig && cookieConfig.name !== 'NEXT_LOCALE'
      ? matchSupportedLocale(request.cookies.get('NEXT_LOCALE')?.value, locales)
      : undefined;
    const cookieLocale = localeDetection && cookieConfig
      ? matchSupportedLocale(currentCookie, locales) ?? legacyCookieLocale
      : undefined;

    const headerLocale = localeDetection
      ? resolveAcceptLanguage(request.headers.get('accept-language'), locales, defaultLocale)
      : undefined;

    /**
     * A slug that belongs to exactly one configured locale is evidence of that
     * locale: with `pathnames` mapping `/about` to `en: '/about'` and
     * `ru: '/o-nas'`, only Russian defines `/o-nas`. Ignoring it made a first
     * visit with no cookie resolve to the default locale, so the localized slug
     * was redirected away and a shared link to `/o-nas` landed on the English
     * page. The cookie still wins, since it records an explicit choice, and an
     * ambiguous slug (the internal route, or one several locales share) infers
     * nothing.
     */
    let slugLocale: string | undefined;
    if (pathnames && matchedPrefix === undefined) {
      const owners = locales.filter((candidate) => findInternalPath(pathname, candidate, pathnames, false));
      // Only a slug owned by exactly one locale is evidence, and only when that
      // locale is not the default: the default locale's slug is the generic
      // form every request can land on, so letting it win would override
      // Accept-Language for an ordinary visit.
      if (owners.length === 1 && owners[0] !== defaultLocale) slugLocale = owners[0];
    }

    const preferredLocale = cookieLocale || slugLocale || headerLocale || defaultLocale;

    /**
     * Writing `Set-Cookie` on every response makes pages uncacheable for
     * browsers and CDNs, so on a *successful* response it is limited to document
     * requests. A locale-changing redirect is exempt: persisting the choice is
     * the whole point of the redirect, and a `Set-Cookie` there does not make
     * the target page uncacheable. Without it a client-side locale switch never
     * sticks — the next prefix-less URL resolves back to the old cookie.
     */
    const cookieValue = (effectiveLocale: string, isRedirect = false): string | null => {
      if (!cookieConfig) return null;
      const dest = request.headers.get('sec-fetch-dest');
      if (!isRedirect && dest && dest !== 'document') return null;
      if (currentCookie === effectiveLocale) return null;
      // Do not skip migration or a locale switch merely because Accept-Language
      // agrees: the legacy cookie would still take precedence on the next URL.
      if (currentCookie === undefined && legacyCookieLocale === undefined &&
          headerLocale === effectiveLocale) return null;
      return effectiveLocale;
    };

    const createSuccessResponse = (effectiveLocale: string, rewritePath?: string) => {
      const requestHeaders = new Headers();
      if (request.headers) {
        if (typeof request.headers.forEach === 'function') {
          request.headers.forEach((val, key) => requestHeaders.set(key, val));
        } else if (typeof request.headers.entries === 'function') {
          for (const [key, val] of request.headers.entries()) {
            requestHeaders.set(key, val);
          }
        }
      }
      requestHeaders.set(headerName, effectiveLocale);
      if (rewritePath) {
        requestHeaders.set(
          REWRITE_SIGNAL_HEADER,
          requestUrl(rewritePath).pathname
        );
        // The token makes the signal unforgeable: it exists only in this
        // process, so a request that merely claims to be a rewrite cannot
        // reproduce it.
        requestHeaders.set(REWRITE_TOKEN_HEADER, REWRITE_SIGNAL_TOKEN);
      } else {
        // Never forward a client-supplied signal to the application.
        requestHeaders.delete(REWRITE_SIGNAL_HEADER);
        requestHeaders.delete(REWRITE_TOKEN_HEADER);
      }

      const response = rewritePath
        // Keep rewrites on Next's own origin. Using the public forwarded host
        // makes Next treat a local rewrite as an external proxy request.
        ? NextResponse.rewrite(new URL(normalizeLeadingSlashes(withBasePath(rewritePath)), request.url), {
            request: { headers: requestHeaders },
          })
        : NextResponse.next({
            request: { headers: requestHeaders },
          });

      // Expose the forwarded headers to callers that compose this middleware.
      (response as typeof response & { request?: { headers: Headers } }).request ??= { headers: requestHeaders };

      if (response.headers?.set) {
        response.headers.set(headerName, effectiveLocale);
        if (alternateLinks) {
          if (!trustedHostPatterns) warnMissingTrustedHosts(isDevelopment);
          const header = buildAlternateLinksHeader({
            locales: allLocales,
            defaultLocale: configuredDefaultLocale,
            localePrefix: options.localePrefix,
            pathname: pathnameWithoutPrefix,
            currentLocale: effectiveLocale,
            pathnames,
            domains,
            basePath: hasBasePath ? basePath : '',
            search,
            origin: requestOrigin.origin,
          });
          if (header) response.headers.set('Link', header);
        }
      }
      const cookie = cookieValue(effectiveLocale);
      if (cookie !== null && response.cookies?.set) {
        response.cookies.set(cookieConfig!.name, cookie, cookieConfig!.options);
      }
      return response;
    };

    /**
     * Marks a response whose locale came from cookie/Accept-Language rather
     * than from the URL. Shared caches must key such responses on both — a CDN
     * that replays the first visitor's locale to everyone is the classic
     * poisoning bug — so `Vary` is set exactly where detection decided.
     */
    const markDetected = <T extends { headers: { append(name: string, value: string): void } }>(
      response: T
    ): T => {
      if (localeDetection) response.headers.append('Vary', cookieConfig ? 'Accept-Language, Cookie' : 'Accept-Language');
      return response;
    };

    const createRedirect = (targetUrl: URL | string, targetLocale: string) => {
      // Next.js re-parses the Location header of middleware responses and
      // requires it to be absolute. Cross-domain targets are built exclusively
      // from the trusted `domains` config; same-host targets derive from the
      // request origin. Host-header injection is mitigated by `trustedHosts`.
      if (!trustedHostPatterns) warnMissingTrustedHosts(isDevelopment);
      const response = NextResponse.redirect(targetUrl);
      if (response.headers?.set) {
        response.headers.set(headerName, targetLocale);
      }
      const cookie = cookieValue(targetLocale, true);
      if (cookie !== null && response.cookies?.set) {
        response.cookies.set(cookieConfig!.name, cookie, cookieConfig!.options);
      }
      return response;
    };

    // A locale not served on this host belongs on its configured domain. Match
    // the current/global prefixes and then foreign domain prefixes, but never
    // let a foreign prefix override a valid prefix on the current host.
    let foreignPrefix = matchLocalePrefix(pathname, allLocales, prefixConfig)
      ?? matchLocalePrefix(pathname, allLocales, globalPrefixConfig);
    if (domain && !matchedPrefix && !foreignPrefix) {
      for (const [candidate, prefixes] of domainPrefixes) {
        const match = matchLocalePrefix(pathname, allLocales, prefixes);
        if (candidate !== domain && match && !matchConfiguredLocale(match.locale, locales)) {
          foreignPrefix = match;
          break;
        }
      }
    }
    if (domain && !matchedPrefix && foreignPrefix && !matchConfiguredLocale(foreignPrefix.locale, locales)) {
      const targetLocale = foreignPrefix.locale;
      const targetDomain = findLocaleDomain(domains, targetLocale);
      if (targetDomain) {
        const targetPrefix = domainPrefixes.get(targetDomain)!;
        const prefix = localeNeedsPrefix(targetLocale, targetDomain.defaultLocale, targetPrefix.mode)
          ? prefixForLocale(targetLocale, targetPrefix) : '';
        const canonical = canonicalPath(targetLocale, foreignPrefix.rest);
        const targetUrl = new URL(requestOrigin);
        replaceUrlHost(targetUrl, targetDomain.domain);
        targetUrl.pathname = withBasePath(`${prefix}${canonical === '/' && prefix ? '' : canonical}`);
        return createRedirect(targetUrl, targetLocale);
      }
    }

    /**
     * Next.js invokes middleware again for the rewritten internal pathname.
     * Only the strategies that would otherwise canonicalize their own rewrite
     * target (and loop) consult the signal header — everywhere else the second
     * pass is already idempotent, so a spoofed header has no effect.
     */
    // Next.js 16 hands a middleware rewrite to the client router as a redirect,
    // where 15 kept it transparent. The rewrite target is the *internal* route
    // (`/en/about` for the public `/about-us`), so the router requests it and is
    // canonicalized straight back — an endless loop for every page that has a
    // localized slug. Treating the internal target as a fixed point breaks it.
    //
    // Scoped to the router's own fetches: a typed-in URL is a top-level document
    // navigation and still canonicalizes, so the internal path never becomes a
    // public duplicate. `RSC` is no use here — Next strips it before middleware
    // runs — so this reuses the `sec-fetch-dest` convention from `cookieValue`:
    // browsers send `empty` for router fetches, `document` for navigations, and
    // non-browser clients send neither and keep canonicalizing.
    const secFetchDest = request.headers.get('sec-fetch-dest');
    // Only the browser router's empty destination qualifies. An iframe, image,
    // script or arbitrary destination is not proof of a router navigation.
    const isRouterFetch = secFetchDest === 'empty';
    /** Whether `withoutPrefix` is exactly what the canonical path rewrites to. */
    const isInternalTarget = (locale: string, withoutPrefix: string, canonical: string) =>
      internalPrefixMatch?.locale === locale &&
      (canonical !== withoutPrefix || prefixForLocale(locale, prefixConfig) !== `/${locale}`) &&
      internalPath(locale, canonical) === withoutPrefix;

    const markRouterVariant = <T extends { headers: { append(name: string, value: string): void } }>(
      response: T
    ): T => {
      // The same URL can redirect for documents but succeed for router fetches.
      // Shared caches must not replay the router-specific result to a document.
      response.headers.append('Vary', 'Sec-Fetch-Dest');
      return response;
    };

    const isRewriteSignal =
      matchedPrefix !== undefined &&
      request.headers.get(REWRITE_SIGNAL_HEADER) === pathname &&
      request.headers.get(REWRITE_TOKEN_HEADER) === REWRITE_SIGNAL_TOKEN;

    // Strategy 1: 'never' (no prefixes in URL, internal rewrite to /[locale]/... )
    if (localePrefix === 'never') {
      if (isRewriteSignal) {
        return createSuccessResponse(matchedPrefix);
      }
      if (matchedPrefix) {
        // Stripping the prefix here would send `/en/about` to `/about`, which is
        // not the canonical slug either (`/about-us` is) — so the router, which
        // Next 16 walks through the rewrite, cycles. The internal target has to
        // be a fixed point in this strategy as well.
        const canonical = canonicalPath(matchedPrefix, pathnameWithoutPrefix);
        const routerVariant = isInternalTarget(matchedPrefix, pathnameWithoutPrefix, canonical);
        if (isRouterFetch && routerVariant) {
          return markRouterVariant(createSuccessResponse(matchedPrefix));
        }
        const response = createRedirect(requestUrl(withBasePath(`${canonical}${search}`)), matchedPrefix);
        return routerVariant ? markRouterVariant(response) : response;
      }
      if (!isRewriteSignal) {
        const canonical = canonicalPath(preferredLocale, pathname);
        if (canonical !== pathname) {
          return markDetected(
            createRedirect(
              requestUrl(withBasePath(`${canonical === '/' ? '' : canonical}${search}`)),
              preferredLocale
            )
          );
        }
      }
      const route = internalPath(preferredLocale, pathname);
      const rewritePath = `/${preferredLocale}${route === '/' ? '' : route}${search}`;
      return markDetected(createSuccessResponse(preferredLocale, rewritePath));
    }

    // Strategy 2: 'as-needed' (default locale without prefix rewritten, others with prefix)
    if (localePrefix === 'as-needed') {
      if (matchedPrefix === defaultLocale) {
        // A second pass over our own `/defaultLocale/...` rewrite must not be
        // canonicalized back, otherwise the browser loops forever.
        if (isRewriteSignal) {
          return createSuccessResponse(matchedPrefix);
        }
        // Strip default locale prefix, canonicalizing the localized slug too.
        const canonical = canonicalPath(defaultLocale, pathnameWithoutPrefix);
        const routerVariant = isInternalTarget(defaultLocale, pathnameWithoutPrefix, canonical);
        if (isRouterFetch && routerVariant) {
          return markRouterVariant(createSuccessResponse(defaultLocale));
        }
        const remainingPath = `${canonical === '/' ? '/' : canonical}${search}`;
        const response = createRedirect(requestUrl(withBasePath(remainingPath)), defaultLocale);
        return routerVariant ? markRouterVariant(response) : response;
      }
      if (matchedPrefix) {
        // Non-default locale with prefix
        if (!isRewriteSignal) {
          const canonical = canonicalPath(matchedPrefix, pathnameWithoutPrefix);
          const routerVariant = isInternalTarget(matchedPrefix, pathnameWithoutPrefix, canonical);
          if (isRouterFetch && routerVariant) {
            return markRouterVariant(createSuccessResponse(matchedPrefix));
          }
          if (canonical !== pathnameWithoutPrefix || !publicPrefixMatch) {
            const prefix = prefixForLocale(matchedPrefix, prefixConfig);
            const response = createRedirect(
              requestUrl(withBasePath(`${prefix}${canonical === '/' ? '' : canonical}${search}`)),
              matchedPrefix
            );
            return routerVariant ? markRouterVariant(response) : response;
          }
        }
        const route = internalPath(matchedPrefix, pathnameWithoutPrefix);
        const internal = `/${matchedPrefix}${route === '/' ? '' : route}`;
        const rewritePath = internal === pathname ? undefined : `${internal}${search}`;
        return createSuccessResponse(matchedPrefix, rewritePath);
      }
      // No prefix in URL:
      if (preferredLocale === defaultLocale) {
        if (!isRewriteSignal) {
          const canonical = canonicalPath(defaultLocale, pathname);
          if (canonical !== pathname) {
            return markDetected(
              createRedirect(
                requestUrl(withBasePath(`${canonical === '/' ? '' : canonical}${search}`)),
                defaultLocale
              )
            );
          }
        }
        const route = internalPath(defaultLocale, pathname);
        const rewritePath = `/${defaultLocale}${route === '/' ? '' : route}${search}`;
        return markDetected(createSuccessResponse(defaultLocale, rewritePath));
      }
      // Preferred locale is non-default: redirect straight to its canonical
      // path. Canonicalizing only on the next pass cost a second 307
      // (`/about-us` → `/ru/about-us` → `/ru/o-nas`).
      const canonical = canonicalPath(preferredLocale, pathname);
      const targetPath = `${prefixForLocale(preferredLocale, prefixConfig)}${canonical === '/' ? '' : canonical}${search}`;
      return markDetected(createRedirect(requestUrl(withBasePath(targetPath)), preferredLocale));
    }

    // Strategy 3: 'always' (default: every path requires prefix)
    if (matchedPrefix) {
      if (!isRewriteSignal) {
        const canonical = canonicalPath(matchedPrefix, pathnameWithoutPrefix);
        const routerVariant = isInternalTarget(matchedPrefix, pathnameWithoutPrefix, canonical);
        if (isRouterFetch && routerVariant) {
          return markRouterVariant(createSuccessResponse(matchedPrefix));
        }
        if (canonical !== pathnameWithoutPrefix || !publicPrefixMatch) {
          const prefix = prefixForLocale(matchedPrefix, prefixConfig);
          const response = createRedirect(
            requestUrl(withBasePath(`${prefix}${canonical === '/' ? '' : canonical}${search}`)),
            matchedPrefix
          );
          return routerVariant ? markRouterVariant(response) : response;
        }
      }
      const route = internalPath(matchedPrefix, pathnameWithoutPrefix);
      const internal = `/${matchedPrefix}${route === '/' ? '' : route}`;
      const rewritePath = internal === pathname ? undefined : `${internal}${search}`;
      return createSuccessResponse(matchedPrefix, rewritePath);
    }

    const canonical = canonicalPath(preferredLocale, pathname);
    const targetPath = `${prefixForLocale(preferredLocale, prefixConfig)}${canonical === '/' ? '' : canonical}${search}`;
    return markDetected(createRedirect(requestUrl(withBasePath(targetPath)), preferredLocale));
  };
}

export const createMiddleware = createI18nMiddleware;

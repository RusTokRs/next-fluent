import type { LocalizedLinkConfig, Pathnames, UrlObject } from './types';
import { matchSupportedLocale } from './utils';
import { findInternalPath, localizePath, rewriteLocalizedPath } from './route-engine';
import { domainLocalePrefix, domainSupportsLocale, findDomain, findLocaleDomain } from './domain-routing';
import {
  localeNeedsPrefix,
  matchLocalePrefix,
  normalizeLeadingSlashes,
  prefixForLocale,
} from './locale-prefix';

/**
 * Pure URL helpers shared by the navigation entry (server- and client-safe)
 * and by client-only components. No React hooks and no framework imports here.
 */

const UNSAFE_HREF_SCHEME = /^(?:javascript|data|vbscript|file):/i;
const WINDOWS_UNC_PREFIX = /^\\\\/;

function hrefDiagnostic(href: string): string {
  if (href.length > 64) return `<oversized href: ${href.length} code units>`;
  // Control characters would let a rejected href rewrite the log line it is
  // reported in, so they are shown escaped.
  // eslint-disable-next-line no-control-regex -- escaping control characters is the point
  return href.replace(/[\u0000-\u001f\u007f]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/**
 * What a browser sees before it resolves the scheme: ASCII tab, LF and CR are
 * removed anywhere in a URL, and C0 controls and space are stripped at the
 * edges. Testing the raw string lets `java\tscript:` through.
 */
function browserNormalizedHref(href: string): string {
  // eslint-disable-next-line no-control-regex -- tab/LF/CR are precisely what a browser discards
  const withoutDiscarded = href.replace(/[\u0009\u000a\u000d]/g, '');
  // eslint-disable-next-line no-control-regex -- C0 controls and space are stripped at the URL edges
  return withoutDiscarded.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
}


/** Reject URL path segments that a browser or server could normalize into another route. */
function isSafeInternalPathname(pathname: string, allowEncodedSlash = false): boolean {
  // eslint-disable-next-line no-control-regex -- reject raw URL delimiters and control bytes
  if (pathname.startsWith('//') || pathname.includes('\\') || /[?#\u0000-\u001f\u007f]/.test(pathname)) {
    return false;
  }
  return pathname.split('/').every((segment) => {
    try {
      const decoded = decodeURIComponent(segment);
      return decoded !== '.' && decoded !== '..' && (allowEncodedSlash || !decoded.includes('/')) && !decoded.includes('\\') &&
        // eslint-disable-next-line no-control-regex -- reject control bytes after decoding a path segment
        !/[\u0000-\u001f\u007f]/.test(decoded);
    } catch {
      return false;
    }
  });
}

/**
 * Rejects hrefs that can execute script or hijack navigation when they come
 * from untrusted input (`javascript:`, `data:`, `vbscript:`, `file:` and
 * Windows UNC `\\host` forms that browsers normalize to protocol-relative URLs).
 */
export function assertSafeHref(href: string): void {
  const trimmed = browserNormalizedHref(href);
  if (UNSAFE_HREF_SCHEME.test(trimmed) || WINDOWS_UNC_PREFIX.test(trimmed)) {
    throw new Error(`[next-fluent] Unsafe href rejected: "${hrefDiagnostic(href)}"`);
  }
}

export function isExternalUrl(url: string): boolean {
  return /^(?:[a-zA-Z][a-zA-Z\d+\-.]*:|\/\/|\\\\)/.test(url);
}

/**
 * Absolute URL an object describes, when it carries its own origin.
 *
 * Next.js' `Url`/`UrlObject` may address another origin through `protocol` +
 * `host`/`hostname` (+ `auth`/`port`), or through an absolute `href`. Dropping
 * those fields silently rewrote the link to the current origin, so they are
 * honoured instead — and validated, because `host` never comes from a catalog.
 */
export function absoluteUrlFromObject(urlObj: UrlObject): string | undefined {
  const href = typeof urlObj.href === 'string' && urlObj.href.length > 0 ? urlObj.href : undefined;
  if (href && isExternalUrl(href)) return href;

  const host = typeof urlObj.hostname === 'string' && urlObj.hostname
    ? urlObj.hostname
    : typeof urlObj.host === 'string' && urlObj.host
      ? urlObj.host
      : undefined;
  const protocol = typeof urlObj.protocol === 'string' ? urlObj.protocol.replace(/:$/, '') : '';
  if (!host) return undefined;
  if (!/^[^\s/?#@\\]+$/.test(host)) {
    throw new Error('[next-fluent] URL object host must not contain path, query or control characters.');
  }
  if (protocol && protocol !== 'http' && protocol !== 'https') {
    throw new Error('[next-fluent] Unsupported URL object protocol: "' + protocol + '".');
  }

  const rawPort = urlObj.port !== undefined && urlObj.port !== null ? String(urlObj.port) : '';
  if (rawPort && (!/^\d{1,5}$/.test(rawPort) || Number(rawPort) > 65535)) {
    throw new Error(
      '[next-fluent] URL object port must be between 0 and 65535 (received ' +
        JSON.stringify(urlObj.port) + ').'
    );
  }
  const port = rawPort ? ':' + rawPort : '';

  let auth = '';
  if (typeof urlObj.auth === 'string' && urlObj.auth) {
    try {
      // Userinfo is part of the authority. Raw '#', '/', '?' or '@' can change
      // how the browser parses the host, so encode it while retaining the
      // username/password separator.
      auth = encodeURIComponent(urlObj.auth).replace(/%3A/gi, ':') + '@';
    } catch {
      throw new Error('[next-fluent] URL object auth must be valid Unicode text.');
    }
  }

  const rawPath = typeof urlObj.pathname === 'string' && urlObj.pathname ? urlObj.pathname : '/';
  const pathname = rawPath.startsWith('/') ? rawPath : '/' + rawPath;
  if (!isSafeInternalPathname(pathname)) {
    throw new Error('[next-fluent] URL object pathname must be an internal path without query, hash, traversal or encoded separators.');
  }

  const rawSearch = typeof urlObj.search === 'string' ? urlObj.search : '';
  const search = rawSearch && !rawSearch.startsWith('?') ? '?' + rawSearch : rawSearch;
  const rawHash = typeof urlObj.hash === 'string' ? urlObj.hash : '';
  const hash = rawHash && !rawHash.startsWith('#') ? '#' + rawHash : rawHash;
  // eslint-disable-next-line no-control-regex -- reject control bytes in URL search and hash components
  if (search.includes('#') || /[\u0000-\u001f\u007f]/.test(search) || /[\u0000-\u001f\u007f]/.test(hash)) {
    throw new Error('[next-fluent] URL object search and hash must not contain control characters or embedded fragments.');
  }

  let url: URL;
  try {
    url = new URL((protocol || 'https') + '://' + auth + host + port + '/');
  } catch {
    throw new Error('[next-fluent] URL object host or port is invalid.');
  }
  url.pathname = pathname;
  url.search = search;
  url.hash = hash;
  assertSafeHref(url.href);
  return url.href;
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function queryParamString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }
  return undefined;
}

export function formatUrlObject(urlObj: UrlObject): {
  pathname: string;
  search: string;
  hash: string;
} {
  // A relative `href` is a path shorthand: `{ href: '/docs', query: { a: 1 } }`
  // used to resolve to `/`, which silently pointed the link at the site root.
  const relativeHref =
    typeof urlObj.href === 'string' && urlObj.href.length > 0 && !isExternalUrl(urlObj.href)
      ? urlObj.href
      : undefined;
  let pathname = urlObj.pathname ?? relativeHref ?? '/';
  let embeddedSearch = '';
  let embeddedHash = '';

  const hashIdx = pathname.indexOf('#');
  if (hashIdx !== -1) {
    embeddedHash = pathname.slice(hashIdx);
    pathname = pathname.slice(0, hashIdx);
  }

  const searchIdx = pathname.indexOf('?');
  if (searchIdx !== -1) {
    embeddedSearch = pathname.slice(searchIdx);
    pathname = pathname.slice(0, searchIdx);
  }

  if (!pathname.startsWith('/')) {
    pathname = `/${pathname}`;
  }
  // eslint-disable-next-line no-control-regex -- rejecting C0 controls in a pathname is the point
  if (!isSafeInternalPathname(pathname)) {
    throw new Error('[next-fluent] URL object pathname must be an internal path without traversal or encoded separators.');
  }

  const params = new URLSearchParams();
  if (embeddedSearch) {
    const rawEmbedded = embeddedSearch.startsWith('?') ? embeddedSearch.slice(1) : embeddedSearch;
    new URLSearchParams(rawEmbedded).forEach((val, key) => params.append(key, val));
  }
  if (urlObj.search) {
    const rawSearch = urlObj.search.startsWith('?') ? urlObj.search.slice(1) : urlObj.search;
    new URLSearchParams(rawSearch).forEach((val, key) => params.append(key, val));
  }
  if (urlObj.query) {
    if (typeof urlObj.query === 'string') {
      const rawQuery = urlObj.query.startsWith('?') ? urlObj.query.slice(1) : urlObj.query;
      new URLSearchParams(rawQuery).forEach((val, key) => params.append(key, val));
    } else {
      for (const [k, v] of Object.entries(urlObj.query)) {
        if (v !== undefined && v !== null) {
          if (isUnknownArray(v)) {
            for (const item of v) {
              const normalized = queryParamString(item);
              if (normalized !== undefined) params.append(k, normalized);
            }
          } else {
            const normalized = queryParamString(v);
            if (normalized !== undefined) params.set(k, normalized);
          }
        }
      }
    }
  }

  const qs = params.toString();
  const search = qs ? `?${qs}` : '';

  let hash = urlObj.hash ?? embeddedHash ?? '';
  if (hash && !hash.startsWith('#')) {
    hash = `#${hash}`;
  }

  return { pathname, search, hash };
}

export function resolveLocalizedPathname(
  options: { href: string | UrlObject; locale?: string; domain?: string; forcePrefix?: boolean },
  config: LocalizedLinkConfig
): string {
  const { href, locale: explicitLocale } = options;
  const { locales, defaultLocale, pathnames, domains, basePath = '' } = config;
  const sourceDomain = findDomain(domains, options.domain);
  const fallbackLocale = matchSupportedLocale(sourceDomain?.defaultLocale ?? defaultLocale, locales) ?? defaultLocale;
  const resolvedLocale = matchSupportedLocale(explicitLocale, locales) ?? fallbackLocale;
  const targetDomain = findLocaleDomain(domains, resolvedLocale, options.domain);
  const resolvedDefaultLocale = targetDomain?.defaultLocale ?? defaultLocale;
  const prefixConfig = domainLocalePrefix(locales, config.localePrefix, targetDomain);
  const sourcePrefixConfig = sourceDomain && sourceDomain !== targetDomain
    ? domainLocalePrefix(locales, config.localePrefix, sourceDomain)
    : prefixConfig;
  const localePrefix = prefixConfig.mode;

  let rawPathname = '';
  let search = '';
  let hash = '';
  let objectQuery: Record<string, unknown> | undefined;

  if (typeof href === 'string') {
    assertSafeHref(href);
    if (isExternalUrl(href) || href.startsWith('#')) {
      return href;
    }
    const hashIndex = href.indexOf('#');
    const pathAndSearch = hashIndex !== -1 ? href.slice(0, hashIndex) : href;
    hash = hashIndex !== -1 ? href.slice(hashIndex) : '';

    const searchIndex = pathAndSearch.indexOf('?');
    rawPathname = searchIndex !== -1 ? pathAndSearch.slice(0, searchIndex) : pathAndSearch;
    search = searchIndex !== -1 ? pathAndSearch.slice(searchIndex) : '';
    // A browser removes ASCII tab/LF/CR before parsing, so they cannot be left
    // to hide a protocol-relative prefix from the checks below: `"/\n/evil"` is
    // `//evil`, i.e. another origin. Collapsing the run here, before the basePath
    // is stripped, keeps the rest of the path meaning the same thing it means
    // for the clean input. (`//host` inputs never reach this point — an external
    // href is returned as is above.)
    rawPathname = normalizeLeadingSlashes(rawPathname);
  } else if (href && typeof href === 'object') {
    // The object may carry its own origin (`protocol`/`host`/`hostname`/`auth`
    // or an absolute `href`); honouring it keeps those call sites from being
    // silently rewritten to the current origin.
    const absolute = absoluteUrlFromObject(href);
    if (absolute !== undefined) {
      assertSafeHref(absolute);
      return absolute;
    }
    const parts = formatUrlObject(href);
    rawPathname = parts.pathname;
    search = parts.search;
    hash = parts.hash;
    objectQuery =
      href.query && typeof href.query === 'object' && !Array.isArray(href.query)
        ? href.query
        : undefined;
  } else {
    return '/';
  }

  // Normalize Windows backslashes in route pathname
  rawPathname = rawPathname.replace(/\\+/g, '/');

  // Ensure leading slash
  if (!rawPathname.startsWith('/')) {
    rawPathname = `/${rawPathname}`;
  }
  if (!isSafeInternalPathname(rawPathname, true)) {
    throw new Error('[next-fluent] URL pathname must be an internal path without traversal or encoded separators.');
  }
  if (basePath && (rawPathname === basePath || rawPathname.startsWith(`${basePath}/`))) {
    rawPathname = rawPathname.slice(basePath.length) || '/';
  }
  // `new URL('//evil.example/x', origin)` is protocol-relative, and browsers
  // treat `\` as `/`, so both the backslash normalization above and the basePath
  // strip can leave an href that resolves to another origin — `/\evil.example`
  // became a cross-origin link in `as-needed`/`never` mode, where no prefix is
  // added in front of it. Collapse the leading run; `//host` inputs never reach
  // this point (they return early as external URLs).
  rawPathname = normalizeLeadingSlashes(rawPathname);

  // Strip an existing locale prefix (including custom per-locale prefixes).
  let cleanPathname = rawPathname;
  let sourceLocale: string | undefined;
  const prefixMatch = matchLocalePrefix(rawPathname, locales, sourcePrefixConfig);
  if (prefixMatch) {
    sourceLocale = prefixMatch.locale;
    cleanPathname = prefixMatch.rest;
  }

  const hasTrailingSlash =
    rawPathname.length > 1 && rawPathname.endsWith('/') && cleanPathname !== '/';
  const lookupKey =
    cleanPathname.length > 1 && cleanPathname.endsWith('/')
      ? cleanPathname.slice(0, -1)
      : cleanPathname;

  // Localized pathname mapping (e.g. /about -> /about-us for 'en', /o-nas for 'ru')
  const localized = localizePath(
    lookupKey,
    sourceLocale ?? resolvedLocale,
    resolvedLocale,
    pathnames,
    objectQuery,
    locales
  );
  let mappedPathname = localized.pathname;
  if (localized.consumed.length && search) {
    const params = new URLSearchParams(search.slice(1));
    for (const name of localized.consumed) params.delete(name);
    const remaining = params.toString();
    search = remaining ? `?${remaining}` : '';
  }

  if (hasTrailingSlash && mappedPathname !== '/' && !mappedPathname.endsWith('/')) {
    mappedPathname = `${mappedPathname}/`;
  }

  // `forcePrefix` opts the caller into an explicit prefix for the default
  // locale too. It is ignored in `never` mode: prefixed URLs do not exist
  // there, so emitting one would only be stripped again by the middleware.
  const wantsPrefix =
    localePrefix !== 'never' &&
    (options.forcePrefix === true ||
      localeNeedsPrefix(resolvedLocale, resolvedDefaultLocale, localePrefix));
  const prefix = wantsPrefix ? prefixForLocale(resolvedLocale, prefixConfig) : '';

  const finalPath = prefix
    ? mappedPathname === '/'
      ? prefix
      : `${prefix}${mappedPathname.startsWith('/') ? mappedPathname : `/${mappedPathname}`}`
    : mappedPathname;

  const withBasePath = `${basePath}${finalPath === '/' && basePath ? '' : finalPath}${search}${hash}`;
  if (targetDomain && targetDomain !== sourceDomain) {
    return `https://${targetDomain.domain}${withBasePath}`;
  }
  return withBasePath;
}

/**
 * Builds the href for an explicit locale switch.
 *
 * `resolveLocalizedPathname` already returns the canonical href of the target
 * locale (prefixed for 'always' and for non-default locales in 'as-needed').
 * When that canonical href is prefix-less, the middleware cannot tell an
 * explicit switch from an ordinary visit; in that case a temporary *signal*
 * URL `/{locale}/...` is used, which the middleware canonicalizes with a
 * redirect while persisting the locale cookie.
 */
export function switchLocaleHref(
  target: string,
  explicitLocale: string | undefined,
  config: LocalizedLinkConfig
): string {
  const { locales, basePath = '' } = config;
  // The href this function hands back is the one the browser will follow, so it
  // is decided from the shape the browser will see: ASCII tab/LF/CR are removed
  // and a leading separator run is collapsed (`"/\n/evil.example"` is
  // protocol-relative `//evil.example`). Both normalizations are identity for
  // an absolute URL — and for a protocol-relative one, which stays external by
  // design and is returned as it is.
  const safeTarget = isExternalUrl(target) ? target : normalizeLeadingSlashes(target);
  const cookieOptions = config as LocalizedLinkConfig & {
    localeDetection?: boolean;
    localeCookie?: boolean | Record<string, unknown>;
  };
  // A temporary prefix only persists a switch when middleware will write the
  // locale cookie. With detection disabled, the default cookie is off unless
  // the caller explicitly opts into localeCookie.
  const canPersistLocale =
    cookieOptions.localeCookie !== false &&
    (cookieOptions.localeDetection !== false || cookieOptions.localeCookie !== undefined);
  if (!explicitLocale || safeTarget.startsWith('#') || !canPersistLocale) return safeTarget;
  const locale = matchSupportedLocale(explicitLocale, locales);
  if (!locale) return safeTarget;
  const absolute = isExternalUrl(target);
  const url = new URL(safeTarget, 'https://next-fluent.invalid');
  const domain = absolute ? findDomain(config.domains, url.host) : findLocaleDomain(config.domains, locale);
  // Canonical URLs generated for a configured multi-locale domain still need
  // a switch signal. Unrelated external links and single-locale hosts do not.
  if (absolute && (!domain?.locales || domain.locales.length < 2 ||
    !domainSupportsLocale(domain, locale) || !/^https?:$/.test(url.protocol))) return safeTarget;
  const prefixConfig = domainLocalePrefix(locales, config.localePrefix, domain);
  const localePrefix = prefixConfig.mode;
  if (localePrefix === 'always') return safeTarget;

  const route =
    basePath && (url.pathname === basePath || url.pathname.startsWith(`${basePath}/`))
      ? url.pathname.slice(basePath.length) || '/'
      : url.pathname;

  if (localePrefix === 'as-needed') {
    // A prefixed canonical href (switch to a non-default locale) is already
    // unambiguous — return it as is. Only prefix-less canonical hrefs need the
    // temporary signal URL so that middleware can update the locale cookie.
    if (matchLocalePrefix(route, locales, prefixConfig)) {
      return safeTarget;
    }
  }

  const switched = `${basePath}${prefixForLocale(locale, prefixConfig)}${route === '/' ? '' : route}${url.search}${url.hash}`;
  return absolute ? `${url.origin}${switched}` : switched;
}

/**
 * Rewrites a public pathname to its canonical internal form for a locale,
 * falling back to any configured locale's external template. Used by
 * `usePathname` so a provider/URL locale mismatch does not leak external
 * slugs into application code.
 */
export function rewriteToInternalPath(
  pathname: string,
  locale: string,
  locales: readonly string[],
  pathnames?: Pathnames
): string {
  if (!pathnames) return pathname;
  if (findInternalPath(pathname, locale, pathnames)) {
    return rewriteLocalizedPath(pathname, locale, pathnames);
  }
  for (const candidate of locales) {
    if (candidate === locale) continue;
    if (findInternalPath(pathname, candidate, pathnames)) {
      return rewriteLocalizedPath(pathname, candidate, pathnames);
    }
  }
  return pathname;
}

import { matchSupportedLocale } from "./utils.js";
import { findInternalPath, localizePath, rewriteLocalizedPath } from "./route-engine.js";
import { domainLocalePrefix, domainSupportsLocale, findDomain, findLocaleDomain } from "./domain-routing.js";
import {
  localeNeedsPrefix,
  matchLocalePrefix,
  normalizeLeadingSlashes,
  prefixForLocale
} from "./locale-prefix.js";
const UNSAFE_HREF_SCHEME = /^(?:javascript|data|vbscript|file):/i;
const WINDOWS_UNC_PREFIX = /^\\\\/;
function hrefDiagnostic(href) {
  if (href.length > 64) return `<oversized href: ${href.length} code units>`;
  return href.replace(/[\u0000-\u001f\u007f]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
function browserNormalizedHref(href) {
  const withoutDiscarded = href.replace(/[\u0009\u000a\u000d]/g, "");
  return withoutDiscarded.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, "");
}
function isSafeInternalPathname(pathname, allowEncodedSlash = false) {
  if (pathname.startsWith("//") || pathname.includes("\\") || /[?#\u0000-\u001f\u007f]/.test(pathname)) {
    return false;
  }
  return pathname.split("/").every((segment) => {
    try {
      const decoded = decodeURIComponent(segment);
      return decoded !== "." && decoded !== ".." && (allowEncodedSlash || !decoded.includes("/")) && !decoded.includes("\\") && // eslint-disable-next-line no-control-regex -- reject control bytes after decoding a path segment
      !/[\u0000-\u001f\u007f]/.test(decoded);
    } catch {
      return false;
    }
  });
}
function assertSafeHref(href) {
  const trimmed = browserNormalizedHref(href);
  if (UNSAFE_HREF_SCHEME.test(trimmed) || WINDOWS_UNC_PREFIX.test(trimmed)) {
    throw new Error(`[next-fluent] Unsafe href rejected: "${hrefDiagnostic(href)}"`);
  }
}
function isExternalUrl(url) {
  return /^(?:[a-zA-Z][a-zA-Z\d+\-.]*:|\/\/|\\\\)/.test(url);
}
function absoluteUrlFromObject(urlObj) {
  const href = typeof urlObj.href === "string" && urlObj.href.length > 0 ? urlObj.href : void 0;
  if (href && isExternalUrl(href)) return href;
  const host = typeof urlObj.hostname === "string" && urlObj.hostname ? urlObj.hostname : typeof urlObj.host === "string" && urlObj.host ? urlObj.host : void 0;
  const protocol = typeof urlObj.protocol === "string" ? urlObj.protocol.replace(/:$/, "") : "";
  if (!host) return void 0;
  if (!/^[^\s/?#@\\]+$/.test(host)) {
    throw new Error("[next-fluent] URL object host must not contain path, query or control characters.");
  }
  if (protocol && protocol !== "http" && protocol !== "https") {
    throw new Error('[next-fluent] Unsupported URL object protocol: "' + protocol + '".');
  }
  const rawPort = urlObj.port !== void 0 && urlObj.port !== null ? String(urlObj.port) : "";
  if (rawPort && (!/^\d{1,5}$/.test(rawPort) || Number(rawPort) > 65535)) {
    throw new Error(
      "[next-fluent] URL object port must be between 0 and 65535 (received " + JSON.stringify(urlObj.port) + ")."
    );
  }
  const port = rawPort ? ":" + rawPort : "";
  let auth = "";
  if (typeof urlObj.auth === "string" && urlObj.auth) {
    try {
      auth = encodeURIComponent(urlObj.auth).replace(/%3A/gi, ":") + "@";
    } catch {
      throw new Error("[next-fluent] URL object auth must be valid Unicode text.");
    }
  }
  const rawPath = typeof urlObj.pathname === "string" && urlObj.pathname ? urlObj.pathname : "/";
  const pathname = rawPath.startsWith("/") ? rawPath : "/" + rawPath;
  if (!isSafeInternalPathname(pathname)) {
    throw new Error("[next-fluent] URL object pathname must be an internal path without query, hash, traversal or encoded separators.");
  }
  const rawSearch = typeof urlObj.search === "string" ? urlObj.search : "";
  const search = rawSearch && !rawSearch.startsWith("?") ? "?" + rawSearch : rawSearch;
  const rawHash = typeof urlObj.hash === "string" ? urlObj.hash : "";
  const hash = rawHash && !rawHash.startsWith("#") ? "#" + rawHash : rawHash;
  if (search.includes("#") || /[\u0000-\u001f\u007f]/.test(search) || /[\u0000-\u001f\u007f]/.test(hash)) {
    throw new Error("[next-fluent] URL object search and hash must not contain control characters or embedded fragments.");
  }
  let url;
  try {
    url = new URL((protocol || "https") + "://" + auth + host + port + "/");
  } catch {
    throw new Error("[next-fluent] URL object host or port is invalid.");
  }
  url.pathname = pathname;
  url.search = search;
  url.hash = hash;
  assertSafeHref(url.href);
  return url.href;
}
function isUnknownArray(value) {
  return Array.isArray(value);
}
function queryParamString(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") {
    return String(value);
  }
  return void 0;
}
function formatUrlObject(urlObj) {
  const relativeHref = typeof urlObj.href === "string" && urlObj.href.length > 0 && !isExternalUrl(urlObj.href) ? urlObj.href : void 0;
  let pathname = urlObj.pathname ?? relativeHref ?? "/";
  let embeddedSearch = "";
  let embeddedHash = "";
  const hashIdx = pathname.indexOf("#");
  if (hashIdx !== -1) {
    embeddedHash = pathname.slice(hashIdx);
    pathname = pathname.slice(0, hashIdx);
  }
  const searchIdx = pathname.indexOf("?");
  if (searchIdx !== -1) {
    embeddedSearch = pathname.slice(searchIdx);
    pathname = pathname.slice(0, searchIdx);
  }
  if (!pathname.startsWith("/")) {
    pathname = `/${pathname}`;
  }
  if (!isSafeInternalPathname(pathname)) {
    throw new Error("[next-fluent] URL object pathname must be an internal path without traversal or encoded separators.");
  }
  const params = new URLSearchParams();
  if (embeddedSearch) {
    const rawEmbedded = embeddedSearch.startsWith("?") ? embeddedSearch.slice(1) : embeddedSearch;
    new URLSearchParams(rawEmbedded).forEach((val, key) => params.append(key, val));
  }
  if (urlObj.search) {
    const rawSearch = urlObj.search.startsWith("?") ? urlObj.search.slice(1) : urlObj.search;
    new URLSearchParams(rawSearch).forEach((val, key) => params.append(key, val));
  }
  if (urlObj.query) {
    if (typeof urlObj.query === "string") {
      const rawQuery = urlObj.query.startsWith("?") ? urlObj.query.slice(1) : urlObj.query;
      new URLSearchParams(rawQuery).forEach((val, key) => params.append(key, val));
    } else {
      for (const [k, v] of Object.entries(urlObj.query)) {
        if (v !== void 0 && v !== null) {
          if (isUnknownArray(v)) {
            for (const item of v) {
              const normalized = queryParamString(item);
              if (normalized !== void 0) params.append(k, normalized);
            }
          } else {
            const normalized = queryParamString(v);
            if (normalized !== void 0) params.set(k, normalized);
          }
        }
      }
    }
  }
  const qs = params.toString();
  const search = qs ? `?${qs}` : "";
  let hash = urlObj.hash ?? embeddedHash ?? "";
  if (hash && !hash.startsWith("#")) {
    hash = `#${hash}`;
  }
  return { pathname, search, hash };
}
function resolveLocalizedPathname(options, config) {
  const { href, locale: explicitLocale } = options;
  const { locales, defaultLocale, pathnames, domains, basePath = "" } = config;
  const sourceDomain = findDomain(domains, options.domain);
  const fallbackLocale = matchSupportedLocale(sourceDomain?.defaultLocale ?? defaultLocale, locales) ?? defaultLocale;
  const resolvedLocale = matchSupportedLocale(explicitLocale, locales) ?? fallbackLocale;
  const targetDomain = findLocaleDomain(domains, resolvedLocale, options.domain);
  const resolvedDefaultLocale = targetDomain?.defaultLocale ?? defaultLocale;
  const prefixConfig = domainLocalePrefix(locales, config.localePrefix, targetDomain);
  const sourcePrefixConfig = sourceDomain && sourceDomain !== targetDomain ? domainLocalePrefix(locales, config.localePrefix, sourceDomain) : prefixConfig;
  const localePrefix = prefixConfig.mode;
  let rawPathname = "";
  let search = "";
  let hash = "";
  let objectQuery;
  if (typeof href === "string") {
    assertSafeHref(href);
    if (isExternalUrl(href) || href.startsWith("#")) {
      return href;
    }
    const hashIndex = href.indexOf("#");
    const pathAndSearch = hashIndex !== -1 ? href.slice(0, hashIndex) : href;
    hash = hashIndex !== -1 ? href.slice(hashIndex) : "";
    const searchIndex = pathAndSearch.indexOf("?");
    rawPathname = searchIndex !== -1 ? pathAndSearch.slice(0, searchIndex) : pathAndSearch;
    search = searchIndex !== -1 ? pathAndSearch.slice(searchIndex) : "";
    rawPathname = normalizeLeadingSlashes(rawPathname);
  } else if (href && typeof href === "object") {
    const absolute = absoluteUrlFromObject(href);
    if (absolute !== void 0) {
      assertSafeHref(absolute);
      return absolute;
    }
    const parts = formatUrlObject(href);
    rawPathname = parts.pathname;
    search = parts.search;
    hash = parts.hash;
    objectQuery = href.query && typeof href.query === "object" && !Array.isArray(href.query) ? href.query : void 0;
  } else {
    return "/";
  }
  rawPathname = rawPathname.replace(/\\+/g, "/");
  if (!rawPathname.startsWith("/")) {
    rawPathname = `/${rawPathname}`;
  }
  if (!isSafeInternalPathname(rawPathname, true)) {
    throw new Error("[next-fluent] URL pathname must be an internal path without traversal or encoded separators.");
  }
  if (basePath && (rawPathname === basePath || rawPathname.startsWith(`${basePath}/`))) {
    rawPathname = rawPathname.slice(basePath.length) || "/";
  }
  rawPathname = normalizeLeadingSlashes(rawPathname);
  let cleanPathname = rawPathname;
  let sourceLocale;
  const prefixMatch = matchLocalePrefix(rawPathname, locales, sourcePrefixConfig);
  if (prefixMatch) {
    sourceLocale = prefixMatch.locale;
    cleanPathname = prefixMatch.rest;
  }
  const hasTrailingSlash = rawPathname.length > 1 && rawPathname.endsWith("/") && cleanPathname !== "/";
  const lookupKey = cleanPathname.length > 1 && cleanPathname.endsWith("/") ? cleanPathname.slice(0, -1) : cleanPathname;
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
    search = remaining ? `?${remaining}` : "";
  }
  if (hasTrailingSlash && mappedPathname !== "/" && !mappedPathname.endsWith("/")) {
    mappedPathname = `${mappedPathname}/`;
  }
  const wantsPrefix = localePrefix !== "never" && (options.forcePrefix === true || localeNeedsPrefix(resolvedLocale, resolvedDefaultLocale, localePrefix));
  const prefix = wantsPrefix ? prefixForLocale(resolvedLocale, prefixConfig) : "";
  const finalPath = prefix ? mappedPathname === "/" ? prefix : `${prefix}${mappedPathname.startsWith("/") ? mappedPathname : `/${mappedPathname}`}` : mappedPathname;
  const withBasePath = `${basePath}${finalPath === "/" && basePath ? "" : finalPath}${search}${hash}`;
  if (targetDomain && targetDomain !== sourceDomain) {
    return `https://${targetDomain.domain}${withBasePath}`;
  }
  return withBasePath;
}
function switchLocaleHref(target, explicitLocale, config) {
  const { locales, basePath = "" } = config;
  const safeTarget = isExternalUrl(target) ? target : normalizeLeadingSlashes(target);
  const cookieOptions = config;
  const canPersistLocale = cookieOptions.localeCookie !== false && (cookieOptions.localeDetection !== false || cookieOptions.localeCookie !== void 0);
  if (!explicitLocale || safeTarget.startsWith("#") || !canPersistLocale) return safeTarget;
  const locale = matchSupportedLocale(explicitLocale, locales);
  if (!locale) return safeTarget;
  const absolute = isExternalUrl(target);
  const url = new URL(safeTarget, "https://next-fluent.invalid");
  const domain = absolute ? findDomain(config.domains, url.host) : findLocaleDomain(config.domains, locale);
  if (absolute && (!domain?.locales || domain.locales.length < 2 || !domainSupportsLocale(domain, locale) || !/^https?:$/.test(url.protocol))) return safeTarget;
  const prefixConfig = domainLocalePrefix(locales, config.localePrefix, domain);
  const localePrefix = prefixConfig.mode;
  if (localePrefix === "always") return safeTarget;
  const route = basePath && (url.pathname === basePath || url.pathname.startsWith(`${basePath}/`)) ? url.pathname.slice(basePath.length) || "/" : url.pathname;
  if (localePrefix === "as-needed") {
    if (matchLocalePrefix(route, locales, prefixConfig)) {
      return safeTarget;
    }
  }
  const switched = `${basePath}${prefixForLocale(locale, prefixConfig)}${route === "/" ? "" : route}${url.search}${url.hash}`;
  return absolute ? `${url.origin}${switched}` : switched;
}
function rewriteToInternalPath(pathname, locale, locales, pathnames) {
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
export {
  absoluteUrlFromObject,
  assertSafeHref,
  formatUrlObject,
  isExternalUrl,
  resolveLocalizedPathname,
  rewriteToInternalPath,
  switchLocaleHref
};

import {
  compileTrustedHosts,
  hostMatchesTrustedList,
  matchConfiguredLocale,
  matchSupportedLocale,
  resolveAcceptLanguage,
  validateI18nConfig
} from "./utils.js";
import {
  localeNeedsPrefix,
  matchLocalePrefix,
  normalizeLeadingSlashes,
  normalizeLocalePrefix,
  prefixForLocale
} from "./locale-prefix.js";
import {
  findInternalPath,
  localizePath,
  rewriteLocalizedPath,
  validatePathnames,
  validateRouteEnvironment
} from "./route-engine.js";
import { buildAlternateLinksHeader } from "./alternate-links.js";
import { snapshotRoutingConfig } from "./routing.js";
import { domainLocalePrefix, findLocaleDomain, replaceUrlHost } from "./domain-routing.js";
const REWRITE_SIGNAL_HEADER = "x-next-fluent-rewrite";
const REWRITE_TOKEN_HEADER = "x-next-fluent-rewrite-token";
const REWRITE_SIGNAL_TOKEN = (() => {
  const crypto = globalThis.crypto;
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  if (typeof crypto?.getRandomValues === "function") {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  throw new Error("[next-fluent] Web Crypto is required for secure middleware rewrite signals.");
})();
function isProductionEnvironment() {
  return typeof process !== "undefined" && process.env?.NODE_ENV === "production";
}
function isDevelopmentEnvironment() {
  return typeof process !== "undefined" && process.env?.NODE_ENV === "development";
}
let warnedAboutTrustedHosts = false;
function warnMissingTrustedHosts(isDevelopment) {
  if (!isDevelopment || warnedAboutTrustedHosts) return;
  warnedAboutTrustedHosts = true;
  console.warn(
    "[next-fluent] trustedHosts is not configured, so public URLs (redirect `Location`, alternate `Link`) are built from the request's Host header. Set `trustedHosts: ['example.com']` in production to reject a foreign Host with 421."
  );
}
const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
function normalizeHostForMatching(host) {
  const match = /^(\[[^\]]+\]|[^:]+)(:\d+)?$/.exec(host);
  if (!match) return host;
  const hostname = match[1].endsWith(".") ? match[1].slice(0, -1) : match[1];
  return hostname + (match[2] ?? "");
}
const VALID_LOCALE_COOKIE_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const RESERVED_LOCALE_HEADERS = /* @__PURE__ */ new Set([
  "host",
  "cookie",
  "set-cookie",
  "authorization",
  "proxy-authorization",
  "www-authenticate",
  "proxy-authenticate",
  "accept-language",
  "location",
  "link",
  "vary",
  "cache-control",
  "pragma",
  "expires",
  "age",
  "etag",
  "last-modified",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "forwarded",
  "origin",
  "referer",
  "range",
  "rsc",
  "next-url",
  "next-action"
]);
function validateLocaleHeaderName(name) {
  const lower = name.toLowerCase();
  if (RESERVED_LOCALE_HEADERS.has(lower) || /^(?:content-|sec-|access-control-|x-forwarded-|x-middleware-|x-nextjs-|next-router-|x-next-fluent-)/.test(lower)) {
    throw new Error('[next-fluent] "headerName" must not use a reserved HTTP or internal routing header.');
  }
}
function validateLocaleCookieConfig(localeCookie) {
  if (localeCookie === void 0 || typeof localeCookie === "boolean") return;
  if (typeof localeCookie !== "object" || localeCookie === null || Array.isArray(localeCookie)) {
    throw new Error('[next-fluent] "localeCookie" must be a boolean or a plain cookie-options object.');
  }
  const prototype = Object.getPrototypeOf(localeCookie);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error('[next-fluent] "localeCookie" must be a boolean or a plain cookie-options object.');
  }
  if (Object.hasOwn(localeCookie, "name")) {
    const name = localeCookie.name;
    if (typeof name !== "string" || !VALID_LOCALE_COOKIE_NAME.test(name)) {
      throw new Error('[next-fluent] "localeCookie.name" must be a valid HTTP cookie name.');
    }
  }
}
function resolveCookieConfig(localeCookie, cookieName, isProduction) {
  if (localeCookie === false) return null;
  const custom = typeof localeCookie === "object" && localeCookie !== null ? localeCookie : {};
  const name = Object.hasOwn(custom, "name") ? custom.name : void 0;
  const rest = { ...custom };
  delete rest.name;
  return {
    name: name ?? cookieName,
    options: {
      path: "/",
      maxAge: 31536e3,
      sameSite: "lax",
      // `Secure` in production by default: the cookie only carries the chosen
      // locale, but sending it over plain HTTP is still needless exposure.
      // Overridable with `localeCookie: { secure: false }`.
      secure: isProduction,
      ...rest
    }
  };
}
function createI18nMiddleware(input) {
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
    cookieName = "NEXT_LOCALE",
    headerName = "x-next-locale",
    pathnames,
    domains,
    basePath = "",
    trustedHosts,
    localeDetection = true,
    alternateLinks = true
  } = options;
  validateLocaleHeaderName(headerName);
  const domainHostEntries = domains?.map((domain) => domain.domain);
  const domainHostPatterns = domains?.map((domain) => compileTrustedHosts([domain.domain]));
  const trustedHostEntries = trustedHosts ?? (isProduction && domainHostEntries && domainHostEntries.length > 0 ? domainHostEntries : void 0);
  const trustedHostPatterns = compileTrustedHosts(trustedHostEntries);
  if (isProduction && !trustedHostPatterns) {
    throw new Error(
      '[next-fluent] "trustedHosts" is required in production unless "domains" provides the host allow-list. Configure trustedHosts: ["example.com"] or add domain entries. If a reverse proxy rewrites Host, include both the proxy-facing Host and the public forwarded host.'
    );
  }
  const cookieConfig = resolveCookieConfig(
    !localeDetection && options.localeCookie === void 0 ? false : options.localeCookie,
    cookieName,
    isProduction
  );
  const globalPrefixConfig = normalizeLocalePrefix(allLocales, options.localePrefix);
  const internalPrefixConfig = normalizeLocalePrefix(allLocales);
  const domainPrefixes = new Map(domains?.map((domain) => [
    domain,
    domainLocalePrefix(allLocales, options.localePrefix, domain)
  ]));
  const configuredDefaultLocale = matchConfiguredLocale(rawDefaultLocale, allLocales) ?? rawDefaultLocale;
  return async function middleware(request) {
    const { NextResponse } = await import("next/server.js");
    const { pathname: rawPathname, search } = request.nextUrl;
    const requestOrigin = new URL(request.url);
    const directHost = request.headers.get("host");
    const forwardedHost = request.headers.get("x-forwarded-host");
    if (trustedHostPatterns && directHost !== null && !hostMatchesTrustedList(directHost, requestOrigin.protocol, trustedHostPatterns)) {
      return new NextResponse(null, { status: 421 });
    }
    const trustedForwardedHost = forwardedHost && (normalizeHostForMatching(forwardedHost.toLowerCase()) === (directHost === null ? void 0 : normalizeHostForMatching(directHost.toLowerCase())) || domainHostPatterns?.some(
      (patterns) => hostMatchesTrustedList(forwardedHost, requestOrigin.protocol, patterns, false)
    ) === true && // A domain-matching forwarded host is how a proxy that does not rewrite
    // `Host` still names the public origin — but `x-forwarded-host` is a
    // request header, so a client can send it too. Letting it choose the
    // host would hand it the very pick `trustedHosts` exists to prevent:
    // `Host: evil.com` was rejected with 421, yet `Host: evil.com` plus
    // `x-forwarded-host: <a configured domain>` was served, and the 421 was
    // then decided against the attacker-chosen host. The host the request
    // actually arrived for therefore has to be trusted on its own.
    (trustedHostPatterns === void 0 || directHost !== null && hostMatchesTrustedList(directHost, requestOrigin.protocol, trustedHostPatterns)) || // A loopback forwarded host is what a local development proxy sends. It
    // is honoured only when the connection itself came from loopback: a
    // public request that merely claims `x-forwarded-host: localhost:3000`
    // must not make every public URL point at localhost.
    LOOPBACK_HOST.test(forwardedHost) && directHost !== null && LOOPBACK_HOST.test(directHost));
    const rawHost = trustedForwardedHost ? forwardedHost : directHost;
    if (rawHost && /^[^\s/?#@\\]+$/.test(rawHost)) {
      try {
        const parsedHost = new URL(`${requestOrigin.protocol}//${rawHost}`);
        const defaultPort = requestOrigin.protocol === "https:" ? "443" : "80";
        const sameAuthority = parsedHost.host === rawHost.toLowerCase() || parsedHost.port === "" && rawHost.toLowerCase() === `${parsedHost.hostname.toLowerCase()}:${defaultPort}`;
        if (sameAuthority) replaceUrlHost(requestOrigin, parsedHost.host);
      } catch {
      }
    }
    const requestHost = normalizeHostForMatching(requestOrigin.host.toLowerCase());
    if (trustedHostPatterns && !hostMatchesTrustedList(requestHost, requestOrigin.protocol, trustedHostPatterns)) {
      return new NextResponse(null, { status: 421 });
    }
    const requestUrl = (path) => {
      const url = new URL(normalizeLeadingSlashes(path), requestOrigin.origin);
      return url.origin === requestOrigin.origin ? url : new URL("/", requestOrigin);
    };
    const domain = domains?.find((item, index) => {
      const patterns = domainHostPatterns?.[index];
      return patterns ? hostMatchesTrustedList(requestHost, requestOrigin.protocol, patterns, false) : false;
    });
    const locales = domain ? allLocales.filter((locale) => matchConfiguredLocale(locale, domain.locales ?? [domain.defaultLocale])) : allLocales;
    const prefixConfig = domain && domainPrefixes.get(domain) || globalPrefixConfig;
    const localePrefix = prefixConfig.mode;
    const defaultLocale = matchConfiguredLocale(
      domain?.defaultLocale ?? configuredDefaultLocale,
      locales
    ) ?? configuredDefaultLocale;
    const separatedBasePath = Boolean(basePath && request.nextUrl.basePath === basePath);
    const inlineBasePath = !separatedBasePath && Boolean(basePath && (rawPathname === basePath || rawPathname.startsWith(`${basePath}/`)));
    const hasBasePath = inlineBasePath || separatedBasePath;
    const pathname = inlineBasePath ? rawPathname.slice(basePath.length) || "/" : rawPathname;
    const withBasePath = (path) => hasBasePath ? `${basePath}${path}` : path;
    const publicPrefixMatch = matchLocalePrefix(pathname, locales, prefixConfig);
    const internalPrefixMatch = matchLocalePrefix(pathname, locales, internalPrefixConfig);
    const prefixMatch = publicPrefixMatch ?? internalPrefixMatch;
    const matchedPrefix = prefixMatch?.locale;
    const pathnameWithoutPrefix = prefixMatch ? prefixMatch.rest : pathname;
    const internalPath = (locale, externalPath) => {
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
    const canonicalPath = (locale, externalPath) => pathnames ? localizePath(externalPath, locale, locale, pathnames, void 0, allLocales, false).pathname : externalPath;
    const currentCookie = cookieConfig ? request.cookies.get(cookieConfig.name)?.value : void 0;
    const legacyCookieLocale = localeDetection && cookieConfig && cookieConfig.name !== "NEXT_LOCALE" ? matchSupportedLocale(request.cookies.get("NEXT_LOCALE")?.value, locales) : void 0;
    const cookieLocale = localeDetection && cookieConfig ? matchSupportedLocale(currentCookie, locales) ?? legacyCookieLocale : void 0;
    const headerLocale = localeDetection ? resolveAcceptLanguage(request.headers.get("accept-language"), locales, defaultLocale) : void 0;
    let slugLocale;
    if (pathnames && matchedPrefix === void 0) {
      const owners = locales.filter((candidate) => findInternalPath(pathname, candidate, pathnames, false));
      if (owners.length === 1 && owners[0] !== defaultLocale) slugLocale = owners[0];
    }
    const preferredLocale = cookieLocale || slugLocale || headerLocale || defaultLocale;
    const cookieValue = (effectiveLocale, isRedirect = false) => {
      if (!cookieConfig) return null;
      const dest = request.headers.get("sec-fetch-dest");
      if (!isRedirect && dest && dest !== "document") return null;
      if (currentCookie === effectiveLocale) return null;
      if (currentCookie === void 0 && legacyCookieLocale === void 0 && headerLocale === effectiveLocale) return null;
      return effectiveLocale;
    };
    const createSuccessResponse = (effectiveLocale, rewritePath) => {
      const requestHeaders = new Headers();
      if (request.headers) {
        if (typeof request.headers.forEach === "function") {
          request.headers.forEach((val, key) => requestHeaders.set(key, val));
        } else if (typeof request.headers.entries === "function") {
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
        requestHeaders.set(REWRITE_TOKEN_HEADER, REWRITE_SIGNAL_TOKEN);
      } else {
        requestHeaders.delete(REWRITE_SIGNAL_HEADER);
        requestHeaders.delete(REWRITE_TOKEN_HEADER);
      }
      const response = rewritePath ? NextResponse.rewrite(new URL(normalizeLeadingSlashes(withBasePath(rewritePath)), request.url), {
        request: { headers: requestHeaders }
      }) : NextResponse.next({
        request: { headers: requestHeaders }
      });
      response.request ??= { headers: requestHeaders };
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
            basePath: hasBasePath ? basePath : "",
            search,
            origin: requestOrigin.origin
          });
          if (header) response.headers.set("Link", header);
        }
      }
      const cookie = cookieValue(effectiveLocale);
      if (cookie !== null && response.cookies?.set) {
        response.cookies.set(cookieConfig.name, cookie, cookieConfig.options);
      }
      return response;
    };
    const markDetected = (response) => {
      if (localeDetection) response.headers.append("Vary", cookieConfig ? "Accept-Language, Cookie" : "Accept-Language");
      return response;
    };
    const createRedirect = (targetUrl, targetLocale) => {
      if (!trustedHostPatterns) warnMissingTrustedHosts(isDevelopment);
      const response = NextResponse.redirect(targetUrl);
      if (response.headers?.set) {
        response.headers.set(headerName, targetLocale);
      }
      const cookie = cookieValue(targetLocale, true);
      if (cookie !== null && response.cookies?.set) {
        response.cookies.set(cookieConfig.name, cookie, cookieConfig.options);
      }
      return response;
    };
    let foreignPrefix = matchLocalePrefix(pathname, allLocales, prefixConfig) ?? matchLocalePrefix(pathname, allLocales, globalPrefixConfig);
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
        const targetPrefix = domainPrefixes.get(targetDomain);
        const prefix = localeNeedsPrefix(targetLocale, targetDomain.defaultLocale, targetPrefix.mode) ? prefixForLocale(targetLocale, targetPrefix) : "";
        const canonical2 = canonicalPath(targetLocale, foreignPrefix.rest);
        const targetUrl = new URL(requestOrigin);
        replaceUrlHost(targetUrl, targetDomain.domain);
        targetUrl.pathname = withBasePath(`${prefix}${canonical2 === "/" && prefix ? "" : canonical2}`);
        return createRedirect(targetUrl, targetLocale);
      }
    }
    const secFetchDest = request.headers.get("sec-fetch-dest");
    const isRouterFetch = secFetchDest === "empty";
    const isInternalTarget = (locale, withoutPrefix, canonical2) => internalPrefixMatch?.locale === locale && (canonical2 !== withoutPrefix || prefixForLocale(locale, prefixConfig) !== `/${locale}`) && internalPath(locale, canonical2) === withoutPrefix;
    const markRouterVariant = (response) => {
      response.headers.append("Vary", "Sec-Fetch-Dest");
      return response;
    };
    const isRewriteSignal = matchedPrefix !== void 0 && request.headers.get(REWRITE_SIGNAL_HEADER) === pathname && request.headers.get(REWRITE_TOKEN_HEADER) === REWRITE_SIGNAL_TOKEN;
    if (localePrefix === "never") {
      if (isRewriteSignal) {
        return createSuccessResponse(matchedPrefix);
      }
      if (matchedPrefix) {
        const canonical2 = canonicalPath(matchedPrefix, pathnameWithoutPrefix);
        const routerVariant = isInternalTarget(matchedPrefix, pathnameWithoutPrefix, canonical2);
        if (isRouterFetch && routerVariant) {
          return markRouterVariant(createSuccessResponse(matchedPrefix));
        }
        const response = createRedirect(requestUrl(withBasePath(`${canonical2}${search}`)), matchedPrefix);
        return routerVariant ? markRouterVariant(response) : response;
      }
      if (!isRewriteSignal) {
        const canonical2 = canonicalPath(preferredLocale, pathname);
        if (canonical2 !== pathname) {
          return markDetected(
            createRedirect(
              requestUrl(withBasePath(`${canonical2 === "/" ? "" : canonical2}${search}`)),
              preferredLocale
            )
          );
        }
      }
      const route = internalPath(preferredLocale, pathname);
      const rewritePath = `/${preferredLocale}${route === "/" ? "" : route}${search}`;
      return markDetected(createSuccessResponse(preferredLocale, rewritePath));
    }
    if (localePrefix === "as-needed") {
      if (matchedPrefix === defaultLocale) {
        if (isRewriteSignal) {
          return createSuccessResponse(matchedPrefix);
        }
        const canonical3 = canonicalPath(defaultLocale, pathnameWithoutPrefix);
        const routerVariant = isInternalTarget(defaultLocale, pathnameWithoutPrefix, canonical3);
        if (isRouterFetch && routerVariant) {
          return markRouterVariant(createSuccessResponse(defaultLocale));
        }
        const remainingPath = `${canonical3 === "/" ? "/" : canonical3}${search}`;
        const response = createRedirect(requestUrl(withBasePath(remainingPath)), defaultLocale);
        return routerVariant ? markRouterVariant(response) : response;
      }
      if (matchedPrefix) {
        if (!isRewriteSignal) {
          const canonical3 = canonicalPath(matchedPrefix, pathnameWithoutPrefix);
          const routerVariant = isInternalTarget(matchedPrefix, pathnameWithoutPrefix, canonical3);
          if (isRouterFetch && routerVariant) {
            return markRouterVariant(createSuccessResponse(matchedPrefix));
          }
          if (canonical3 !== pathnameWithoutPrefix || !publicPrefixMatch) {
            const prefix = prefixForLocale(matchedPrefix, prefixConfig);
            const response = createRedirect(
              requestUrl(withBasePath(`${prefix}${canonical3 === "/" ? "" : canonical3}${search}`)),
              matchedPrefix
            );
            return routerVariant ? markRouterVariant(response) : response;
          }
        }
        const route = internalPath(matchedPrefix, pathnameWithoutPrefix);
        const internal = `/${matchedPrefix}${route === "/" ? "" : route}`;
        const rewritePath = internal === pathname ? void 0 : `${internal}${search}`;
        return createSuccessResponse(matchedPrefix, rewritePath);
      }
      if (preferredLocale === defaultLocale) {
        if (!isRewriteSignal) {
          const canonical3 = canonicalPath(defaultLocale, pathname);
          if (canonical3 !== pathname) {
            return markDetected(
              createRedirect(
                requestUrl(withBasePath(`${canonical3 === "/" ? "" : canonical3}${search}`)),
                defaultLocale
              )
            );
          }
        }
        const route = internalPath(defaultLocale, pathname);
        const rewritePath = `/${defaultLocale}${route === "/" ? "" : route}${search}`;
        return markDetected(createSuccessResponse(defaultLocale, rewritePath));
      }
      const canonical2 = canonicalPath(preferredLocale, pathname);
      const targetPath2 = `${prefixForLocale(preferredLocale, prefixConfig)}${canonical2 === "/" ? "" : canonical2}${search}`;
      return markDetected(createRedirect(requestUrl(withBasePath(targetPath2)), preferredLocale));
    }
    if (matchedPrefix) {
      if (!isRewriteSignal) {
        const canonical2 = canonicalPath(matchedPrefix, pathnameWithoutPrefix);
        const routerVariant = isInternalTarget(matchedPrefix, pathnameWithoutPrefix, canonical2);
        if (isRouterFetch && routerVariant) {
          return markRouterVariant(createSuccessResponse(matchedPrefix));
        }
        if (canonical2 !== pathnameWithoutPrefix || !publicPrefixMatch) {
          const prefix = prefixForLocale(matchedPrefix, prefixConfig);
          const response = createRedirect(
            requestUrl(withBasePath(`${prefix}${canonical2 === "/" ? "" : canonical2}${search}`)),
            matchedPrefix
          );
          return routerVariant ? markRouterVariant(response) : response;
        }
      }
      const route = internalPath(matchedPrefix, pathnameWithoutPrefix);
      const internal = `/${matchedPrefix}${route === "/" ? "" : route}`;
      const rewritePath = internal === pathname ? void 0 : `${internal}${search}`;
      return createSuccessResponse(matchedPrefix, rewritePath);
    }
    const canonical = canonicalPath(preferredLocale, pathname);
    const targetPath = `${prefixForLocale(preferredLocale, prefixConfig)}${canonical === "/" ? "" : canonical}${search}`;
    return markDetected(createRedirect(requestUrl(withBasePath(targetPath)), preferredLocale));
  };
}
const createMiddleware = createI18nMiddleware;
export {
  createI18nMiddleware,
  createMiddleware,
  normalizeHostForMatching
};

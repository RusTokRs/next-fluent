import React, { forwardRef, useMemo } from "react";
import {
  usePathname as useNextPathname,
  useRouter as useNextRouter,
  redirect as nextRedirect,
  permanentRedirect as nextPermanentRedirect,
  RedirectType
} from "next/navigation.js";
import { validateI18nConfig } from "./utils.js";
import { snapshotRoutingConfig } from "./routing.js";
import { matchLocalePrefix, normalizeLocalePrefix } from "./locale-prefix.js";
import { validatePathnames, validateRouteEnvironment } from "./route-engine.js";
import {
  isExternalUrl,
  resolveLocalizedPathname,
  rewriteToInternalPath,
  switchLocaleHref
} from "./nav-url.js";
import { LocalizedLink, useLocale } from "./client.js";
import { domainLocalePrefix, findLocaleDomain } from "./domain-routing.js";
import { requestLocale } from "./request-store.js";
import { formatUrlObject, resolveLocalizedPathname as resolveLocalizedPathname2, assertSafeHref, isExternalUrl as isExternalUrl2 } from "./nav-url.js";
function canPersistLocaleSwitch(config) {
  const cookieOptions = config;
  return cookieOptions.localeCookie !== false && (cookieOptions.localeDetection !== false || cookieOptions.localeCookie !== void 0);
}
function createNavigation(input) {
  return createNavigationWithLocale(input);
}
function createNavigationWithLocale(input, readRequestLocale = requestLocale) {
  const config = snapshotRoutingConfig(input);
  validateI18nConfig({
    locales: config.locales,
    defaultLocale: config.defaultLocale,
    localePrefix: config.localePrefix
  });
  validatePathnames(config.locales, config.pathnames);
  validateRouteEnvironment(config.locales, config.domains, config.basePath);
  const { locales, defaultLocale, pathnames, basePath = "" } = config;
  const getPathname = (options) => {
    return resolveLocalizedPathname(options, config);
  };
  const Link = forwardRef(function NextFluentLink(props, ref) {
    return React.createElement(LocalizedLink, { ...props, navConfig: config, ref });
  });
  Link.displayName = "I18nLink";
  function usePathname() {
    const currentLocale = useLocale(defaultLocale);
    const nextPathname = useNextPathname() || "";
    let rawPathname = nextPathname;
    if (!rawPathname) return rawPathname;
    if (basePath && (rawPathname === basePath || rawPathname.startsWith(`${basePath}/`))) {
      rawPathname = rawPathname.slice(basePath.length) || "/";
    }
    const prefixMatch = matchLocalePrefix(
      rawPathname,
      locales,
      domainLocalePrefix(locales, config.localePrefix, findLocaleDomain(config.domains, currentLocale))
    ) ?? matchLocalePrefix(rawPathname, locales, normalizeLocalePrefix(locales));
    const cleanPathname = prefixMatch ? prefixMatch.rest : rawPathname;
    if (cleanPathname === "/") return "/";
    const lookupKey = cleanPathname.length > 1 && cleanPathname.endsWith("/") ? cleanPathname.slice(0, -1) : cleanPathname;
    const internal = rewriteToInternalPath(lookupKey, currentLocale, locales, pathnames);
    return cleanPathname.endsWith("/") && internal !== "/" ? `${internal}/` : internal;
  }
  function useRouter() {
    const router = useNextRouter();
    const currentLocale = useLocale(defaultLocale);
    return useMemo(
      () => ({
        ...router,
        push(href, options) {
          const targetLocale = options?.locale ?? currentLocale ?? defaultLocale;
          const target = switchLocaleHref(
            getPathname({ href, locale: targetLocale, forcePrefix: options?.forcePrefix }),
            options?.locale,
            config
          );
          const routerOptions = options?.scroll !== void 0 ? { scroll: options.scroll } : void 0;
          return router.push(target, routerOptions);
        },
        replace(href, options) {
          const targetLocale = options?.locale ?? currentLocale ?? defaultLocale;
          const target = switchLocaleHref(
            getPathname({ href, locale: targetLocale, forcePrefix: options?.forcePrefix }),
            options?.locale,
            config
          );
          const routerOptions = options?.scroll !== void 0 ? { scroll: options.scroll } : void 0;
          return router.replace(target, routerOptions);
        },
        prefetch(href, options) {
          if (options?.locale && config.domains) {
            const domain = findLocaleDomain(config.domains, options.locale);
            if (domain && domainLocalePrefix(locales, config.localePrefix, domain).mode !== "always") return;
          }
          const targetLocale = options?.locale ?? currentLocale ?? defaultLocale;
          const target = getPathname({
            href,
            locale: targetLocale,
            forcePrefix: options?.forcePrefix
          });
          return router.prefetch(target);
        },
        back() {
          return router.back();
        },
        forward() {
          return router.forward();
        },
        refresh() {
          return router.refresh();
        }
      }),
      [router, currentLocale]
    );
  }
  function isRedirectEnvelope(url) {
    if (url.href === void 0 || url.href === null) return false;
    if (typeof url.href === "object") return true;
    return ![
      "pathname",
      "query",
      "search",
      "hash",
      "host",
      "hostname",
      "protocol",
      "port",
      "auth",
      "slashes"
    ].some((key) => Object.hasOwn(url, key));
  }
  function redirectArgs(url, more) {
    const extra = typeof more === "string" ? { type: more } : more ?? {};
    if (typeof url === "string" || !isRedirectEnvelope(url)) return [url, extra];
    const { href, ...rest } = url;
    return [href, { ...rest, ...extra }];
  }
  function redirectLocale(explicit) {
    return explicit ?? readRequestLocale() ?? defaultLocale;
  }
  function redirect(url, options) {
    const [href, opts] = redirectArgs(url, options);
    const pathname = getPathname({ href, locale: redirectLocale(opts.locale), forcePrefix: opts.forcePrefix });
    const target = isExternalUrl(pathname) && !canPersistLocaleSwitch(config) ? pathname : switchLocaleHref(pathname, opts.locale, config);
    return nextRedirect(target, opts.type ? RedirectType[opts.type] : void 0);
  }
  function permanentRedirect(url, options) {
    const [href, opts] = redirectArgs(url, options);
    const pathname = getPathname({ href, locale: redirectLocale(opts.locale), forcePrefix: opts.forcePrefix });
    const target = isExternalUrl(pathname) && !canPersistLocaleSwitch(config) ? pathname : switchLocaleHref(pathname, opts.locale, config);
    return nextPermanentRedirect(target, opts.type ? RedirectType[opts.type] : void 0);
  }
  return {
    Link,
    usePathname,
    useRouter,
    redirect,
    permanentRedirect,
    getPathname,
    config
  };
}
export {
  assertSafeHref,
  createNavigation,
  createNavigationWithLocale,
  formatUrlObject,
  isExternalUrl2 as isExternalUrl,
  resolveLocalizedPathname2 as resolveLocalizedPathname
};

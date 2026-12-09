import React, { forwardRef, useMemo } from 'react';
import {
  usePathname as useNextPathname,
  useRouter as useNextRouter,
  redirect as nextRedirect,
  permanentRedirect as nextPermanentRedirect,
  RedirectType,
} from 'next/navigation.js';
import type {
  GetPathnameOptions,
  Href,
  Navigation,
  NavigationConfig,
  UrlObject,
} from './types';
import { validateI18nConfig } from './utils';
import { snapshotRoutingConfig } from './routing';
import { matchLocalePrefix, normalizeLocalePrefix } from './locale-prefix';
import { validatePathnames, validateRouteEnvironment } from './route-engine';
import {
  isExternalUrl,
  resolveLocalizedPathname,
  rewriteToInternalPath,
  switchLocaleHref,
} from './nav-url';
import { LocalizedLink, useLocale } from './client';
import { domainLocalePrefix, findLocaleDomain } from './domain-routing';
import { requestLocale } from './request-store';

// Pure URL helpers stay available from this entry for backwards compatibility.
export { formatUrlObject, resolveLocalizedPathname, assertSafeHref, isExternalUrl } from './nav-url';

function canPersistLocaleSwitch(config: NavigationConfig): boolean {
  const cookieOptions = config as NavigationConfig & {
    localeDetection?: boolean;
    localeCookie?: boolean | Record<string, unknown>;
  };
  return cookieOptions.localeCookie !== false &&
    (cookieOptions.localeDetection !== false || cookieOptions.localeCookie !== undefined);
}

export function createNavigation<
  const Locales extends readonly string[],
  const Routes extends Record<string, string | Record<string, string>>
>(config: Omit<NavigationConfig<Locales>, 'pathnames'> & { pathnames: Routes }): Navigation<Locales, keyof Routes & string>;
export function createNavigation<Locales extends readonly string[] = readonly string[]>(
  config: NavigationConfig<Locales>
): Navigation<Locales>;
export function createNavigation<Locales extends readonly string[] = readonly string[]>(
  input: NavigationConfig<Locales>
): Navigation<Locales> {
  return createNavigationWithLocale(input);
}

/** @internal Instance navigation uses the locale of its own runtime. */
export function createNavigationWithLocale<Locales extends readonly string[] = readonly string[]>(
  input: NavigationConfig<Locales>,
  readRequestLocale: () => string | undefined = requestLocale
): Navigation<Locales> {
  const config = snapshotRoutingConfig(input);
  validateI18nConfig({
    locales: config.locales,
    defaultLocale: config.defaultLocale,
    localePrefix: config.localePrefix,
  });
  validatePathnames(config.locales, config.pathnames);
  validateRouteEnvironment(config.locales, config.domains, config.basePath);

  const { locales, defaultLocale, pathnames, basePath = '' } = config;

  const getPathname = (options: GetPathnameOptions): string => {
    return resolveLocalizedPathname(options, config);
  };

  /**
   * Thin, hook-free wrapper. The hook-using implementation lives in the client
   * entry (`LocalizedLink`), so this wrapper can be rendered from Server
   * Components as well — it only creates a client-element reference.
   */
  type LinkProps = React.ComponentPropsWithoutRef<Navigation<Locales>['Link']>;
  const Link = forwardRef<HTMLAnchorElement, LinkProps>(function NextFluentLink(props, ref) {
    return React.createElement(LocalizedLink, { ...props, navConfig: config, ref });
  });
  Link.displayName = 'I18nLink';

  function usePathname(): string {
    const currentLocale = useLocale(defaultLocale);
    // `usePathname` from next/navigation reads context and returns null outside
    // the router instead of throwing, so it is called unconditionally.
    const nextPathname = useNextPathname() || '';
    let rawPathname = nextPathname;
    if (!rawPathname) return rawPathname;
    if (basePath && (rawPathname === basePath || rawPathname.startsWith(`${basePath}/`))) {
      rawPathname = rawPathname.slice(basePath.length) || '/';
    }

    const prefixMatch = matchLocalePrefix(
      rawPathname,
      locales,
      domainLocalePrefix(locales, config.localePrefix, findLocaleDomain(config.domains, currentLocale))
    ) ?? matchLocalePrefix(rawPathname, locales, normalizeLocalePrefix(locales));
    const cleanPathname = prefixMatch ? prefixMatch.rest : rawPathname;
    if (cleanPathname === '/') return '/';

    const lookupKey =
      cleanPathname.length > 1 && cleanPathname.endsWith('/')
        ? cleanPathname.slice(0, -1)
        : cleanPathname;

    const internal = rewriteToInternalPath(lookupKey, currentLocale, locales, pathnames);
    return cleanPathname.endsWith('/') && internal !== '/' ? `${internal}/` : internal;
  }

  function useRouter() {
    // Called unconditionally so the hook order never depends on control flow.
    // `next/navigation` throws outside the App Router, which is the expected
    // contract for this hook (a silent no-op stub hides real wiring bugs).
    const router = useNextRouter();
    const currentLocale = useLocale(defaultLocale);

    return useMemo(
      () => ({
        ...router,
        push(href: Href, options?: { locale?: string; scroll?: boolean; forcePrefix?: boolean }) {
          const targetLocale = options?.locale ?? currentLocale ?? defaultLocale;
          const target = switchLocaleHref(
            getPathname({ href, locale: targetLocale, forcePrefix: options?.forcePrefix }),
            options?.locale,
            config
          );
          const routerOptions = options?.scroll !== undefined ? { scroll: options.scroll } : undefined;
          return router.push(target, routerOptions);
        },
        replace(href: Href, options?: { locale?: string; scroll?: boolean; forcePrefix?: boolean }) {
          const targetLocale = options?.locale ?? currentLocale ?? defaultLocale;
          const target = switchLocaleHref(
            getPathname({ href, locale: targetLocale, forcePrefix: options?.forcePrefix }),
            options?.locale,
            config
          );
          const routerOptions = options?.scroll !== undefined ? { scroll: options.scroll } : undefined;
          return router.replace(target, routerOptions);
        },
        prefetch(href: Href, options?: { locale?: string; forcePrefix?: boolean }) {
          // The skip below is a domain-routing rule: a locale switch can land
          // on another configured domain, where the prefetch cannot be used.
          // It was applied even with no `domains` configured, where
          // `findLocaleDomain` returns nothing and the condition collapsed to
          // "the global prefix mode is not 'always'" — so on a single-domain
          // site in `as-needed` (the default shape) a switcher never prefetched
          // `/ru/about`, the one URL it had asked for.
          if (options?.locale && config.domains) {
            const domain = findLocaleDomain(config.domains, options.locale);
            if (domain && domainLocalePrefix(locales, config.localePrefix, domain).mode !== 'always') return;
          }
          const targetLocale = options?.locale ?? currentLocale ?? defaultLocale;
          // Deliberately *not* wrapped in `switchLocaleHref`, unlike `push` and
          // `replace`. Those hand the router a temporary *signal* URL
          // (`/en/about-us`) when the canonical href is prefix-less and an
          // explicit switch would otherwise be indistinguishable from an
          // ordinary visit; the middleware canonicalizes that signal **with a
          // redirect** while persisting the cookie. So the URL that actually
          // carries the page payload is the canonical one — which is exactly
          // what prefetching warms. Prefetching the signal instead would warm a
          // 307 and leave the real destination cold.
          //
          // The asymmetry is easy to misread as a missed call, so it is written
          // down here; `V16-03` pins the resulting URLs.
          const target = getPathname({
            href,
            locale: targetLocale,
            forcePrefix: options?.forcePrefix,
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
        },
      }),
      [router, currentLocale]
    );
  }

  type RedirectOptions = {
    locale?: Locales[number] | string;
    type?: 'push' | 'replace';
    forcePrefix?: boolean;
  };

  type RedirectEnvelope = { href: Href } & RedirectOptions;
  type RedirectInput = Href | RedirectEnvelope;

  function isRedirectEnvelope(url: UrlObject | RedirectEnvelope): url is RedirectEnvelope {
    if (url.href === undefined || url.href === null) return false;
    if (typeof url.href === 'object') return true;
    // A direct UrlObject may use href as a shorthand together with query,
    // hash or authority fields. Preserve those fields instead of treating it
    // as a wrapper around a plain string.
    return !['pathname', 'query', 'search', 'hash', 'host', 'hostname',
      'protocol', 'port', 'auth', 'slashes'].some((key) => Object.hasOwn(url, key));
  }

  // Accepts this library's `(url, options)` shape and next-intl's
  // `({ href, locale, forcePrefix }, type)` shape, so migrating does not mean
  // rewriting every call site.
  function redirectArgs(
    url: RedirectInput,
    more?: RedirectOptions | 'push' | 'replace'
  ): [Href, RedirectOptions] {
    const extra = typeof more === 'string' ? { type: more } : (more ?? {});
    if (typeof url === 'string' || !isRedirectEnvelope(url)) return [url, extra];
    const { href, ...rest } = url;
    return [href, { ...rest, ...extra }];
  }

  /**
   * Locale a redirect resolves against when the caller does not name one.
   *
   * `useRouter().push` resolves against `options.locale ?? currentLocale ??
   * defaultLocale`; `redirect` skipped the middle term, because in a Server
   * Component there is no hook to read. It is not missing though — the locale
   * `setRequestLocale` stored is exactly the current one, and the README
   * already requires that call on every prerendered page. Without it,
   * `redirect('/about')` on a Russian page sent the visitor to the *English*
   * pathname, while the button beside it that called `push('/about')` kept
   * them on the Russian one: the same href, two locales, one API object.
   *
   * Outside a request scope `requestLocale()` is `undefined` and the
   * `defaultLocale` fallback behaves exactly as it did before.
   */
  function redirectLocale(explicit: string | undefined): string {
    return explicit ?? readRequestLocale() ?? defaultLocale;
  }

  function redirect(
    url: RedirectInput,
    options?: RedirectOptions | 'push' | 'replace'
  ): never {
    const [href, opts] = redirectArgs(url, options);
    const pathname = getPathname({ href, locale: redirectLocale(opts.locale), forcePrefix: opts.forcePrefix });
    const target = isExternalUrl(pathname) && !canPersistLocaleSwitch(config)
      ? pathname
      : switchLocaleHref(pathname, opts.locale, config);
    return nextRedirect(target, opts.type ? RedirectType[opts.type] : undefined);
  }

  function permanentRedirect(
    url: RedirectInput,
    options?: RedirectOptions | 'push' | 'replace'
  ): never {
    const [href, opts] = redirectArgs(url, options);
    const pathname = getPathname({ href, locale: redirectLocale(opts.locale), forcePrefix: opts.forcePrefix });
    const target = isExternalUrl(pathname) && !canPersistLocaleSwitch(config)
      ? pathname
      : switchLocaleHref(pathname, opts.locale, config);
    return nextPermanentRedirect(target, opts.type ? RedirectType[opts.type] : undefined);
  }

  return {
    Link,
    usePathname,
    useRouter,
    redirect,
    permanentRedirect,
    getPathname,
    config,
  };
}

export type { UrlObject };

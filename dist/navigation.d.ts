import type { Navigation, NavigationConfig, UrlObject } from './types.js';
export { formatUrlObject, resolveLocalizedPathname, assertSafeHref, isExternalUrl } from './nav-url.js';
export declare function createNavigation<const Locales extends readonly string[], const Routes extends Record<string, string | Record<string, string>>>(config: Omit<NavigationConfig<Locales>, 'pathnames'> & {
    pathnames: Routes;
}): Navigation<Locales, keyof Routes & string>;
export declare function createNavigation<Locales extends readonly string[] = readonly string[]>(config: NavigationConfig<Locales>): Navigation<Locales>;
/** @internal Instance navigation uses the locale of its own runtime. */
export declare function createNavigationWithLocale<Locales extends readonly string[] = readonly string[]>(input: NavigationConfig<Locales>, readRequestLocale?: () => string | undefined): Navigation<Locales>;
export type { UrlObject };

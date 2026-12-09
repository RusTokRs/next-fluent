import type { DomainConfig, LocalePrefixConfig, Pathnames } from './types.js';
export interface AlternateLinksOptions {
    locales: readonly string[];
    defaultLocale: string;
    localePrefix?: LocalePrefixConfig;
    /** Pathname without locale prefix and without basePath (internal form). */
    pathname: string;
    /** Locale serving this request; its route match takes precedence over other locales. */
    currentLocale?: string;
    /** Internal route template matched for the current request, when known. */
    internalTemplate?: string;
    pathnames?: Pathnames;
    domains?: readonly DomainConfig[];
    basePath?: string;
    search?: string;
    origin: string;
}
/**
 * Builds the `Link` response header advertising localized variants of the
 * current route (`rel="alternate"; hreflang="…"`), including `x-default`.
 * Search engines use it to serve the right language in results.
 */
export declare function buildAlternateLinksHeader(options: AlternateLinksOptions): string | undefined;

/** Configured catalog identities only; never probe an unconfigured parent. */
export declare function automaticCatalogFallbacks(locale: string, locales: readonly string[], defaultLocale: string): string[];
/** One loader call per canonical identity, excluding the primary and direct fallback. */
export declare function fallbackLoadLocales(locale: string, first: string | undefined, direct: boolean, additional: readonly string[] | undefined): string[];

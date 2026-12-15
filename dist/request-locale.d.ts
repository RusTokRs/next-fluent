/** Resolve an explicit request-store locale without negotiating it to a parent language. */
export declare function resolveStoredRequestLocale(storedLocale: string | undefined, allowedLocales: readonly string[], requestedLocales: readonly string[] | undefined): string | undefined;

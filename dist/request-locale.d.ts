/** Resolve an explicit request-store locale against a per-call locale allow-list. */
export declare function resolveStoredRequestLocale(storedLocale: string | undefined, allowedLocales: readonly string[], requestedLocales: readonly string[] | undefined): string | undefined;

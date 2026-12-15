import { canonicalizeLocale } from './utils';

/** Resolve an explicit request-store locale without negotiating it to a parent language. */
export function resolveStoredRequestLocale(
  storedLocale: string | undefined,
  allowedLocales: readonly string[],
  requestedLocales: readonly string[] | undefined
): string | undefined {
  if (!storedLocale) return undefined;
  const canonical = canonicalizeLocale(storedLocale);
  const matched = canonical === undefined ? undefined : allowedLocales.find(
    (locale) => canonicalizeLocale(locale) === canonical
  );
  if (matched) return matched;
  if (requestedLocales !== undefined) {
    throw new Error(`[next-fluent] Unsupported request locale: ${storedLocale}`);
  }
  return canonical;
}

import { matchSupportedLocale } from './utils';

/** Resolve an explicit request-store locale against a per-call locale allow-list. */
export function resolveStoredRequestLocale(
  storedLocale: string | undefined,
  allowedLocales: readonly string[],
  requestedLocales: readonly string[] | undefined
): string | undefined {
  if (!storedLocale) return undefined;
  const matched = matchSupportedLocale(storedLocale, allowedLocales);
  if (matched) return matched;
  if (requestedLocales !== undefined) {
    throw new Error(`[next-fluent] Unsupported request locale: ${storedLocale}`);
  }
  return storedLocale;
}

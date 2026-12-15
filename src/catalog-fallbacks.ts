import { canonicalizeLocale, localeLookupCandidates, matchConfiguredLocale } from './utils';

/** Configured catalog identities only; never probe an unconfigured parent. */
export function automaticCatalogFallbacks(
  locale: string,
  locales: readonly string[],
  defaultLocale: string
): string[] {
  const configuredParents = (value: string): string[] => {
    const identity = canonicalizeLocale(value);
    const candidates = identity ? localeLookupCandidates(identity).slice(1) : [];
    const parents: string[] = [];
    for (const candidate of candidates) {
      const matched = matchConfiguredLocale(candidate, locales);
      if (matched !== undefined) parents.push(matched);
    }
    return parents;
  };
  // Like Rust, finish the requested locale's structural chain before the
  // default locale's chain. Preserve the explicit default slot and never
  // probe unconfigured structural parents or append an implicit English
  // catalog. Dedupe canonical identities across both chains.
  return fallbackLoadLocales(locale, undefined, false, [
    ...configuredParents(locale),
    defaultLocale,
    ...configuredParents(defaultLocale),
  ]);
}

/** One loader call per canonical identity, excluding the primary and direct fallback. */
export function fallbackLoadLocales(
  locale: string,
  first: string | undefined,
  direct: boolean,
  additional: readonly string[] | undefined
): string[] {
  const seen = new Set([canonicalizeLocale(locale)]);
  if (direct && first !== undefined) seen.add(canonicalizeLocale(first));
  const result: string[] = [];
  for (const candidate of [...(first !== undefined && !direct ? [first] : []), ...(additional ?? [])]) {
    const identity = canonicalizeLocale(candidate);
    if (identity === undefined || seen.has(identity)) continue;
    seen.add(identity);
    result.push(candidate);
  }
  return result;
}

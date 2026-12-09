import { canonicalizeLocale, localeLookupCandidates, matchConfiguredLocale } from "./utils.js";
function automaticCatalogFallbacks(locale, locales, defaultLocale) {
  const identity = canonicalizeLocale(locale);
  const candidates = identity ? localeLookupCandidates(identity).slice(1) : [];
  const parents = [];
  for (const candidate of candidates) {
    const matched = matchConfiguredLocale(candidate, locales);
    if (matched !== void 0) parents.push(matched);
  }
  return fallbackLoadLocales(locale, void 0, false, [...parents, defaultLocale]);
}
function fallbackLoadLocales(locale, first, direct, additional) {
  const seen = /* @__PURE__ */ new Set([canonicalizeLocale(locale)]);
  if (direct && first !== void 0) seen.add(canonicalizeLocale(first));
  const result = [];
  for (const candidate of [...first !== void 0 && !direct ? [first] : [], ...additional ?? []]) {
    const identity = canonicalizeLocale(candidate);
    if (identity === void 0 || seen.has(identity)) continue;
    seen.add(identity);
    result.push(candidate);
  }
  return result;
}
export {
  automaticCatalogFallbacks,
  fallbackLoadLocales
};

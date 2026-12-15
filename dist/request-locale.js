import { canonicalizeLocale } from "./utils.js";
function resolveStoredRequestLocale(storedLocale, allowedLocales, requestedLocales) {
  if (!storedLocale) return void 0;
  const canonical = canonicalizeLocale(storedLocale);
  const matched = canonical === void 0 ? void 0 : allowedLocales.find(
    (locale) => canonicalizeLocale(locale) === canonical
  );
  if (matched) return matched;
  if (requestedLocales !== void 0) {
    throw new Error(`[next-fluent] Unsupported request locale: ${storedLocale}`);
  }
  return canonical;
}
export {
  resolveStoredRequestLocale
};

import { matchSupportedLocale } from "./utils.js";
function resolveStoredRequestLocale(storedLocale, allowedLocales, requestedLocales) {
  if (!storedLocale) return void 0;
  const matched = matchSupportedLocale(storedLocale, allowedLocales);
  if (matched) return matched;
  if (requestedLocales !== void 0) {
    throw new Error(`[next-fluent] Unsupported request locale: ${storedLocale}`);
  }
  return storedLocale;
}
export {
  resolveStoredRequestLocale
};

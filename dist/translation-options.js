import { toFluentSource } from "./catalog.js";
import { canonicalizeLocale } from "./utils.js";
function snapshotMessageSource(source) {
  if (source === void 0) return void 0;
  return toFluentSource(source);
}
function validateFallbackLocale(value) {
  if (value === void 0) return void 0;
  if (typeof value !== "string" || !canonicalizeLocale(value)) {
    throw new Error('[next-fluent] "fallbackLocale" must be a valid locale string.');
  }
  return value;
}
function snapshotFallbackLocales(value) {
  if (value === void 0) return void 0;
  if (!Array.isArray(value)) {
    throw new Error('[next-fluent] "fallbackLocales" must be an array of locale strings.');
  }
  const entries = value;
  const snapshot = [];
  for (let index = 0; index < entries.length; index++) {
    if (!Object.hasOwn(entries, index)) {
      throw new Error('[next-fluent] "fallbackLocales" must not be sparse.');
    }
    const fallback = entries[index];
    if (fallback === null || fallback === "") continue;
    if (typeof fallback !== "string" || !canonicalizeLocale(fallback)) {
      throw new Error('[next-fluent] "fallbackLocales" must contain only valid locale strings.');
    }
    snapshot.push(fallback);
  }
  return snapshot;
}
const functionSnapshots = /* @__PURE__ */ new WeakSet();
function snapshotFluentFunctions(functions) {
  if (functions === void 0) return void 0;
  if (functionSnapshots.has(functions)) return functions;
  const snapshot = Object.freeze({ ...functions });
  functionSnapshots.add(snapshot);
  return snapshot;
}
function snapshotRichTranslationValues(values) {
  if (values === void 0) return void 0;
  const entries = Object.entries(values).map(([key, value]) => [
    key,
    value instanceof Date ? new Date(Date.prototype.getTime.call(value)) : value
  ]);
  return Object.fromEntries(entries);
}
function snapshotTranslationOptions(options) {
  return {
    ...options,
    messages: snapshotMessageSource(options.messages),
    fallbackMessages: snapshotMessageSource(options.fallbackMessages),
    fallbackLocale: validateFallbackLocale(options.fallbackLocale),
    fallbackLocales: snapshotFallbackLocales(options.fallbackLocales),
    defaultTranslationValues: snapshotRichTranslationValues(options.defaultTranslationValues),
    functions: snapshotFluentFunctions(options.functions)
  };
}
export {
  snapshotFallbackLocales,
  snapshotFluentFunctions,
  snapshotRichTranslationValues,
  snapshotTranslationOptions,
  validateFallbackLocale
};

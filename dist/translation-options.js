import { toFluentSource } from "./catalog.js";
function snapshotMessageSource(source) {
  if (source === void 0) return void 0;
  const normalized = toFluentSource(source);
  if (!Array.isArray(normalized)) return normalized;
  const entries = normalized;
  const snapshot = [];
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (!Object.hasOwn(entries, index) || typeof entry !== "string") {
      throw new TypeError("[next-fluent] Catalog source arrays must contain only own FTL source strings.");
    }
    snapshot.push(entry);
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
    value instanceof Date ? new Date(value.getTime()) : value
  ]);
  return Object.fromEntries(entries);
}
function snapshotTranslationOptions(options) {
  return {
    ...options,
    messages: snapshotMessageSource(options.messages),
    fallbackMessages: snapshotMessageSource(options.fallbackMessages),
    fallbackLocales: Array.isArray(options.fallbackLocales) ? options.fallbackLocales.slice() : options.fallbackLocales,
    defaultTranslationValues: snapshotRichTranslationValues(options.defaultTranslationValues),
    functions: snapshotFluentFunctions(options.functions)
  };
}
export {
  snapshotFluentFunctions,
  snapshotRichTranslationValues,
  snapshotTranslationOptions
};

import { isJsonCatalog, toFluentSource, jsonCatalogEntries, MAX_JSON_DEPTH } from "./catalog.js";
import { snapshotFallbackLocales, snapshotFluentFunctions, snapshotRichTranslationValues } from "./translation-options.js";
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function cloneCatalogValue(value, seen, active, depth) {
  if (depth > MAX_JSON_DEPTH) {
    throw new RangeError("[next-fluent] JSON catalog is nested more than 32 levels deep.");
  }
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    throw new TypeError("[next-fluent] JSON catalog values cannot be arrays.");
  }
  if (!isJsonCatalog(value)) {
    throw new TypeError("[next-fluent] JSON catalog values must be plain objects or scalar messages.");
  }
  if (active.has(value)) {
    throw new TypeError("[next-fluent] JSON catalog contains a cyclic object reference.");
  }
  const previous = seen.get(value);
  if (previous !== void 0) return previous;
  const clone = Object.create(Reflect.getPrototypeOf(value));
  seen.set(value, clone);
  active.add(value);
  for (const [key, entry] of jsonCatalogEntries(value)) {
    Object.defineProperty(clone, key, {
      value: cloneCatalogValue(entry, seen, active, depth + 1),
      enumerable: true,
      configurable: true,
      writable: true
    });
  }
  active.delete(value);
  return clone;
}
function snapshotCatalogSource(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return toFluentSource(value);
  }
  if (isJsonCatalog(value)) {
    return cloneCatalogValue(value, /* @__PURE__ */ new WeakMap(), /* @__PURE__ */ new WeakSet(), -1);
  }
  return value;
}
function snapshotFormatGroup(group) {
  if (!isRecord(group)) return group;
  const clone = {};
  for (const [name, options] of Object.entries(group)) {
    Object.defineProperty(clone, name, {
      value: isRecord(options) ? { ...options } : options,
      enumerable: true,
      configurable: true,
      writable: true
    });
  }
  return clone;
}
function cloneFormats(formats) {
  if (!isRecord(formats)) return formats;
  return {
    ...formats,
    dateTime: snapshotFormatGroup(formats.dateTime),
    number: snapshotFormatGroup(formats.number),
    relativeTime: snapshotFormatGroup(formats.relativeTime),
    list: snapshotFormatGroup(formats.list)
  };
}
function snapshotFunctionTable(value) {
  if (!isRecord(value)) return value;
  return snapshotFluentFunctions(value);
}
function snapshotRequestConfigResult(value) {
  if (!isRecord(value)) return value;
  const snapshot = { ...value };
  const defaults = snapshot.defaultTranslationValues;
  return {
    ...snapshot,
    messages: snapshotCatalogSource(snapshot.messages),
    fallbackMessages: snapshotCatalogSource(snapshot.fallbackMessages),
    fallbackLocales: snapshotFallbackLocales(snapshot.fallbackLocales),
    defaultTranslationValues: isRecord(defaults) ? snapshotRichTranslationValues(defaults) : defaults,
    now: snapshot.now instanceof Date ? new Date(Date.prototype.getTime.call(snapshot.now)) : snapshot.now,
    functions: snapshotFunctionTable(snapshot.functions),
    formats: cloneFormats(snapshot.formats)
  };
}
export {
  cloneFormats,
  snapshotRequestConfigResult
};

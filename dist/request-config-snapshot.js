import { isJsonCatalog, toFluentSource } from "./catalog.js";
import { snapshotFallbackLocales, snapshotFluentFunctions, snapshotRichTranslationValues } from "./translation-options.js";
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function cloneCatalogValue(value, seen) {
  if (value === null || typeof value !== "object") return value;
  const previous = seen.get(value);
  if (previous !== void 0) return previous;
  if (Array.isArray(value)) {
    const clone2 = new Array(value.length);
    seen.set(value, clone2);
    for (let index = 0; index < value.length; index++) {
      if (Object.hasOwn(value, index)) {
        clone2[index] = cloneCatalogValue(value[index], seen);
      }
    }
    return clone2;
  }
  if (!isJsonCatalog(value)) return value;
  const clone = Object.create(Reflect.getPrototypeOf(value));
  seen.set(value, clone);
  for (const [key, entry] of Object.entries(value)) {
    Object.defineProperty(clone, key, {
      value: cloneCatalogValue(entry, seen),
      enumerable: true,
      configurable: true,
      writable: true
    });
  }
  return clone;
}
function snapshotCatalogSource(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return toFluentSource(value);
  }
  if (isJsonCatalog(value)) {
    return cloneCatalogValue(value, /* @__PURE__ */ new WeakMap());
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
  const defaults = value.defaultTranslationValues;
  return {
    ...value,
    messages: snapshotCatalogSource(value.messages),
    fallbackMessages: snapshotCatalogSource(value.fallbackMessages),
    fallbackLocales: snapshotFallbackLocales(value.fallbackLocales),
    defaultTranslationValues: isRecord(defaults) ? snapshotRichTranslationValues(defaults) : defaults,
    now: value.now instanceof Date ? new Date(value.now.getTime()) : value.now,
    functions: snapshotFunctionTable(value.functions),
    formats: cloneFormats(value.formats)
  };
}
export {
  cloneFormats,
  snapshotRequestConfigResult
};

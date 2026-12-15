import { isJsonCatalog, toFluentSource, jsonCatalogEntries, MAX_JSON_DEPTH } from './catalog';
import type { Formats, RichTranslationValues } from './types';
import { snapshotFallbackLocales, snapshotFluentFunctions, snapshotRichTranslationValues } from './translation-options';

function isRecord<T>(value: T): value is T & Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Clone valid JSON catalog shape before it enters the request cache. */
function cloneCatalogValue(
  value: unknown,
  seen: WeakMap<object, unknown>,
  active: WeakSet<object>,
  depth: number
): unknown {
  // The catalog root is depth -1, matching jsonToFluent's first key at 0.
  if (depth > MAX_JSON_DEPTH) {
    throw new RangeError('[next-fluent] JSON catalog is nested more than 32 levels deep.');
  }
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    throw new TypeError('[next-fluent] JSON catalog values cannot be arrays.');
  }
  if (!isJsonCatalog(value)) {
    throw new TypeError('[next-fluent] JSON catalog values must be plain objects or scalar messages.');
  }
  if (active.has(value)) {
    throw new TypeError('[next-fluent] JSON catalog contains a cyclic object reference.');
  }
  const previous = seen.get(value);
  if (previous !== undefined) return previous;
  const clone = Object.create(Reflect.getPrototypeOf(value)) as Record<string, unknown>;
  seen.set(value, clone);
  active.add(value);
  for (const [key, entry] of jsonCatalogEntries(value)) {
    Object.defineProperty(clone, key, {
      value: cloneCatalogValue(entry, seen, active, depth + 1),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  active.delete(value);
  return clone;
}

function snapshotCatalogSource(value: unknown): unknown {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    // A top-level catalog array is FTL, not arbitrary JSON. Validate before
    // cloning so accessors cannot be materialized into apparently valid data.
    return toFluentSource(value);
  }
  if (isJsonCatalog(value)) {
    return cloneCatalogValue(value, new WeakMap(), new WeakSet(), -1);
  }
  return value;
}

function snapshotFormatGroup<T>(group: T): T {
  if (!isRecord(group)) return group;
  const clone: Record<string, unknown> = {};
  for (const [name, options] of Object.entries(group)) {
    // Named formats are user keys; define them as data properties so `__proto__`
    // remains a valid own key instead of invoking Object.prototype's setter.
    Object.defineProperty(clone, name, {
      value: isRecord(options) ? { ...options } : options,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return clone as T;
}

/** Make a caller-owned copy of every named Intl preset and its option record. */
export function cloneFormats(formats: Formats | undefined): Formats | undefined {
  if (!isRecord(formats)) return formats;
  return {
    ...formats,
    dateTime: snapshotFormatGroup(formats.dateTime),
    number: snapshotFormatGroup(formats.number),
    relativeTime: snapshotFormatGroup(formats.relativeTime),
    list: snapshotFormatGroup(formats.list),
  };
}

function snapshotFunctionTable(value: unknown): unknown {
  if (!isRecord(value)) return value;
  return snapshotFluentFunctions(value as Record<string, import('./types').FluentFunction>);
}

/**
 * Copy the mutable parts of a request-config result. The request cache keeps
 * one private snapshot; each loadConfig() call takes another copy before it
 * returns data to a translator or to a public snapshot/getMessages API.
 */
export function snapshotRequestConfigResult(value: unknown): unknown {
  if (!isRecord(value)) return value;
  // Read loader-owned properties once, then validate and clone that exact
  // result. In particular, never re-read an accessor after the initial spread.
  const snapshot = { ...value };
  const defaults = snapshot.defaultTranslationValues;
  return {
    ...snapshot,
    messages: snapshotCatalogSource(snapshot.messages),
    fallbackMessages: snapshotCatalogSource(snapshot.fallbackMessages),
    fallbackLocales: snapshotFallbackLocales(snapshot.fallbackLocales),
    defaultTranslationValues: isRecord(defaults)
      ? snapshotRichTranslationValues(defaults as RichTranslationValues)
      : defaults,
    now: snapshot.now instanceof Date ? new Date(Date.prototype.getTime.call(snapshot.now)) : snapshot.now,
    functions: snapshotFunctionTable(snapshot.functions),
    formats: cloneFormats(snapshot.formats as Formats | undefined),
  };
}

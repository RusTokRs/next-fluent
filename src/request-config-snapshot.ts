import { isJsonCatalog, toFluentSource } from './catalog';
import type { Formats, RichTranslationValues } from './types';
import { snapshotFallbackLocales, snapshotFluentFunctions, snapshotRichTranslationValues } from './translation-options';

function isRecord<T>(value: T): value is T & Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Clone mutable JSON-like catalog values without changing their public shape. */
function cloneCatalogValue(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (value === null || typeof value !== 'object') return value;
  const previous = seen.get(value);
  if (previous !== undefined) return previous;

  if (Array.isArray(value)) {
    const clone: unknown[] = new Array(value.length);
    seen.set(value, clone);
    for (let index = 0; index < value.length; index++) {
      if (Object.hasOwn(value, index)) {
        clone[index] = cloneCatalogValue(value[index], seen);
      }
    }
    return clone;
  }

  if (!isJsonCatalog(value)) return value;
  const clone = Object.create(Reflect.getPrototypeOf(value)) as Record<string, unknown>;
  seen.set(value, clone);
  for (const [key, entry] of Object.entries(value)) {
    Object.defineProperty(clone, key, {
      value: cloneCatalogValue(entry, seen),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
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
    return cloneCatalogValue(value, new WeakMap());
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
  const defaults = value.defaultTranslationValues;
  return {
    ...value,
    messages: snapshotCatalogSource(value.messages),
    fallbackMessages: snapshotCatalogSource(value.fallbackMessages),
    fallbackLocales: snapshotFallbackLocales(value.fallbackLocales),
    defaultTranslationValues: isRecord(defaults)
      ? snapshotRichTranslationValues(defaults as RichTranslationValues)
      : defaults,
    now: value.now instanceof Date ? new Date(value.now.getTime()) : value.now,
    functions: snapshotFunctionTable(value.functions),
    formats: cloneFormats(value.formats as Formats | undefined),
  };
}

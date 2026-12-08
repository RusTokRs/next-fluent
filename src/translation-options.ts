import { toFluentSource, type MessageSource } from './catalog';
import type { FluentFunction, RichTranslationValues } from './types';

interface TranslationOptions {
  messages?: MessageSource;
  fallbackMessages?: MessageSource;
  fallbackLocales?: readonly string[];
  defaultTranslationValues?: RichTranslationValues;
  functions?: Record<string, FluentFunction>;
}

/** Convert mutable catalog objects to a stable source and copy source arrays. */
function snapshotMessageSource(source: MessageSource | undefined): MessageSource | undefined {
  if (source === undefined) return undefined;
  const normalized = toFluentSource(source);
  if (!Array.isArray(normalized)) return normalized;

  const entries: readonly unknown[] = normalized;
  const snapshot: string[] = [];
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (!Object.hasOwn(entries, index) || typeof entry !== 'string') {
      throw new TypeError('[next-fluent] Catalog source arrays must contain only own FTL source strings.');
    }
    snapshot.push(entry);
  }
  return snapshot;
}

const functionSnapshots = new WeakSet<object>();

/** Copy the caller's function map while keeping one stable private cache identity. */
export function snapshotFluentFunctions(
  functions: Record<string, FluentFunction> | undefined
): Record<string, FluentFunction> | undefined {
  if (functions === undefined) return undefined;
  if (functionSnapshots.has(functions)) return functions;
  const snapshot = Object.freeze({ ...functions });
  functionSnapshots.add(snapshot);
  return snapshot;
}

/** Copy Date-valued defaults so neither the caller nor a sibling can mutate them. */
export function snapshotRichTranslationValues(
  values: RichTranslationValues | undefined
): RichTranslationValues | undefined {
  if (values === undefined) return undefined;
  const entries = Object.entries(values).map(([key, value]) => [
    key,
    value instanceof Date ? new Date(value.getTime()) : value,
  ] as const);
  return Object.fromEntries<RichTranslationValues[string]>(entries);
}

/**
 * Snapshot caller-owned translation data before any asynchronous locale or
 * request-config lookup. Strings are immutable; JSON catalogs are serialized
 * to FTL now; arrays and default values get independent copies, including Date
 * values nested in the defaults map.
 */
export function snapshotTranslationOptions<T extends TranslationOptions>(options: T): T {
  return {
    ...options,
    messages: snapshotMessageSource(options.messages),
    fallbackMessages: snapshotMessageSource(options.fallbackMessages),
    fallbackLocales: Array.isArray(options.fallbackLocales)
      ? options.fallbackLocales.slice()
      : options.fallbackLocales,
    defaultTranslationValues: snapshotRichTranslationValues(options.defaultTranslationValues),
    functions: snapshotFluentFunctions(options.functions),
  };
}

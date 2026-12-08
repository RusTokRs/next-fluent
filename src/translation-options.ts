import { toFluentSource, type MessageSource } from './catalog';
import type { RichTranslationValues } from './types';

interface TranslationOptions {
  messages?: MessageSource;
  fallbackMessages?: MessageSource;
  fallbackLocales?: readonly string[];
  defaultTranslationValues?: RichTranslationValues;
}

/** Convert mutable catalog objects to a stable source and copy source arrays. */
function snapshotMessageSource(source: MessageSource | undefined): MessageSource | undefined {
  if (source === undefined) return undefined;
  const normalized = toFluentSource(source);
  if (!Array.isArray(normalized)) return normalized;

  const snapshot = normalized.slice();
  for (let index = 0; index < snapshot.length; index++) {
    if (!Object.hasOwn(snapshot, index) || typeof snapshot[index] !== 'string') {
      throw new TypeError('[next-fluent] Catalog source arrays must contain only own FTL source strings.');
    }
  }
  return snapshot;
}

/**
 * Snapshot caller-owned translation data before any asynchronous locale or
 * request-config lookup. Strings are immutable; JSON catalogs are serialized
 * to FTL now; arrays and default values get independent shallow copies.
 */
export function snapshotTranslationOptions<T extends TranslationOptions>(options: T): T {
  return {
    ...options,
    messages: snapshotMessageSource(options.messages),
    fallbackMessages: snapshotMessageSource(options.fallbackMessages),
    fallbackLocales: Array.isArray(options.fallbackLocales)
      ? options.fallbackLocales.slice()
      : options.fallbackLocales,
    defaultTranslationValues: options.defaultTranslationValues === undefined
      ? undefined
      : { ...options.defaultTranslationValues },
  } as T;
}

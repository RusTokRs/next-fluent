import type { Formatter, FormatterOptions } from './types';
import { canonicalizeLocale } from './utils';
import { LRUCache } from './lru';

const MAX_CACHE_SIZE = 200;

// Every option read by the Intl formatters exported below. Intl uses ordinary
// property lookup, so an option inherited from Object.prototype can affect the
// constructed formatter even though it is absent from Object.keys(options).
const DATE_TIME_OPTIONS = [
  'localeMatcher', 'calendar', 'numberingSystem', 'hour12', 'hourCycle',
  'timeZone', 'weekday', 'era', 'year', 'month', 'day', 'dayPeriod',
  'hour', 'minute', 'second', 'fractionalSecondDigits', 'timeZoneName',
  'formatMatcher', 'dateStyle', 'timeStyle',
] as const;

const INTL_OPTION_NAMES = new Set([
  'calendar',
  'compactDisplay',
  'currency',
  'currencyDisplay',
  'currencySign',
  'dateStyle',
  'day',
  'dayPeriod',
  'era',
  'fractionalSecondDigits',
  'formatMatcher',
  'hour',
  'hour12',
  'hourCycle',
  'localeMatcher',
  'maximumFractionDigits',
  'maximumSignificantDigits',
  'minimumFractionDigits',
  'minimumIntegerDigits',
  'minimumSignificantDigits',
  'minute',
  'month',
  'notation',
  'numberingSystem',
  'numeric',
  'roundingIncrement',
  'roundingMode',
  'roundingPriority',
  'second',
  'signDisplay',
  'style',
  'timeStyle',
  'timeZone',
  'timeZoneName',
  'trailingZeroDisplay',
  'type',
  'unit',
  'unitDisplay',
  'useGrouping',
  'weekday',
  'year',
]);

// Only cache flat, own-data option records. Intl also reads inherited,
// non-enumerable and accessor properties, and coerces object-valued options.
// Those cases must not hit a formatter built for a different option set.
// Bound the key and avoid calling user getters or toJSON during serialization.
function formatterCacheKey(locale: string, options: unknown): string | undefined {
  if (locale.length > 64) return undefined;
  if (options === undefined) return JSON.stringify([locale, []]);
  if (options === null || typeof options !== 'object') return undefined;
  try {
    const prototype: unknown = Object.getPrototypeOf(options);
    if (prototype !== null && prototype !== Object.prototype) return undefined;
    const names = Object.getOwnPropertyNames(options).sort();
    if (names.length > 64) return undefined;
    const ownNames = new Set(names);
    let inheritedPrototype = prototype;
    while (inheritedPrototype !== null) {
      for (const name of INTL_OPTION_NAMES) {
        if (!ownNames.has(name) && Object.hasOwn(inheritedPrototype, name)) {
          // Intl reads inherited dictionary members too. Omitting one from the
          // cache key could reuse a formatter after prototype pollution changes
          // the effective options, so bypass caching for this call.
          return undefined;
        }
      }
      inheritedPrototype = Object.getPrototypeOf(inheritedPrototype) as object | null;
    }
    const entries: [string, string, string][] = [];
    let length = locale.length;
    for (const name of names) {
      const descriptor = Object.getOwnPropertyDescriptor(options, name);
      if (!descriptor || !('value' in descriptor)) return undefined;
      const value: unknown = descriptor.value;
      if (value === undefined) continue;
      if (value !== null && typeof value !== 'string' &&
          typeof value !== 'number' && typeof value !== 'boolean') return undefined;
      const encoded = String(value);
      length += name.length + encoded.length;
      if (length > 4096) return undefined;
      entries.push([name, value === null ? 'null' : typeof value, encoded]);
    }
    const key = JSON.stringify([locale, entries]);
    return key.length <= 4096 ? key : undefined;
  } catch {
    return undefined;
  }
}

const dtfCache = new LRUCache<Intl.DateTimeFormat>(MAX_CACHE_SIZE);
const nfCache = new LRUCache<Intl.NumberFormat>(MAX_CACHE_SIZE);
const rtfCache = new LRUCache<Intl.RelativeTimeFormat>(MAX_CACHE_SIZE);
const lfCache = new LRUCache<Intl.ListFormat>(MAX_CACHE_SIZE);

export function clearFormatterCache(): void {
  dtfCache.clear();
  nfCache.clear();
  rtfCache.clear();
  lfCache.clear();
  warnedFormats.clear();
  warnedDateTimes.clear();
  warnedIntlRefusals.clear();
}

/** Unknown format names already reported, so a list render cannot spam logs. */
const warnedFormats = new Set<string>();
/** Unusable `dateTime` configurations already reported, keyed by locale + cause. */
const warnedDateTimes = new Set<string>();
/** Configurations `Intl` refused, already reported, keyed by locale + kind + options. */
const warnedIntlRefusals = new Set<string>();
const MAX_WARNED_FORMATS = 200;

/** Reports a formatter misconfiguration once per key, with a bounded key set. */
function warnOnce(store: Set<string>, key: string, message: string): void {
  if (store.has(key)) return;
  if (store.size >= MAX_WARNED_FORMATS) store.clear();
  store.add(key);
  console.warn(message);
}

/**
 * Resolves a named format (`'short'`) against the configured presets, or passes
 * `Intl` options through unchanged. Unknown names are reported once and fall
 * back to default formatting instead of throwing during render.
 */
function resolveFormat<T>(
  presets: Record<string, T> | undefined,
  options: T | string | undefined,
  kind: string
): T | undefined {
  if (options === undefined || typeof options !== 'string') return options;
  const preset = presets && Object.hasOwn(presets, options) ? presets[options] : undefined;
  if (!preset) {
    warnOnce(
      warnedFormats,
      `${kind}::${options}`,
      `[next-fluent] Unknown ${kind} format "${options}". Configure it in the request config "formats" option.`
    );
    return undefined;
  }
  return preset;
}

/**
 * Whether `Intl` accepts this time zone on its own.
 *
 * `new Intl.DateTimeFormat` throws for a zone that does not exist *and* for an
 * option combination it refuses, so the two have to be told apart before the
 * zone is blamed: `"UTC"` is a perfectly usable zone that
 * `Intl.supportedValuesOf('timeZone')` does not even list. The probe runs only
 * on the error path.
 */
function usableTimeZone(timeZone: string): boolean {
  try {
    // Zone validity is independent of the requested locale.
    return Boolean(new Intl.DateTimeFormat('en', { timeZone }));
  } catch {
    return false;
  }
}

/**
 * Reports, once per locale and option set, that `Intl` refused the options of
 * `number` or `relativeTime` and what was rendered instead.
 *
 * The message names what was refused and what came out, never a cause: `Intl`
 * throws the same `RangeError` for an unknown currency code, a non-existent
 * unit and an out-of-range fraction-digit count, so an explanation guessing
 * between them would send the reader after the wrong option. Without it the
 * failure is invisible — `number(1234.5, { style: 'currency' })` renders
 * `1234.5`, which reads like a correct number rather than like a currency that
 * was never formatted. This is the `dateTime` contract (audit pass 8) applied to
 * the two formatters that were still degrading silently.
 */
function warnIntlRefusal(
  kind: 'number' | 'relativeTime',
  locale: string,
  options: Intl.NumberFormatOptions | Intl.RelativeTimeFormatOptions | undefined,
  fallback: string
): void {
  warnOnce(
    warnedIntlRefusals,
    `${kind}::${formatterCacheKey(locale, options) ?? '<uncacheable>'}`,
    `[next-fluent] Intl refused these ${kind} options for "${locale}" ` +
      `(${Object.keys(options ?? {}).join(', ')}); the value was rendered as ` +
      `${JSON.stringify(fallback)}.`
  );
}

type TemporalInput = { date: Date; kind: 'instant' | 'date' | 'wall' };

function validUtcYear(date: Date): boolean {
  const year = date.getUTCFullYear();
  return year >= 1 && year <= 9999;
}

// Validate the calendar fields before applying an offset. Date.parse alone
// accepts some impossible dates, and offset-free date-times use the host zone.
function parseTemporalInput(value: Date | number | string): TemporalInput | undefined {
  if (typeof value === 'string') {
    if (value.length < 10 || value.length > 35) return undefined;
    const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
    if (!match || match[0] !== value) return undefined;
    const [, day, time, fraction, offset] = match;
    const base = day + 'T' + (time ?? '00:00:00');
    const wall = new Date(base + 'Z');
    if (!validUtcYear(wall) || wall.toISOString().slice(0, 19) !== base) return undefined;
    if (!time) return { date: wall, kind: 'date' };
    // Date/Intl display at most millisecond precision. Keep the first three
    // digits without rounding across a second boundary.
    const millis = Number((fraction ?? '').padEnd(3, '0').slice(0, 3));
    let offsetMinutes = 0;
    if (offset && offset !== 'Z') {
      const hours = Number(offset.slice(1, 3));
      const minutes = Number(offset.slice(4, 6));
      if (hours > 23 || minutes > 59 || offset === '-00:00') return undefined;
      offsetMinutes = (hours * 60 + minutes) * (offset[0] === '-' ? -1 : 1);
    }
    const date = new Date(wall.getTime() + millis - offsetMinutes * 60_000);
    return validUtcYear(date) ? { date, kind: offset ? 'instant' : 'wall' } : undefined;
  }
  let millis: number;
  try {
    millis = typeof value === 'number' ? value : Date.prototype.getTime.call(value);
  } catch {
    return undefined;
  }
  if (!Number.isSafeInteger(millis)) return undefined;
  const date = new Date(millis);
  return validUtcYear(date) ? { date, kind: 'instant' } : undefined;
}

export function createFormatter(optionsOrLocale: string | FormatterOptions): Formatter {
  const options: FormatterOptions =
    typeof optionsOrLocale === 'string' ? { locale: optionsOrLocale } : optionsOrLocale;

  const rawLocale = options.locale || 'en';
  const locale = canonicalizeLocale(rawLocale) || rawLocale;
  const timeZone = options.timeZone;
  const formats = options.formats;

  return {
    locale,
    timeZone,

    dateTime(
      value: Date | number | string,
      dtfOptionsOrName?: Intl.DateTimeFormatOptions | string
    ): string {
      const dtfOptions = resolveFormat(formats?.dateTime, dtfOptionsOrName, 'dateTime');
      const temporal = parseTemporalInput(value);
      if (!temporal) return String(value);
      const { date, kind } = temporal;

      // Intl reads dictionary members by property lookup, not by enumeration.
      // Capture inherited and non-enumerable options as well as own getters,
      // and read each getter only once. The result is a detached record.
      const mergedOptions = Object.create(null) as Intl.DateTimeFormatOptions;
      try {
        for (const name of DATE_TIME_OPTIONS) {
          const option = dtfOptions?.[name];
          if (option !== undefined) Object.defineProperty(mergedOptions, name, {
            value: option, enumerable: true, configurable: true, writable: true,
          });
        }
        if (mergedOptions.timeZone === undefined) mergedOptions.timeZone = timeZone;
      } catch {
        warnOnce(warnedDateTimes, `options::${locale}::access`,
          `[next-fluent] Could not read dateTime options for "${locale}"; the value was rendered as an ISO string.`);
        return date.toISOString();
      }

      if (kind !== 'instant') {
        // Civil dates and wall times do not identify an instant. Never let
        // Date or Intl silently choose one using a machine's time zone.
        // With an explicit target zone require an offset-bearing input.
        if (mergedOptions.timeZone !== undefined) return String(value);
        if (kind === 'date' && [
          'timeStyle', 'hour', 'minute', 'second', 'dayPeriod',
          'fractionalSecondDigits', 'timeZoneName',
        ].some((name) => mergedOptions[name as keyof Intl.DateTimeFormatOptions] !== undefined)) {
          return String(value);
        }
        // UTC is only a representation of the civil fields, not an inferred
        // time zone. It prevents a date changing between server and browser.
        mergedOptions.timeZone = 'UTC';
      }

      const cacheKey = formatterCacheKey(locale, mergedOptions);
      // An implicit runtime zone can change (for example process.env.TZ in
      // Node). Only reuse a formatter whose zone was explicitly specified.
      const reusable = cacheKey !== undefined && mergedOptions.timeZone !== undefined;
      let formatter = reusable ? dtfCache.get(cacheKey) : undefined;
      if (!formatter) {
        let candidate: Intl.DateTimeFormat | undefined;
        try {
          candidate = new Intl.DateTimeFormat(locale, mergedOptions);
        } catch {
          // An explicitly requested but invalid zone must never fall back to
          // the machine's zone: server and browser may otherwise display
          // different local dates for the same instant.
          const requestedTimeZone = mergedOptions.timeZone;

          if (requestedTimeZone === undefined || usableTimeZone(requestedTimeZone)) {
            // The zone is fine, so what Intl refused is the options. One
            // combination is forbidden outright: a `dateStyle` or `timeStyle`
            // next to any component option (`{ dateStyle, timeZoneName }` throws
            // a TypeError that names neither). Dropping the style is the retry
            // that keeps a localized value, and the warning is emitted only when
            // that retry succeeds — so neither message is a guess about the
            // cause. Intl errors with no such rescue (an out-of-range
            // `hourCycle`, say) are reported as refused rather than explained.
            const { dateStyle, timeStyle, ...components } = mergedOptions;
            const hasComponent = [
              'weekday', 'era', 'year', 'month', 'day', 'dayPeriod', 'hour',
              'minute', 'second', 'fractionalSecondDigits', 'timeZoneName',
            ].some((key) => components[key as keyof typeof components] !== undefined);
            let withoutStyle: Intl.DateTimeFormat | undefined;
            if (
              (dateStyle !== undefined || timeStyle !== undefined) &&
              hasComponent
            ) {
              try {
                withoutStyle = new Intl.DateTimeFormat(locale, components);
              } catch {
                withoutStyle = undefined;
              }
            }
            if (withoutStyle) {
              candidate = withoutStyle;
              warnOnce(
                warnedDateTimes,
                `options::${cacheKey ?? '<uncacheable>'}`,
                `[next-fluent] Intl refused these dateTime options for "${locale}" ` +
                  `(${Object.keys(mergedOptions).join(', ')}): \`dateStyle\` and \`timeStyle\` ` +
                  'cannot be combined with any other component option, so the style was ignored.'
              );
            } else {
              warnOnce(
                warnedDateTimes,
                `options::${cacheKey ?? '<uncacheable>'}`,
                `[next-fluent] Intl refused these dateTime options for "${locale}" ` +
                  `(${Object.keys(mergedOptions).join(', ')}); the value was rendered as an ISO string.`
              );
              return date.toISOString();
            }
          } else {
            warnOnce(
              warnedDateTimes,
              `timeZone::${locale}::${requestedTimeZone}`,
              `[next-fluent] Unknown time zone "${requestedTimeZone}" ` +
                '(see `requestConfig.timeZone`); the value was rendered as an ISO string.'
            );
            return date.toISOString();
          }
        }
        formatter = candidate;
        if (reusable) dtfCache.set(cacheKey, formatter);
      }

      try {
        // A UTC instant at either edge of the common 1–9999 domain may
        // cross the supported civil-year boundary in the display zone.
        const year = date.getUTCFullYear();
        if (year === 1 || year === 9999) {
          const parts = new Intl.DateTimeFormat('en-US', {
            calendar: 'gregory', numberingSystem: 'latn', era: 'short',
            year: 'numeric', timeZone: formatter.resolvedOptions().timeZone,
          }).formatToParts(date);
          const localYear = Number(parts.find((part) => part.type === 'year')?.value);
          if (parts.find((part) => part.type === 'era')?.value !== 'AD' ||
              !Number.isInteger(localYear) || localYear < 1 || localYear > 9999) {
            return String(value);
          }
        }
        return formatter.format(date);
      } catch {
        return date.toISOString();
      }
    },

    number(
      value: number | bigint,
      nfOptionsOrName?: Intl.NumberFormatOptions | string
    ): string {
      const nfOptions = resolveFormat(formats?.number, nfOptionsOrName, 'number');
      const cacheKey = formatterCacheKey(locale, nfOptions);
      let formatter = cacheKey === undefined ? undefined : nfCache.get(cacheKey);
      if (!formatter) {
        try {
          formatter = new Intl.NumberFormat(locale, nfOptions);
          if (cacheKey !== undefined) nfCache.set(cacheKey, formatter);
        } catch {
          warnIntlRefusal('number', locale, nfOptions, String(value));
          return String(value);
        }
      }

      try {
        return formatter.format(value);
      } catch {
        // A value `Intl.NumberFormat.format` rejects is the caller's data, not
        // a misconfiguration: `NaN`, `Infinity` and `-0` are all formattable, so
        // there is no option set to report and nothing to fix in the config.
        return String(value);
      }
    },

    relativeTime(
      value: number,
      unit: Intl.RelativeTimeFormatUnit,
      rtfOptionsOrName?: Intl.RelativeTimeFormatOptions | string
    ): string {
      const rtfOptions = resolveFormat(formats?.relativeTime, rtfOptionsOrName, 'relativeTime');
      const cacheKey = formatterCacheKey(locale, rtfOptions);
      let formatter = cacheKey === undefined ? undefined : rtfCache.get(cacheKey);
      if (!formatter) {
        try {
          formatter = new Intl.RelativeTimeFormat(locale, rtfOptions);
          if (cacheKey !== undefined) rtfCache.set(cacheKey, formatter);
        } catch {
          const fallback = `${value} ${unit}`;
          warnIntlRefusal('relativeTime', locale, rtfOptions, fallback);
          return fallback;
        }
      }

      try {
        return formatter.format(value, unit);
      } catch {
        return `${value} ${unit}`;
      }
    },

    list(
      value: Iterable<string> | number | bigint | boolean | symbol | null | undefined,
      lfOptionsOrName?: Intl.ListFormatOptions | string
    ): string {
      const fallback = (): string => {
        if (
          typeof value === 'string' ||
          typeof value === 'number' ||
          typeof value === 'bigint' ||
          typeof value === 'boolean' ||
          typeof value === 'symbol'
        ) {
          return String(value);
        }
        return '';
      };

      if (value === null || value === undefined) return '';
      let items: string[];
      if (typeof value === 'string') {
        items = [value];
      } else if (typeof value === 'object') {
        // Snapshot once: a one-shot iterator may already have been consumed
        // when Intl rejects a non-string item. Retrying it loses the data.
        try {
          if (typeof Reflect.get(value, Symbol.iterator) !== 'function') return fallback();
          items = Array.from(value);
        } catch {
          return fallback();
        }
      } else {
        return fallback();
      }
      const fallbackItems = (): string => {
        try {
          return items.join(', ');
        } catch {
          return fallback();
        }
      };
      const lfOptions = resolveFormat(formats?.list, lfOptionsOrName, 'list');
      const cacheKey = formatterCacheKey(locale, lfOptions);
      let formatter = cacheKey === undefined ? undefined : lfCache.get(cacheKey);
      if (!formatter) {
        try {
          formatter = new Intl.ListFormat(locale, lfOptions);
          if (cacheKey !== undefined) lfCache.set(cacheKey, formatter);
        } catch {
          return fallbackItems();
        }
      }

      try {
        return formatter.format(items);
      } catch {
        return fallbackItems();
      }
    },
  };
}

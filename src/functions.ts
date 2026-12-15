import { FluentDateTime, FluentNumber, type FluentFunction, type FluentValue } from '@fluent/bundle';
import { DATE_TIME_OPTIONS, parseTemporalInput, hasTimeFields, isSupportedDisplayYear, honorsDateTimePreferences, type TemporalInput } from './temporal';
import { LRUCache } from './lru';

/**
 * Unwraps FluentType wrapper to extract raw underlying value.
 */
export function unwrapFluentValue(val: unknown): unknown {
  if (typeof val !== 'object' || val === null) return val;
  try {
    const valueOf: unknown = Reflect.get(val, 'valueOf');
    if (typeof valueOf !== 'function' || valueOf === Object.prototype.valueOf) return val;
    return Reflect.apply(valueOf, val, []);
  } catch {
    return val;
  }
}

function formatFallbackValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Date) return value.toString();
  return '';
}

const numberFormatCache = new LRUCache<Intl.NumberFormat>(200);

/**
 * Argument sets `Intl` refused, already reported.
 *
 * A Fluent function runs inside `formatPattern`, where the pattern's own error
 * channel only sees what Fluent itself rejects — a function that catches its
 * own `Intl` failure reports nothing at all. `CURRENCY($price, currencyDisplay:
 * "nope")` therefore rendered `12.5 USD` in complete silence: a number that
 * looks deliberate, produced by a configuration that was never applied. The
 * formatter reports the same class of failure for `number` and `dateTime`, and
 * this is the FTL-side half of that contract.
 */
const refusedNumberFormats = new Set<string>();
const MAX_REFUSED_REPORTS = 200;

function warnRefusedFormat(
  name: string,
  locale: string,
  named: Record<string, FluentValue>,
  fallback: string
): void {
  const key = `${name}::${locale}::${Object.entries(named)
    .map(([k, v]) => `${k}=${formatFallbackValue(unwrapFluentValue(v))}`)
    .sort()
    .join(',')}`;
  if (refusedNumberFormats.has(key)) return;
  if (refusedNumberFormats.size >= MAX_REFUSED_REPORTS) refusedNumberFormats.clear();
  refusedNumberFormats.add(key);
  console.warn(
    `[next-fluent] Intl refused the options of ${name}() for "${locale}" ` +
      `(${key.split('::').slice(2).join('::')}); the value was rendered as ${JSON.stringify(fallback)}.`
  );
}

export function clearFunctionsCache(): void {
  numberFormatCache.clear();
  refusedNumberFormats.clear();
}

function getCachedNumberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const cacheKey = JSON.stringify([
    locale, options.style, options.currency, options.currencyDisplay,
    options.minimumFractionDigits === undefined ? undefined : String(options.minimumFractionDigits),
    options.maximumFractionDigits === undefined ? undefined : String(options.maximumFractionDigits),
  ]);
  let nf = numberFormatCache.get(cacheKey);
  if (!nf) {
    // Internal options are own data; do not let unrelated prototype properties
    // affect a cached formatter whose key cannot represent them.
    nf = new Intl.NumberFormat(locale, Object.assign(Object.create(null) as Intl.NumberFormatOptions, options));
    numberFormatCache.set(cacheKey, nf);
  }
  return nf;
}

// FluentNumber can carry exact integer strings from bigint translation
// arguments. Do not round those back through binary64 in display helpers.
// Preserve the existing coercion for other legacy CURRENCY/PERCENT inputs.
function displayNumber(raw: unknown): number | bigint | string {
  if (typeof raw === 'bigint') return raw;
  // Intl.NumberFormat in supported Node/Next runtimes accepts exact decimal
  // strings. Keep the bounded business-decimal input out of binary64.
  if (typeof raw === 'string' && /^-?\d+\.\d+$/.test(raw)) {
    if (raw.length > 256) {
      // Never silently switch an exact business decimal to binary64.
      throw new RangeError('Decimal display input exceeds the 256-character limit');
    }
    return raw;
  }
  let number: number;
  try {
    number = typeof raw === 'number' ? raw : Number(raw);
  } catch {
    return Number.NaN;
  }
  if (typeof raw === 'string' &&
      /^[+-]?\d+$/.test(raw) && !Number.isSafeInteger(number)) {
    try {
      return BigInt(raw);
    } catch {
      return number;
    }
  }
  if (!Number.isFinite(number) && !Number.isNaN(number)) {
    throw new RangeError('Non-finite decimal display input');
  }
  return number;
}

// Intl's type declarations can lag its exact decimal-string input support.
function formatDisplayNumber(formatter: Intl.NumberFormat, value: number | bigint | string): string {
  return formatter.format(value as number | bigint);
}

function percentFallback(value: number | bigint | string): string {
  if (typeof value !== 'string') {
    return `${typeof value === 'bigint' ? value * 100n : value * 100}%`;
  }
  const negative = value.startsWith('-');
  const [integer, fraction] = (negative ? value.slice(1) : value).split('.');
  const digits = integer + fraction.padEnd(2, '0');
  const point = integer.length + 2;
  const whole = digits.slice(0, point).replace(/^0+(?=\d)/, '');
  const rest = digits.slice(point);
  return `${negative ? '-' : ''}${whole}${rest ? '.' + rest : ''}%`;
}

// Retain Fluent's typed date result (including nested DATETIME/NUMBER calls)
// while preserving the distinction between a civil value and an instant.
class ValidatedFluentDateTime extends FluentDateTime {
  constructor(date: Date, opts: Intl.DateTimeFormatOptions, readonly kind: TemporalInput['kind']) {
    super(date, opts);
  }
}

function createDateTimeFunction(locale: string, timeZone?: string): FluentFunction {
  return (positional, named) => {
    const [arg] = positional;
    if (positional.length !== 1) throw new TypeError('DATETIME requires one argument');
    let raw = unwrapFluentValue(arg);
    // Bigint arguments are carried by FluentNumber as exact integer strings.
    if (arg instanceof FluentNumber && typeof raw === 'string' &&
        raw.length <= 17 && /^-?\d+$/.test(raw)) raw = Number(raw);
    const options = Object.assign(Object.create(null) as Intl.DateTimeFormatOptions,
      arg instanceof FluentDateTime ? arg.opts : undefined);
    for (const [key, value] of Object.entries(named)) {
      if (!DATE_TIME_OPTIONS.some((name) => name === key)) {
        throw new TypeError('Unsupported DATETIME option');
      }
      let option = unwrapFluentValue(value);
      // Fluent named arguments are strings or numbers, not JS booleans.
      // In particular Intl's ToBoolean("false") is true, so normalize before
      // the options are passed to Intl or inherited by a nested DATETIME.
      if (key === 'hour12') {
        if (option === 'true' || option === 1 || option === true) option = true;
        else if (option === 'false' || option === 0 || option === false) option = false;
        else throw new TypeError('DATETIME hour12 must be true, false, 1 or 0');
      } else if (key === 'calendar' || key === 'numberingSystem' || key === 'hourCycle') {
        if (typeof option !== 'string') {
          throw new TypeError('DATETIME calendar, numberingSystem and hourCycle must be strings');
        }
      }
      Object.defineProperty(options, key, {
        value: option, enumerable: true, configurable: true, writable: true,
      });
    }
    if (typeof raw !== 'string' && typeof raw !== 'number' && !(raw instanceof Date)) {
      // Keep native Temporal support for callers supplying a FluentDateTime
      // containing a Temporal object. The strict ISO contract covers Date,
      // numeric timestamps and strings, not native Temporal objects.
      if (arg instanceof FluentDateTime && raw && typeof raw === 'object') {
        options.timeZone ??= timeZone;
        const formatter = new Intl.DateTimeFormat(locale, options);
        if (!honorsDateTimePreferences(locale, options, formatter)) {
          throw new RangeError('Unsupported DATETIME formatting preference');
        }
        return new FluentDateTime(arg, options);
      }
      throw new TypeError('Invalid DATETIME argument');
    }
    const temporal = parseTemporalInput(raw);
    if (!temporal) throw new RangeError('Invalid DATETIME input');
    const kind = arg instanceof ValidatedFluentDateTime ? arg.kind : temporal.kind;
    if (kind !== 'instant') {
      const inheritedCivil = arg instanceof ValidatedFluentDateTime && arg.kind !== 'instant';
      if (timeZone !== undefined || Object.hasOwn(named, 'timeZone') ||
          (!inheritedCivil && options.timeZone !== undefined) ||
          (kind === 'date' && hasTimeFields(options))) {
        throw new RangeError('DATETIME civil input cannot supply requested time or zone');
      }
      options.timeZone = 'UTC';
    } else {
      options.timeZone ??= timeZone ?? 'UTC';
    }
    // Validate eagerly, including calls nested in another function, so the
    // Fluent resolver reports an error instead of returning a fallback string.
    const formatter = new Intl.DateTimeFormat(locale, options);
    if (!honorsDateTimePreferences(locale, options, formatter)) {
      throw new RangeError('Unsupported DATETIME formatting preference');
    }
    if (!isSupportedDisplayYear(temporal.date, formatter)) {
      throw new RangeError('DATETIME input is outside the supported year range');
    }
    return new ValidatedFluentDateTime(temporal.date, options, kind);
  };
}

type NumberOptions = Intl.NumberFormatOptions & { type?: 'cardinal' | 'ordinal' };

class NormalizedFluentNumber extends FluentNumber {}

const MAX_NUMBER_FRACTION_DIGITS = 19;
const MAX_NUMBER_SIGNIFICANT_DIGITS = 21;

function numberOptionInteger(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new RangeError('Invalid NUMBER precision');
  }
  return value;
}

// Intl supplies rounding; Fluent supplies the CLDR selector. Materialize
// rounding once and retain the visible scale so numeric variants, categories
// and interpolation see the same decimal instead of three different values.
function checkedNumber(positional: FluentValue[], named: Record<string, FluentValue>): FluentValue {
  const [arg] = positional;
  if (positional.length !== 1 || !(arg instanceof FluentNumber || arg instanceof FluentDateTime)) {
    throw new TypeError('NUMBER requires one numeric argument');
  }
  const raw: unknown = arg instanceof FluentDateTime ? arg.toNumber() : arg.valueOf();
  // Only the canonical integer-string carriers used for bigint display may
  // enter the numeric domain. A caller-supplied decimal string wrapper could
  // otherwise round to a different value before the precision check.
  if (typeof raw === 'string' && (raw.length > 17 || !/^-?(?:0|[1-9]\d*)$/.test(raw))) {
    throw new RangeError('NUMBER input is outside the safe numeric selector range');
  }
  const input = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof input !== 'number' || !Number.isFinite(input) ||
      (Number.isInteger(input) && !Number.isSafeInteger(input))) {
    throw new RangeError('NUMBER input is outside the safe numeric selector range');
  }
  const [mantissa, exponent = '0'] = String(input).split('e');
  if (Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent)) > MAX_NUMBER_FRACTION_DIGITS) {
    throw new RangeError('NUMBER input is outside the supported decimal range');
  }
  const opts: NumberOptions = { ...(arg instanceof FluentNumber ? arg.opts : undefined) };
  Object.setPrototypeOf(opts, null);
  // Inherited options from external FluentNumber instances must satisfy the
  // same bounds as authored arguments, before any rounding or coercion.
  if (opts.minimumIntegerDigits !== undefined) numberOptionInteger(opts.minimumIntegerDigits, 1, 21);
  if (opts.minimumFractionDigits !== undefined) numberOptionInteger(opts.minimumFractionDigits, 0, MAX_NUMBER_FRACTION_DIGITS);
  if (opts.maximumFractionDigits !== undefined) numberOptionInteger(opts.maximumFractionDigits, 0, MAX_NUMBER_FRACTION_DIGITS);
  if (opts.minimumSignificantDigits !== undefined) numberOptionInteger(opts.minimumSignificantDigits, 1, MAX_NUMBER_SIGNIFICANT_DIGITS);
  if (opts.maximumSignificantDigits !== undefined) numberOptionInteger(opts.maximumSignificantDigits, 1, MAX_NUMBER_SIGNIFICANT_DIGITS);
  if (opts.minimumFractionDigits !== undefined && opts.maximumFractionDigits !== undefined &&
      opts.minimumFractionDigits > opts.maximumFractionDigits) {
    throw new RangeError('Contradictory inherited NUMBER fraction precision');
  }
  if (opts.minimumSignificantDigits !== undefined && opts.maximumSignificantDigits !== undefined &&
      opts.minimumSignificantDigits > opts.maximumSignificantDigits) {
    throw new RangeError('Contradictory inherited NUMBER significant precision');
  }
  const inherited = opts.minimumFractionDigits ?? 0;
  if (arg instanceof NormalizedFluentNumber) delete opts.maximumFractionDigits;
  for (const [key, wrapped] of Object.entries(named)) {
    const value = unwrapFluentValue(wrapped);
    switch (key) {
      case 'type':
        if (value !== 'cardinal' && value !== 'ordinal') throw new TypeError('Invalid NUMBER type');
        opts.type = value;
        break;
      case 'style':
        if (value !== 'decimal') throw new TypeError('NUMBER supports decimal style; use CURRENCY or PERCENT for display');
        opts.style = value;
        break;
      case 'useGrouping':
        if (value === 'true' || value === 1 || value === true) opts.useGrouping = true;
        else if (value === 'false' || value === 0 || value === false) opts.useGrouping = false;
        else throw new TypeError('Invalid NUMBER grouping');
        break;
      case 'minimumIntegerDigits':
        opts.minimumIntegerDigits = numberOptionInteger(value, 1, 21);
        break;
      case 'minimumFractionDigits':
      case 'maximumFractionDigits':
        opts[key] = numberOptionInteger(value, 0, MAX_NUMBER_FRACTION_DIGITS);
        break;
      case 'minimumSignificantDigits':
      case 'maximumSignificantDigits':
        opts[key] = numberOptionInteger(value, 1, MAX_NUMBER_SIGNIFICANT_DIGITS);
        break;
      case 'currencyDisplay':
      case 'unitDisplay':
        // Previously recognized by upstream, but irrelevant to decimal style.
        break;
      default:
        throw new TypeError('Unsupported NUMBER option');
    }
  }
  if (opts.style !== undefined && opts.style !== 'decimal') {
    throw new TypeError('NUMBER requires decimal style');
  }
  const explicitMin = opts.minimumFractionDigits;
  const max = opts.maximumFractionDigits;
  const significant = opts.minimumSignificantDigits !== undefined || opts.maximumSignificantDigits !== undefined;
  if ((Object.hasOwn(named, 'minimumFractionDigits') || Object.hasOwn(named, 'maximumFractionDigits')) &&
      significant && (Object.hasOwn(named, 'minimumSignificantDigits') || Object.hasOwn(named, 'maximumSignificantDigits'))) {
    throw new RangeError('NUMBER cannot mix fraction and significant precision');
  }
  if (Object.hasOwn(named, 'minimumFractionDigits') && max !== undefined && explicitMin !== undefined && explicitMin > max) {
    throw new RangeError('Contradictory NUMBER fraction precision');
  }
  const minimum = Math.max(explicitMin ?? 0, inherited);
  const precision: Intl.NumberFormatOptions = significant ? {
    minimumSignificantDigits: opts.minimumSignificantDigits ?? 1,
    maximumSignificantDigits: opts.maximumSignificantDigits ?? MAX_NUMBER_SIGNIFICANT_DIGITS,
  } : {
    minimumFractionDigits: Math.min(minimum, max ?? MAX_NUMBER_FRACTION_DIGITS),
    maximumFractionDigits: max ?? MAX_NUMBER_FRACTION_DIGITS,
  };
  // The normalizer is locale independent; the result is later localized by
  // Fluent with the actual bundle locale and grouping preferences.
  const normalizer = new Intl.NumberFormat('en-US-u-nu-latn', {
    ...precision, useGrouping: false, notation: 'standard',
  });
  const parts = normalizer.formatToParts(input);
  const canonical = parts.map((part) => part.value).join('');
  const value = Number(canonical);
  const scale = parts.find((part) => part.type === 'fraction')?.value.length ?? 0;
  if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)) ||
      scale > MAX_NUMBER_FRACTION_DIGITS ||
      (!significant && max === undefined && value !== input) ||
      normalizer.format(value) !== canonical) {
    throw new RangeError('NUMBER result is outside the supported decimal range');
  }
  // Intl.PluralRules reads type and the same fraction precision as Intl.NumberFormat.
  // Do not let the default maximum of 3 fraction digits round the value again.
  return new NormalizedFluentNumber(value, {
    type: opts.type ?? 'cardinal',
    useGrouping: opts.useGrouping,
    minimumIntegerDigits: opts.minimumIntegerDigits,
    minimumFractionDigits: scale,
    maximumFractionDigits: scale,
  } as NumberOptions);
}

/**
 * Creates standard built-in Intl formatter functions for FluentBundle.
 */
export function createDefaultFunctions(locale: string, timeZone?: string): Record<string, FluentFunction> {
  return {
    DATETIME: createDateTimeFunction(locale, timeZone),
    NUMBER: checkedNumber,
    CURRENCY: (positional, named) => {
      const rawVal = unwrapFluentValue(positional[0]);
      const num = displayNumber(rawVal);
      if (typeof num === 'number' && Number.isNaN(num)) {
        return formatFallbackValue(rawVal);
      }

      const currency = formatFallbackValue(unwrapFluentValue(named.currency)) || 'USD';
      const rawCurrencyDisplay = unwrapFluentValue(named.currencyDisplay);
      const currencyDisplay =
        rawCurrencyDisplay === undefined || rawCurrencyDisplay === null
          ? undefined
          : (formatFallbackValue(rawCurrencyDisplay) as Intl.NumberFormatOptions['currencyDisplay']);

      const minFraction =
        named.minimumFractionDigits !== undefined
          ? Number(unwrapFluentValue(named.minimumFractionDigits))
          : undefined;
      const maxFraction =
        named.maximumFractionDigits !== undefined
          ? Number(unwrapFluentValue(named.maximumFractionDigits))
          : undefined;

      try {
        return formatDisplayNumber(getCachedNumberFormat(locale, {
          style: 'currency',
          currency,
          currencyDisplay,
          minimumFractionDigits: minFraction,
          maximumFractionDigits: maxFraction,
        }), num);
      } catch {
        const fallback = `${num} ${currency}`;
        warnRefusedFormat('CURRENCY', locale, named, fallback);
        return fallback;
      }
    },

    PERCENT: (positional, named) => {
      const rawVal = unwrapFluentValue(positional[0]);
      const num = displayNumber(rawVal);
      if (typeof num === 'number' && Number.isNaN(num)) {
        return formatFallbackValue(rawVal);
      }

      const minFraction =
        named.minimumFractionDigits !== undefined
          ? Number(unwrapFluentValue(named.minimumFractionDigits))
          : undefined;
      const maxFraction =
        named.maximumFractionDigits !== undefined
          ? Number(unwrapFluentValue(named.maximumFractionDigits))
          : undefined;

      try {
        return formatDisplayNumber(getCachedNumberFormat(locale, {
          style: 'percent',
          minimumFractionDigits: minFraction,
          maximumFractionDigits: maxFraction,
        }), num);
      } catch {
        const fallback = percentFallback(num);
        warnRefusedFormat('PERCENT', locale, named, fallback);
        return fallback;
      }
    },
  };
}

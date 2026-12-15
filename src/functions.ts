import { FluentDateTime, FluentNumber, type FluentFunction, type FluentValue } from '@fluent/bundle';
import { DATE_TIME_OPTIONS, parseTemporalInput, hasTimeFields, isSupportedDisplayYear, honorsDateTimePreferences, validateDateTimeOptionBounds, type TemporalInput } from './temporal';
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

const numberFormatCache = new LRUCache<Intl.NumberFormat>(200);

export function clearFunctionsCache(): void {
  numberFormatCache.clear();
}

function getCachedNumberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const cacheKey = JSON.stringify([
    locale, options.style, options.currency, options.currencyDisplay,
    options.useGrouping, options.signDisplay, options.unit, options.unitDisplay,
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

// Exact decimal strings and bigint carriers never pass through binary64.
// Native numeric inputs remain a compatibility extension for Next consumers.
type DisplayNumber = { value: number | bigint | string; scale: number };

function displayNumber(arg: FluentValue): DisplayNumber {
  if (typeof arg !== 'string' && !(arg instanceof FluentNumber)) {
    throw new TypeError('Display formatting requires a decimal argument');
  }
  if (arg instanceof FluentNumber) {
    const opts = arg.opts;
    validateNumberMetadata(opts);
    // A normalized NUMBER already applied its precision; a caller-owned
    // wrapper with pending rounding is not a normalized display operand.
    if (!(arg instanceof NormalizedFluentNumber) &&
        (opts.maximumFractionDigits !== undefined ||
         opts.minimumSignificantDigits !== undefined ||
         opts.maximumSignificantDigits !== undefined)) {
      throw new TypeError('Display operand has unapplied rounding options');
    }
    if (opts.minimumFractionDigits !== undefined) numberOptionInteger(opts.minimumFractionDigits, 0, MAX_NUMBER_FRACTION_DIGITS);
    if (opts.minimumIntegerDigits !== undefined) numberOptionInteger(opts.minimumIntegerDigits, 1, 21);
  }
  const raw = unwrapFluentValue(arg);
  // Bigint translation arguments use exact integer-string FluentNumber
  // carriers. Keep their existing wider domain and give Intl an actual
  // bigint, including values beyond binary64's finite magnitude range.
  // Plain decimal strings still obey the shared 256-character input limit.
  if (arg instanceof FluentNumber && typeof raw === 'string' && /^-?(?:0|[1-9]\d*)$/.test(raw)) {
    return { value: BigInt(raw), scale: arg.opts.minimumFractionDigits ?? 0 };
  }
  if (typeof raw === 'string') {
    if (raw.length > 256 || !/^-?\d+(?:\.\d+)?$/.test(raw) || raw.trim() !== raw) {
      throw new RangeError('Invalid exact decimal display input');
    }
    return { value: raw, scale: raw.split('.')[1]?.length ?? 0 };
  }
  if (typeof raw === 'bigint') {
    return { value: raw, scale: arg instanceof FluentNumber ? arg.opts.minimumFractionDigits ?? 0 : 0 };
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw) ||
      (Number.isInteger(raw) && !Number.isSafeInteger(raw))) {
    throw new RangeError('Invalid numeric display input');
  }
  const [mantissa, exponent = '0'] = String(raw).split('e');
  const scale = Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent));
  if (scale > MAX_NUMBER_FRACTION_DIGITS) throw new RangeError('Invalid numeric display precision');
  const inherited = arg instanceof FluentNumber && arg.opts.minimumFractionDigits !== undefined
    ? numberOptionInteger(arg.opts.minimumFractionDigits, 0, MAX_NUMBER_FRACTION_DIGITS)
    : 0;
  return { value: raw, scale: Math.max(scale, inherited) };
}

// Intl's type declarations can lag its exact decimal-string input support.
function formatDisplayNumber(formatter: Intl.NumberFormat, value: number | bigint | string): string {
  return formatter.format(value as number | bigint);
}

// Keep the portable unit set in sync with rustok-ui-i18n.
const supportedUnits = new Set([
  'byte', 'celsius', 'centimeter', 'day', 'fahrenheit', 'gigabyte', 'gram',
  'hour', 'kilobyte', 'kilogram', 'kilometer', 'liter', 'megabyte', 'meter',
  'milliliter', 'millimeter', 'millisecond', 'minute', 'second', 'week',
]);

function createDimensionFunction(locale: string, style: 'currency' | 'percent' | 'unit'): FluentFunction {
  return (positional, named) => {
    if (positional.length !== 1) throw new TypeError('Display formatting requires one argument');
    const { value, scale } = displayNumber(positional[0]);
    const options = Object.assign(Object.create(null) as Intl.NumberFormatOptions, { style });
    for (const [key, wrapped] of Object.entries(named)) {
      const raw = unwrapFluentValue(wrapped);
      switch (key) {
        case 'currency':
          if (style !== 'currency' || typeof raw !== 'string' || raw.length !== 3 || !/^[A-Z]{3}$/.test(raw)) {
            throw new RangeError('Invalid explicit currency code');
          }
          options.currency = raw;
          break;
        case 'unit':
          if (style !== 'unit' || typeof raw !== 'string' || !supportedUnits.has(raw)) {
            throw new RangeError('Invalid or unsupported unit');
          }
          options.unit = raw;
          break;
        case 'unitDisplay':
          if (style !== 'unit' || (raw !== 'long' && raw !== 'short' && raw !== 'narrow')) {
            throw new TypeError('Invalid unit display option');
          }
          options.unitDisplay = raw;
          break;
        case 'currencyDisplay':
          // Code-only currency display remains a Next extension.
          if (style !== 'currency' || (raw !== 'symbol' && raw !== 'narrowSymbol' && raw !== 'code' && raw !== 'name')) {
            throw new TypeError('Invalid currency display option');
          }
          options.currencyDisplay = raw;
          break;
        case 'minimumFractionDigits':
        case 'maximumFractionDigits':
          if (style === 'unit') throw new TypeError('UNIT preserves authored precision');
          options[key] = numberOptionInteger(raw, 0, MAX_NUMBER_FRACTION_DIGITS);
          break;
        case 'useGrouping':
          if (raw === 'true' || raw === 1 || raw === true) break;
          if (style === 'percent' && (raw === 'false' || raw === 0 || raw === false)) {
            options.useGrouping = false;
            break;
          }
          throw new TypeError('Invalid display grouping option');
        case 'signDisplay':
          if (raw !== 'auto' && raw !== 'always' && raw !== 'never' && raw !== 'exceptZero' && raw !== 'negative') {
            throw new TypeError('Invalid display sign option');
          }
          // The supported Node runtimes implement negative even when the
          // TypeScript Intl declaration predates this ECMA-402 option.
          options.signDisplay = raw as Intl.NumberFormatOptions['signDisplay'];
          break;
        default:
          throw new TypeError('Unsupported display formatting option');
      }
    }
    if (style === 'unit' && options.unit === undefined) {
      throw new TypeError('UNIT requires an explicit unit');
    }
    if (style === 'currency' && options.currency === undefined) {
      throw new TypeError('CURRENCY requires an explicit currency code');
    }
    if (options.minimumFractionDigits !== undefined && options.maximumFractionDigits !== undefined &&
        options.minimumFractionDigits > options.maximumFractionDigits) {
      throw new RangeError('Contradictory display precision');
    }
    // A percent is a ratio: shifting by two decimal places consumes two
    // authored fraction digits. Preserve the remaining scale, including
    // trailing zeroes, unless an explicit maximum clamps it.
    const sourceScale = Math.max(0, scale - (style === 'percent' ? 2 : 0));
    const maximum = options.maximumFractionDigits ?? Math.max(sourceScale, options.minimumFractionDigits ?? 0);
    const minimum = Math.max(Math.min(sourceScale, maximum), options.minimumFractionDigits ?? 0);
    // ECMA-402 supports at most 100 fractional digits. Reject a scale that
    // cannot be displayed exactly rather than silently rounding it.
    if (maximum > 100) throw new RangeError('Exact display precision exceeds Intl capacity');
    options.minimumFractionDigits = minimum;
    options.maximumFractionDigits = maximum;
    // Fluent's resolver and translator own the terminal error/fallback path.
    return formatDisplayNumber(getCachedNumberFormat(locale, options), value);
  };
}

// Inherit authored preferences, not the implicit default presentation or
// the UTC placeholder used to render a civil date without a host time zone.
class ValidatedFluentDateTime extends FluentDateTime {
  constructor(
    date: Date,
    opts: Intl.DateTimeFormatOptions,
    readonly kind: TemporalInput['kind'],
    readonly explicitOptions: Intl.DateTimeFormatOptions,
  ) {
    super(date, opts);
  }
}

function hasDateTimePresentation(options: Intl.DateTimeFormatOptions): boolean {
  return hasTimeFields(options) || options.dateStyle !== undefined ||
    options.weekday !== undefined || options.era !== undefined ||
    options.year !== undefined || options.month !== undefined || options.day !== undefined;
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
      arg instanceof ValidatedFluentDateTime ? arg.explicitOptions :
        arg instanceof FluentDateTime ? arg.opts : undefined);
    for (const [key, value] of Object.entries(named)) {
      if (!DATE_TIME_OPTIONS.some((name) => name === key)) {
        throw new TypeError('Unsupported DATETIME option');
      }
      Object.defineProperty(options, key, {
        value: unwrapFluentValue(value), enumerable: true, configurable: true, writable: true,
      });
    }
    // Validate inherited and explicit options alike. Intl ignores unknown
    // own fields and coerces many non-string options; neither is a valid
    // portable Fluent preference.
    for (const [key, value] of Object.entries(options)) {
      if (value === undefined) continue;
      if (!DATE_TIME_OPTIONS.some(name => name === key)) {
        throw new TypeError('Unsupported inherited DATETIME option');
      }
      if (key !== 'hour12' && key !== 'fractionalSecondDigits' && typeof value !== 'string') {
        throw new TypeError('Invalid DATETIME option type');
      }
    }
    // Normalize the effective option table, not just authored arguments.
    // A caller-owned FluentDateTime can carry the same string/numeric flags
    // as FTL, and nested calls can inherit them. Intl treats "false" as true.
    const hour12: unknown = options.hour12;
    if (hour12 !== undefined) {
      if (hour12 === 'true' || hour12 === 1 || hour12 === true) options.hour12 = true;
      else if (hour12 === 'false' || hour12 === 0 || hour12 === false) options.hour12 = false;
      else throw new TypeError('DATETIME hour12 must be true, false, 1 or 0');
    }
    validateDateTimeOptionBounds(options);
    if (typeof raw !== 'string' && typeof raw !== 'number' && !(raw instanceof Date)) {
      // Keep native Temporal support for callers supplying a FluentDateTime
      // containing a Temporal object. The strict ISO contract covers Date,
      // numeric timestamps and strings, not native Temporal objects.
      if (arg instanceof FluentDateTime && raw && typeof raw === 'object') {
        options.timeZone ??= timeZone;
        validateDateTimeOptionBounds(options);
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
    const explicitOptions = Object.assign(Object.create(null) as Intl.DateTimeFormatOptions, options);
    if (kind !== 'instant') {
      if (timeZone !== undefined || options.timeZone !== undefined ||
          options.timeZoneName !== undefined || (kind === 'date' && hasTimeFields(options))) {
        throw new RangeError('DATETIME civil input cannot supply requested time or zone');
      }
      options.timeZone = 'UTC';
    } else {
      options.timeZone ??= timeZone ?? 'UTC';
    }
    if (!hasDateTimePresentation(options)) options.dateStyle = 'medium';
    validateDateTimeOptionBounds(options);
    // Validate eagerly, including calls nested in another function, so the
    // Fluent resolver reports an error instead of returning a fallback string.
    const formatter = new Intl.DateTimeFormat(locale, options);
    if (!honorsDateTimePreferences(locale, options, formatter)) {
      throw new RangeError('Unsupported DATETIME formatting preference');
    }
    if (!isSupportedDisplayYear(temporal.date, formatter)) {
      throw new RangeError('DATETIME input is outside the supported year range');
    }
    return new ValidatedFluentDateTime(temporal.date, options, kind, explicitOptions);
  };
}

type NumberOptions = Intl.NumberFormatOptions & { type?: 'cardinal' | 'ordinal' };

class NormalizedFluentNumber extends FluentNumber {}

const supportedNumberMetadata = new Set([
  'type', 'style', 'useGrouping', 'minimumIntegerDigits',
  'minimumFractionDigits', 'maximumFractionDigits',
  'minimumSignificantDigits', 'maximumSignificantDigits',
]);

function validateNumberMetadata(options: NumberOptions): void {
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && !supportedNumberMetadata.has(key)) {
      throw new TypeError('Unsupported inherited numeric option');
    }
  }
  if (options.style !== undefined && options.style !== 'decimal') {
    throw new TypeError('Numeric operand requires decimal style');
  }
  if (options.type !== undefined && options.type !== 'cardinal' && options.type !== 'ordinal') {
    throw new TypeError('Invalid inherited NUMBER type');
  }
  if (options.useGrouping !== undefined && typeof options.useGrouping !== 'boolean') {
    throw new TypeError('Invalid inherited NUMBER grouping');
  }
}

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
  if (positional.length !== 1 || !(arg instanceof FluentNumber)) {
    throw new TypeError('NUMBER requires one numeric argument');
  }
  const raw: unknown = arg.valueOf();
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
  const opts: NumberOptions = { ...arg.opts };
  Object.setPrototypeOf(opts, null);
  validateNumberMetadata(opts);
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
        if (value !== 'decimal') throw new TypeError('Invalid NUMBER style');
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

const relativeUnits = new Set([
  'second', 'minute', 'hour', 'day', 'week', 'month', 'quarter', 'year',
]);

function createRelativeTimeFunction(locale: string): FluentFunction {
  return (positional, named) => {
    if (positional.length !== 1 || !(positional[0] instanceof FluentNumber)) {
      throw new TypeError('RELATIVETIME requires one numeric argument');
    }
    const { value } = displayNumber(positional[0]);
    if (typeof value !== 'number' || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
      throw new RangeError('RELATIVETIME requires a safe numeric offset');
    }
    const [mantissa, exponent = '0'] = String(value).split('e');
    if (Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent)) > 3) {
      throw new RangeError('RELATIVETIME supports at most three fractional digits');
    }
    let unit: Intl.RelativeTimeFormatUnit | undefined;
    let style: Intl.RelativeTimeFormatStyle = 'long';
    let numeric: Intl.RelativeTimeFormatNumeric = 'always';
    for (const [key, wrapped] of Object.entries(named)) {
      const raw = unwrapFluentValue(wrapped);
      switch (key) {
        case 'unit':
          if (typeof raw !== 'string' || !relativeUnits.has(raw)) {
            throw new RangeError('Invalid relative-time unit');
          }
          unit = raw as Intl.RelativeTimeFormatUnit;
          break;
        case 'style':
          if (raw !== 'long' && raw !== 'short' && raw !== 'narrow') {
            throw new RangeError('Invalid relative-time style');
          }
          style = raw;
          break;
        case 'numeric':
          if (raw !== 'always' && raw !== 'auto') {
            throw new RangeError('Invalid relative-time numeric mode');
          }
          numeric = raw;
          break;
        default:
          throw new TypeError('Unsupported RELATIVETIME option');
      }
    }
    if (unit === undefined) throw new TypeError('RELATIVETIME requires a unit');
    return new Intl.RelativeTimeFormat(locale, { style, numeric }).format(value, unit);
  };
}

function createListFunction(locale: string): FluentFunction {
  return (positional, named) => {
    if (positional.length > 32 || positional.some(value => typeof value !== 'string')) {
      throw new TypeError('LIST requires up to 32 text arguments');
    }
    const items = positional as string[];
    const encoder = new TextEncoder();
    let bytes = 0;
    for (const item of items) {
      // UTF-8 byte bound shared with Rust; avoid allocating for oversized text.
      if (item.length > 16 * 1024) throw new RangeError('LIST text exceeds input limit');
      bytes += encoder.encode(item).length;
      if (bytes > 16 * 1024) throw new RangeError('LIST text exceeds input limit');
    }
    let type: Intl.ListFormatType = 'conjunction';
    let style: Intl.ListFormatStyle = 'long';
    for (const [key, wrapped] of Object.entries(named)) {
      const raw = unwrapFluentValue(wrapped);
      if (key === 'type' && (raw === 'conjunction' || raw === 'disjunction' || raw === 'unit')) {
        type = raw;
      } else if (key === 'style' && (raw === 'long' || raw === 'short' || raw === 'narrow')) {
        style = raw;
      } else {
        throw new TypeError('Invalid LIST option');
      }
    }
    return new Intl.ListFormat(locale, { type, style }).format(items);
  };
}

/**
 * Creates standard built-in Intl formatter functions for FluentBundle.
 */
export function createDefaultFunctions(locale: string, timeZone?: string): Record<string, FluentFunction> {
  const currency = createDimensionFunction(locale, 'currency');
  const percent = createDimensionFunction(locale, 'percent');
  const unit = createDimensionFunction(locale, 'unit');
  return {
    DATETIME: createDateTimeFunction(locale, timeZone),
    NUMBER: (positional, named) => {
      const style = unwrapFluentValue(named.style);
      if (style === 'currency' || style === 'percent' || style === 'unit') {
        // NUMBER dimension styles are display-only aliases. Do not feed
        // exact decimal strings through the numeric selector normalizer.
        const options = Object.assign(Object.create(null) as Record<string, FluentValue>, named);
        delete options.style;
        return (style === 'currency' ? currency : style === 'percent' ? percent : unit)(positional, options);
      }
      return checkedNumber(positional, named);
    },
    CURRENCY: currency,
    PERCENT: percent,
    UNIT: unit,
    RELATIVETIME: createRelativeTimeFunction(locale),
    LIST: createListFunction(locale),
  };
}

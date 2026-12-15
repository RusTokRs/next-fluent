import { FluentDateTime, FluentNumber } from "@fluent/bundle";
import { DATE_TIME_OPTIONS, parseTemporalInput, hasTimeFields, isSupportedDisplayYear, honorsDateTimePreferences, validateDateTimeOptionBounds } from "./temporal.js";
import { LRUCache } from "./lru.js";
function unwrapFluentValue(val) {
  if (typeof val !== "object" || val === null) return val;
  try {
    const valueOf = Reflect.get(val, "valueOf");
    if (typeof valueOf !== "function" || valueOf === Object.prototype.valueOf) return val;
    return Reflect.apply(valueOf, val, []);
  } catch {
    return val;
  }
}
const numberFormatCache = new LRUCache(200);
function clearFunctionsCache() {
  numberFormatCache.clear();
}
function getCachedNumberFormat(locale, options) {
  const cacheKey = JSON.stringify([
    locale,
    options.style,
    options.currency,
    options.currencyDisplay,
    options.useGrouping,
    options.signDisplay,
    options.unit,
    options.unitDisplay,
    options.minimumFractionDigits === void 0 ? void 0 : String(options.minimumFractionDigits),
    options.maximumFractionDigits === void 0 ? void 0 : String(options.maximumFractionDigits)
  ]);
  let nf = numberFormatCache.get(cacheKey);
  if (!nf) {
    nf = new Intl.NumberFormat(locale, Object.assign(/* @__PURE__ */ Object.create(null), options));
    numberFormatCache.set(cacheKey, nf);
  }
  return nf;
}
function displayNumber(arg) {
  if (typeof arg !== "string" && !(arg instanceof FluentNumber)) {
    throw new TypeError("Display formatting requires a decimal argument");
  }
  if (arg instanceof FluentNumber) {
    const opts = arg.opts;
    validateNumberMetadata(opts);
    if (!(arg instanceof NormalizedFluentNumber) && (opts.maximumFractionDigits !== void 0 || opts.minimumSignificantDigits !== void 0 || opts.maximumSignificantDigits !== void 0)) {
      throw new TypeError("Display operand has unapplied rounding options");
    }
    if (opts.minimumFractionDigits !== void 0) numberOptionInteger(opts.minimumFractionDigits, 0, MAX_NUMBER_FRACTION_DIGITS);
    if (opts.minimumIntegerDigits !== void 0) numberOptionInteger(opts.minimumIntegerDigits, 1, 21);
  }
  const raw = unwrapFluentValue(arg);
  if (arg instanceof FluentNumber && typeof raw === "string" && /^-?(?:0|[1-9]\d*)$/.test(raw)) {
    return { value: BigInt(raw), scale: arg.opts.minimumFractionDigits ?? 0 };
  }
  if (typeof raw === "string") {
    if (raw.length > 256 || !/^-?\d+(?:\.\d+)?$/.test(raw) || raw.trim() !== raw) {
      throw new RangeError("Invalid exact decimal display input");
    }
    return { value: raw, scale: raw.split(".")[1]?.length ?? 0 };
  }
  if (typeof raw === "bigint") {
    return { value: raw, scale: arg instanceof FluentNumber ? arg.opts.minimumFractionDigits ?? 0 : 0 };
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || Number.isInteger(raw) && !Number.isSafeInteger(raw)) {
    throw new RangeError("Invalid numeric display input");
  }
  const [mantissa, exponent = "0"] = String(raw).split("e");
  const scale = Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent));
  if (scale > MAX_NUMBER_FRACTION_DIGITS) throw new RangeError("Invalid numeric display precision");
  const inherited = arg instanceof FluentNumber && arg.opts.minimumFractionDigits !== void 0 ? numberOptionInteger(arg.opts.minimumFractionDigits, 0, MAX_NUMBER_FRACTION_DIGITS) : 0;
  return { value: raw, scale: Math.max(scale, inherited) };
}
function formatDisplayNumber(formatter, value) {
  return formatter.format(value);
}
const supportedUnits = /* @__PURE__ */ new Set([
  "byte",
  "celsius",
  "centimeter",
  "day",
  "fahrenheit",
  "gigabyte",
  "gram",
  "hour",
  "kilobyte",
  "kilogram",
  "kilometer",
  "liter",
  "megabyte",
  "meter",
  "milliliter",
  "millimeter",
  "millisecond",
  "minute",
  "second",
  "week"
]);
function createDimensionFunction(locale, style) {
  return (positional, named) => {
    if (positional.length !== 1) throw new TypeError("Display formatting requires one argument");
    const { value, scale } = displayNumber(positional[0]);
    const options = Object.assign(/* @__PURE__ */ Object.create(null), { style });
    for (const [key, wrapped] of Object.entries(named)) {
      const raw = unwrapFluentValue(wrapped);
      switch (key) {
        case "currency":
          if (style !== "currency" || typeof raw !== "string" || raw.length !== 3 || !/^[A-Z]{3}$/.test(raw)) {
            throw new RangeError("Invalid explicit currency code");
          }
          options.currency = raw;
          break;
        case "unit":
          if (style !== "unit" || typeof raw !== "string" || !supportedUnits.has(raw)) {
            throw new RangeError("Invalid or unsupported unit");
          }
          options.unit = raw;
          break;
        case "unitDisplay":
          if (style !== "unit" || raw !== "long" && raw !== "short" && raw !== "narrow") {
            throw new TypeError("Invalid unit display option");
          }
          options.unitDisplay = raw;
          break;
        case "currencyDisplay":
          if (style !== "currency" || raw !== "symbol" && raw !== "narrowSymbol" && raw !== "code" && raw !== "name") {
            throw new TypeError("Invalid currency display option");
          }
          options.currencyDisplay = raw;
          break;
        case "minimumFractionDigits":
        case "maximumFractionDigits":
          if (style === "unit") throw new TypeError("UNIT preserves authored precision");
          options[key] = numberOptionInteger(raw, 0, MAX_NUMBER_FRACTION_DIGITS);
          break;
        case "useGrouping":
          if (raw === "true" || raw === 1 || raw === true) break;
          if (style === "percent" && (raw === "false" || raw === 0 || raw === false)) {
            options.useGrouping = false;
            break;
          }
          throw new TypeError("Invalid display grouping option");
        case "signDisplay":
          if (raw !== "auto" && raw !== "always" && raw !== "never" && raw !== "exceptZero" && raw !== "negative") {
            throw new TypeError("Invalid display sign option");
          }
          options.signDisplay = raw;
          break;
        default:
          throw new TypeError("Unsupported display formatting option");
      }
    }
    if (style === "unit" && options.unit === void 0) {
      throw new TypeError("UNIT requires an explicit unit");
    }
    if (style === "currency" && options.currency === void 0) {
      throw new TypeError("CURRENCY requires an explicit currency code");
    }
    if (options.minimumFractionDigits !== void 0 && options.maximumFractionDigits !== void 0 && options.minimumFractionDigits > options.maximumFractionDigits) {
      throw new RangeError("Contradictory display precision");
    }
    const sourceScale = Math.max(0, scale - (style === "percent" ? 2 : 0));
    const maximum = options.maximumFractionDigits ?? Math.max(sourceScale, options.minimumFractionDigits ?? 0);
    const minimum = Math.max(Math.min(sourceScale, maximum), options.minimumFractionDigits ?? 0);
    if (maximum > 100) throw new RangeError("Exact display precision exceeds Intl capacity");
    options.minimumFractionDigits = minimum;
    options.maximumFractionDigits = maximum;
    return formatDisplayNumber(getCachedNumberFormat(locale, options), value);
  };
}
class ValidatedFluentDateTime extends FluentDateTime {
  constructor(date, opts, kind, explicitOptions) {
    super(date, opts);
    this.kind = kind;
    this.explicitOptions = explicitOptions;
  }
  kind;
  explicitOptions;
}
function hasDateTimePresentation(options) {
  return hasTimeFields(options) || options.dateStyle !== void 0 || options.weekday !== void 0 || options.era !== void 0 || options.year !== void 0 || options.month !== void 0 || options.day !== void 0;
}
function createDateTimeFunction(locale, timeZone) {
  return (positional, named) => {
    const [arg] = positional;
    if (positional.length !== 1) throw new TypeError("DATETIME requires one argument");
    let raw = unwrapFluentValue(arg);
    if (arg instanceof FluentNumber && typeof raw === "string" && raw.length <= 17 && /^-?\d+$/.test(raw)) raw = Number(raw);
    const options = Object.assign(
      /* @__PURE__ */ Object.create(null),
      arg instanceof ValidatedFluentDateTime ? arg.explicitOptions : arg instanceof FluentDateTime ? arg.opts : void 0
    );
    for (const [key, value] of Object.entries(named)) {
      if (!DATE_TIME_OPTIONS.some((name) => name === key)) {
        throw new TypeError("Unsupported DATETIME option");
      }
      Object.defineProperty(options, key, {
        value: unwrapFluentValue(value),
        enumerable: true,
        configurable: true,
        writable: true
      });
    }
    for (const [key, value] of Object.entries(options)) {
      if (value === void 0) continue;
      if (!DATE_TIME_OPTIONS.some((name) => name === key)) {
        throw new TypeError("Unsupported inherited DATETIME option");
      }
      if (key !== "hour12" && key !== "fractionalSecondDigits" && typeof value !== "string") {
        throw new TypeError("Invalid DATETIME option type");
      }
    }
    const hour12 = options.hour12;
    if (hour12 !== void 0) {
      if (hour12 === "true" || hour12 === 1 || hour12 === true) options.hour12 = true;
      else if (hour12 === "false" || hour12 === 0 || hour12 === false) options.hour12 = false;
      else throw new TypeError("DATETIME hour12 must be true, false, 1 or 0");
    }
    validateDateTimeOptionBounds(options);
    if (typeof raw !== "string" && typeof raw !== "number" && !(raw instanceof Date)) {
      if (arg instanceof FluentDateTime && raw && typeof raw === "object") {
        options.timeZone ??= timeZone;
        validateDateTimeOptionBounds(options);
        const formatter2 = new Intl.DateTimeFormat(locale, options);
        if (!honorsDateTimePreferences(locale, options, formatter2)) {
          throw new RangeError("Unsupported DATETIME formatting preference");
        }
        return new FluentDateTime(arg, options);
      }
      throw new TypeError("Invalid DATETIME argument");
    }
    const temporal = parseTemporalInput(raw);
    if (!temporal) throw new RangeError("Invalid DATETIME input");
    const kind = arg instanceof ValidatedFluentDateTime ? arg.kind : temporal.kind;
    const explicitOptions = Object.assign(/* @__PURE__ */ Object.create(null), options);
    if (kind !== "instant") {
      if (timeZone !== void 0 || options.timeZone !== void 0 || options.timeZoneName !== void 0 || kind === "date" && hasTimeFields(options)) {
        throw new RangeError("DATETIME civil input cannot supply requested time or zone");
      }
      options.timeZone = "UTC";
    } else {
      options.timeZone ??= timeZone ?? "UTC";
    }
    if (!hasDateTimePresentation(options)) options.dateStyle = "medium";
    validateDateTimeOptionBounds(options);
    const formatter = new Intl.DateTimeFormat(locale, options);
    if (!honorsDateTimePreferences(locale, options, formatter)) {
      throw new RangeError("Unsupported DATETIME formatting preference");
    }
    if (!isSupportedDisplayYear(temporal.date, formatter)) {
      throw new RangeError("DATETIME input is outside the supported year range");
    }
    return new ValidatedFluentDateTime(temporal.date, options, kind, explicitOptions);
  };
}
class NormalizedFluentNumber extends FluentNumber {
}
const supportedNumberMetadata = /* @__PURE__ */ new Set([
  "type",
  "style",
  "useGrouping",
  "minimumIntegerDigits",
  "minimumFractionDigits",
  "maximumFractionDigits",
  "minimumSignificantDigits",
  "maximumSignificantDigits"
]);
function validateNumberMetadata(options) {
  for (const [key, value] of Object.entries(options)) {
    if (value !== void 0 && !supportedNumberMetadata.has(key)) {
      throw new TypeError("Unsupported inherited numeric option");
    }
  }
  if (options.style !== void 0 && options.style !== "decimal") {
    throw new TypeError("Numeric operand requires decimal style");
  }
  if (options.type !== void 0 && options.type !== "cardinal" && options.type !== "ordinal") {
    throw new TypeError("Invalid inherited NUMBER type");
  }
  if (options.useGrouping !== void 0 && typeof options.useGrouping !== "boolean") {
    throw new TypeError("Invalid inherited NUMBER grouping");
  }
}
const MAX_NUMBER_FRACTION_DIGITS = 19;
const MAX_NUMBER_SIGNIFICANT_DIGITS = 21;
function numberOptionInteger(value, min, max) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new RangeError("Invalid NUMBER precision");
  }
  return value;
}
function checkedNumber(positional, named) {
  const [arg] = positional;
  if (positional.length !== 1 || !(arg instanceof FluentNumber)) {
    throw new TypeError("NUMBER requires one numeric argument");
  }
  const raw = arg.valueOf();
  if (typeof raw === "string" && (raw.length > 17 || !/^-?(?:0|[1-9]\d*)$/.test(raw))) {
    throw new RangeError("NUMBER input is outside the safe numeric selector range");
  }
  const input = typeof raw === "string" ? Number(raw) : raw;
  if (typeof input !== "number" || !Number.isFinite(input) || Number.isInteger(input) && !Number.isSafeInteger(input)) {
    throw new RangeError("NUMBER input is outside the safe numeric selector range");
  }
  const [mantissa, exponent = "0"] = String(input).split("e");
  if (Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent)) > MAX_NUMBER_FRACTION_DIGITS) {
    throw new RangeError("NUMBER input is outside the supported decimal range");
  }
  const opts = { ...arg.opts };
  Object.setPrototypeOf(opts, null);
  validateNumberMetadata(opts);
  if (opts.minimumIntegerDigits !== void 0) numberOptionInteger(opts.minimumIntegerDigits, 1, 21);
  if (opts.minimumFractionDigits !== void 0) numberOptionInteger(opts.minimumFractionDigits, 0, MAX_NUMBER_FRACTION_DIGITS);
  if (opts.maximumFractionDigits !== void 0) numberOptionInteger(opts.maximumFractionDigits, 0, MAX_NUMBER_FRACTION_DIGITS);
  if (opts.minimumSignificantDigits !== void 0) numberOptionInteger(opts.minimumSignificantDigits, 1, MAX_NUMBER_SIGNIFICANT_DIGITS);
  if (opts.maximumSignificantDigits !== void 0) numberOptionInteger(opts.maximumSignificantDigits, 1, MAX_NUMBER_SIGNIFICANT_DIGITS);
  if (opts.minimumFractionDigits !== void 0 && opts.maximumFractionDigits !== void 0 && opts.minimumFractionDigits > opts.maximumFractionDigits) {
    throw new RangeError("Contradictory inherited NUMBER fraction precision");
  }
  if (opts.minimumSignificantDigits !== void 0 && opts.maximumSignificantDigits !== void 0 && opts.minimumSignificantDigits > opts.maximumSignificantDigits) {
    throw new RangeError("Contradictory inherited NUMBER significant precision");
  }
  const inherited = opts.minimumFractionDigits ?? 0;
  if (arg instanceof NormalizedFluentNumber) delete opts.maximumFractionDigits;
  for (const [key, wrapped] of Object.entries(named)) {
    const value2 = unwrapFluentValue(wrapped);
    switch (key) {
      case "type":
        if (value2 !== "cardinal" && value2 !== "ordinal") throw new TypeError("Invalid NUMBER type");
        opts.type = value2;
        break;
      case "style":
        if (value2 !== "decimal") throw new TypeError("Invalid NUMBER style");
        opts.style = value2;
        break;
      case "useGrouping":
        if (value2 === "true" || value2 === 1 || value2 === true) opts.useGrouping = true;
        else if (value2 === "false" || value2 === 0 || value2 === false) opts.useGrouping = false;
        else throw new TypeError("Invalid NUMBER grouping");
        break;
      case "minimumIntegerDigits":
        opts.minimumIntegerDigits = numberOptionInteger(value2, 1, 21);
        break;
      case "minimumFractionDigits":
      case "maximumFractionDigits":
        opts[key] = numberOptionInteger(value2, 0, MAX_NUMBER_FRACTION_DIGITS);
        break;
      case "minimumSignificantDigits":
      case "maximumSignificantDigits":
        opts[key] = numberOptionInteger(value2, 1, MAX_NUMBER_SIGNIFICANT_DIGITS);
        break;
      default:
        throw new TypeError("Unsupported NUMBER option");
    }
  }
  if (opts.style !== void 0 && opts.style !== "decimal") {
    throw new TypeError("NUMBER requires decimal style");
  }
  const explicitMin = opts.minimumFractionDigits;
  const max = opts.maximumFractionDigits;
  const significant = opts.minimumSignificantDigits !== void 0 || opts.maximumSignificantDigits !== void 0;
  if ((Object.hasOwn(named, "minimumFractionDigits") || Object.hasOwn(named, "maximumFractionDigits")) && significant && (Object.hasOwn(named, "minimumSignificantDigits") || Object.hasOwn(named, "maximumSignificantDigits"))) {
    throw new RangeError("NUMBER cannot mix fraction and significant precision");
  }
  if (Object.hasOwn(named, "minimumFractionDigits") && max !== void 0 && explicitMin !== void 0 && explicitMin > max) {
    throw new RangeError("Contradictory NUMBER fraction precision");
  }
  const minimum = Math.max(explicitMin ?? 0, inherited);
  const precision = significant ? {
    minimumSignificantDigits: opts.minimumSignificantDigits ?? 1,
    maximumSignificantDigits: opts.maximumSignificantDigits ?? MAX_NUMBER_SIGNIFICANT_DIGITS
  } : {
    minimumFractionDigits: Math.min(minimum, max ?? MAX_NUMBER_FRACTION_DIGITS),
    maximumFractionDigits: max ?? MAX_NUMBER_FRACTION_DIGITS
  };
  const normalizer = new Intl.NumberFormat("en-US-u-nu-latn", {
    ...precision,
    useGrouping: false,
    notation: "standard"
  });
  const parts = normalizer.formatToParts(input);
  const canonical = parts.map((part) => part.value).join("");
  const value = Number(canonical);
  const scale = parts.find((part) => part.type === "fraction")?.value.length ?? 0;
  if (!Number.isFinite(value) || Number.isInteger(value) && !Number.isSafeInteger(value) || scale > MAX_NUMBER_FRACTION_DIGITS || !significant && max === void 0 && value !== input || normalizer.format(value) !== canonical) {
    throw new RangeError("NUMBER result is outside the supported decimal range");
  }
  return new NormalizedFluentNumber(value, {
    type: opts.type ?? "cardinal",
    useGrouping: opts.useGrouping,
    minimumIntegerDigits: opts.minimumIntegerDigits,
    minimumFractionDigits: scale,
    maximumFractionDigits: scale
  });
}
const relativeUnits = /* @__PURE__ */ new Set([
  "second",
  "minute",
  "hour",
  "day",
  "week",
  "month",
  "quarter",
  "year"
]);
function createRelativeTimeFunction(locale) {
  return (positional, named) => {
    if (positional.length !== 1 || !(positional[0] instanceof FluentNumber)) {
      throw new TypeError("RELATIVETIME requires one numeric argument");
    }
    const { value } = displayNumber(positional[0]);
    if (typeof value !== "number" || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
      throw new RangeError("RELATIVETIME requires a safe numeric offset");
    }
    const [mantissa, exponent = "0"] = String(value).split("e");
    if (Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent)) > 3) {
      throw new RangeError("RELATIVETIME supports at most three fractional digits");
    }
    let unit;
    let style = "long";
    let numeric = "always";
    for (const [key, wrapped] of Object.entries(named)) {
      const raw = unwrapFluentValue(wrapped);
      switch (key) {
        case "unit":
          if (typeof raw !== "string" || !relativeUnits.has(raw)) {
            throw new RangeError("Invalid relative-time unit");
          }
          unit = raw;
          break;
        case "style":
          if (raw !== "long" && raw !== "short" && raw !== "narrow") {
            throw new RangeError("Invalid relative-time style");
          }
          style = raw;
          break;
        case "numeric":
          if (raw !== "always" && raw !== "auto") {
            throw new RangeError("Invalid relative-time numeric mode");
          }
          numeric = raw;
          break;
        default:
          throw new TypeError("Unsupported RELATIVETIME option");
      }
    }
    if (unit === void 0) throw new TypeError("RELATIVETIME requires a unit");
    return new Intl.RelativeTimeFormat(locale, { style, numeric }).format(value, unit);
  };
}
function createListFunction(locale) {
  return (positional, named) => {
    if (positional.length > 32 || positional.some((value) => typeof value !== "string")) {
      throw new TypeError("LIST requires up to 32 text arguments");
    }
    const items = positional;
    const encoder = new TextEncoder();
    let bytes = 0;
    for (const item of items) {
      if (item.length > 16 * 1024) throw new RangeError("LIST text exceeds input limit");
      bytes += encoder.encode(item).length;
      if (bytes > 16 * 1024) throw new RangeError("LIST text exceeds input limit");
    }
    let type = "conjunction";
    let style = "long";
    for (const [key, wrapped] of Object.entries(named)) {
      const raw = unwrapFluentValue(wrapped);
      if (key === "type" && (raw === "conjunction" || raw === "disjunction" || raw === "unit")) {
        type = raw;
      } else if (key === "style" && (raw === "long" || raw === "short" || raw === "narrow")) {
        style = raw;
      } else {
        throw new TypeError("Invalid LIST option");
      }
    }
    return new Intl.ListFormat(locale, { type, style }).format(items);
  };
}
function createDefaultFunctions(locale, timeZone) {
  const currency = createDimensionFunction(locale, "currency");
  const percent = createDimensionFunction(locale, "percent");
  const unit = createDimensionFunction(locale, "unit");
  return {
    DATETIME: createDateTimeFunction(locale, timeZone),
    NUMBER: (positional, named) => {
      const style = unwrapFluentValue(named.style);
      if (style === "currency" || style === "percent" || style === "unit") {
        const options = Object.assign(/* @__PURE__ */ Object.create(null), named);
        delete options.style;
        return (style === "currency" ? currency : style === "percent" ? percent : unit)(positional, options);
      }
      return checkedNumber(positional, named);
    },
    CURRENCY: currency,
    PERCENT: percent,
    UNIT: unit,
    RELATIVETIME: createRelativeTimeFunction(locale),
    LIST: createListFunction(locale)
  };
}
export {
  clearFunctionsCache,
  createDefaultFunctions,
  unwrapFluentValue
};

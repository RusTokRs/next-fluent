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
function formatFallbackValue(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) return value.toString();
  return "";
}
const numberFormatCache = new LRUCache(200);
const refusedNumberFormats = /* @__PURE__ */ new Set();
const MAX_REFUSED_REPORTS = 200;
function warnRefusedFormat(name, locale, named, fallback) {
  const key = `${name}::${locale}::${Object.entries(named).map(([k, v]) => `${k}=${formatFallbackValue(unwrapFluentValue(v))}`).sort().join(",")}`;
  if (refusedNumberFormats.has(key)) return;
  if (refusedNumberFormats.size >= MAX_REFUSED_REPORTS) refusedNumberFormats.clear();
  refusedNumberFormats.add(key);
  console.warn(
    `[next-fluent] Intl refused the options of ${name}() for "${locale}" (${key.split("::").slice(2).join("::")}); the value was rendered as ${JSON.stringify(fallback)}.`
  );
}
function clearFunctionsCache() {
  numberFormatCache.clear();
  refusedNumberFormats.clear();
}
function getCachedNumberFormat(locale, options) {
  const cacheKey = JSON.stringify([
    locale,
    options.style,
    options.currency,
    options.currencyDisplay,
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
function displayNumber(raw) {
  if (typeof raw === "bigint") return raw;
  if (typeof raw === "string" && /^-?\d+\.\d+$/.test(raw)) {
    if (raw.length > 256) {
      throw new RangeError("Decimal display input exceeds the 256-character limit");
    }
    return raw;
  }
  let number;
  try {
    number = typeof raw === "number" ? raw : Number(raw);
  } catch {
    return Number.NaN;
  }
  if (typeof raw === "string" && /^[+-]?\d+$/.test(raw) && !Number.isSafeInteger(number)) {
    try {
      return BigInt(raw);
    } catch {
      return number;
    }
  }
  if (!Number.isFinite(number) && !Number.isNaN(number)) {
    throw new RangeError("Non-finite decimal display input");
  }
  return number;
}
function formatDisplayNumber(formatter, value) {
  return formatter.format(value);
}
function percentFallback(value) {
  if (typeof value !== "string") {
    return `${typeof value === "bigint" ? value * 100n : value * 100}%`;
  }
  const negative = value.startsWith("-");
  const [integer, fraction] = (negative ? value.slice(1) : value).split(".");
  const digits = integer + fraction.padEnd(2, "0");
  const point = integer.length + 2;
  const whole = digits.slice(0, point).replace(/^0+(?=\d)/, "");
  const rest = digits.slice(point);
  return `${negative ? "-" : ""}${whole}${rest ? "." + rest : ""}%`;
}
class ValidatedFluentDateTime extends FluentDateTime {
  constructor(date, opts, kind) {
    super(date, opts);
    this.kind = kind;
  }
  kind;
}
function createDateTimeFunction(locale, timeZone) {
  return (positional, named) => {
    const [arg] = positional;
    if (positional.length !== 1) throw new TypeError("DATETIME requires one argument");
    let raw = unwrapFluentValue(arg);
    if (arg instanceof FluentNumber && typeof raw === "string" && raw.length <= 17 && /^-?\d+$/.test(raw)) raw = Number(raw);
    const options = Object.assign(
      /* @__PURE__ */ Object.create(null),
      arg instanceof FluentDateTime ? arg.opts : void 0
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
    if (kind !== "instant") {
      const inheritedCivil = arg instanceof ValidatedFluentDateTime && arg.kind !== "instant";
      if (timeZone !== void 0 || Object.hasOwn(named, "timeZone") || !inheritedCivil && options.timeZone !== void 0 || kind === "date" && hasTimeFields(options)) {
        throw new RangeError("DATETIME civil input cannot supply requested time or zone");
      }
      options.timeZone = "UTC";
    } else {
      options.timeZone ??= timeZone ?? "UTC";
    }
    validateDateTimeOptionBounds(options);
    const formatter = new Intl.DateTimeFormat(locale, options);
    if (!honorsDateTimePreferences(locale, options, formatter)) {
      throw new RangeError("Unsupported DATETIME formatting preference");
    }
    if (!isSupportedDisplayYear(temporal.date, formatter)) {
      throw new RangeError("DATETIME input is outside the supported year range");
    }
    return new ValidatedFluentDateTime(temporal.date, options, kind);
  };
}
class NormalizedFluentNumber extends FluentNumber {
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
  if (positional.length !== 1 || !(arg instanceof FluentNumber || arg instanceof FluentDateTime)) {
    throw new TypeError("NUMBER requires one numeric argument");
  }
  const raw = arg instanceof FluentDateTime ? arg.toNumber() : arg.valueOf();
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
  const opts = { ...arg instanceof FluentNumber ? arg.opts : void 0 };
  Object.setPrototypeOf(opts, null);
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
        if (value2 !== "decimal") throw new TypeError("NUMBER supports decimal style; use CURRENCY or PERCENT for display");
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
      case "currencyDisplay":
      case "unitDisplay":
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
function createDefaultFunctions(locale, timeZone) {
  return {
    DATETIME: createDateTimeFunction(locale, timeZone),
    NUMBER: checkedNumber,
    CURRENCY: (positional, named) => {
      const rawVal = unwrapFluentValue(positional[0]);
      const num = displayNumber(rawVal);
      if (typeof num === "number" && Number.isNaN(num)) {
        return formatFallbackValue(rawVal);
      }
      const currency = formatFallbackValue(unwrapFluentValue(named.currency)) || "USD";
      const rawCurrencyDisplay = unwrapFluentValue(named.currencyDisplay);
      const currencyDisplay = rawCurrencyDisplay === void 0 || rawCurrencyDisplay === null ? void 0 : formatFallbackValue(rawCurrencyDisplay);
      const minFraction = named.minimumFractionDigits !== void 0 ? Number(unwrapFluentValue(named.minimumFractionDigits)) : void 0;
      const maxFraction = named.maximumFractionDigits !== void 0 ? Number(unwrapFluentValue(named.maximumFractionDigits)) : void 0;
      try {
        return formatDisplayNumber(getCachedNumberFormat(locale, {
          style: "currency",
          currency,
          currencyDisplay,
          minimumFractionDigits: minFraction,
          maximumFractionDigits: maxFraction
        }), num);
      } catch {
        const fallback = `${num} ${currency}`;
        warnRefusedFormat("CURRENCY", locale, named, fallback);
        return fallback;
      }
    },
    PERCENT: (positional, named) => {
      const rawVal = unwrapFluentValue(positional[0]);
      const num = displayNumber(rawVal);
      if (typeof num === "number" && Number.isNaN(num)) {
        return formatFallbackValue(rawVal);
      }
      const minFraction = named.minimumFractionDigits !== void 0 ? Number(unwrapFluentValue(named.minimumFractionDigits)) : void 0;
      const maxFraction = named.maximumFractionDigits !== void 0 ? Number(unwrapFluentValue(named.maximumFractionDigits)) : void 0;
      try {
        return formatDisplayNumber(getCachedNumberFormat(locale, {
          style: "percent",
          minimumFractionDigits: minFraction,
          maximumFractionDigits: maxFraction
        }), num);
      } catch {
        const fallback = percentFallback(num);
        warnRefusedFormat("PERCENT", locale, named, fallback);
        return fallback;
      }
    }
  };
}
export {
  clearFunctionsCache,
  createDefaultFunctions,
  unwrapFluentValue
};

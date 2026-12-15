import { FluentDateTime, FluentNumber } from "@fluent/bundle";
import { DATE_TIME_OPTIONS, parseTemporalInput, hasTimeFields, isSupportedDisplayYear, honorsDateTimePreferences } from "./temporal.js";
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
  if (typeof raw === "string" && raw.length <= 256 && /^-?\d+\.\d+$/.test(raw)) {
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
      let option = unwrapFluentValue(value);
      if (key === "hour12") {
        if (option === "true" || option === 1 || option === true) option = true;
        else if (option === "false" || option === 0 || option === false) option = false;
        else throw new TypeError("DATETIME hour12 must be true, false, 1 or 0");
      } else if (key === "calendar" || key === "numberingSystem" || key === "hourCycle") {
        if (typeof option !== "string") {
          throw new TypeError("DATETIME calendar, numberingSystem and hourCycle must be strings");
        }
      }
      Object.defineProperty(options, key, {
        value: option,
        enumerable: true,
        configurable: true,
        writable: true
      });
    }
    if (typeof raw !== "string" && typeof raw !== "number" && !(raw instanceof Date)) {
      if (arg instanceof FluentDateTime && raw && typeof raw === "object") {
        options.timeZone ??= timeZone;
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
function createDefaultFunctions(locale, timeZone) {
  return {
    DATETIME: createDateTimeFunction(locale, timeZone),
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

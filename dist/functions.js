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
function createDefaultFunctions(locale) {
  return {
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
        return getCachedNumberFormat(locale, {
          style: "currency",
          currency,
          currencyDisplay,
          minimumFractionDigits: minFraction,
          maximumFractionDigits: maxFraction
        }).format(num);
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
        return getCachedNumberFormat(locale, {
          style: "percent",
          minimumFractionDigits: minFraction,
          maximumFractionDigits: maxFraction
        }).format(num);
      } catch {
        const fallback = `${typeof num === "bigint" ? num * 100n : num * 100}%`;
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

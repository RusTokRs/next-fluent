import { canonicalizeLocale } from "./utils.js";
import { LRUCache } from "./lru.js";
const MAX_CACHE_SIZE = 200;
const DATE_TIME_OPTIONS = [
  "localeMatcher",
  "calendar",
  "numberingSystem",
  "hour12",
  "hourCycle",
  "timeZone",
  "weekday",
  "era",
  "year",
  "month",
  "day",
  "dayPeriod",
  "hour",
  "minute",
  "second",
  "fractionalSecondDigits",
  "timeZoneName",
  "formatMatcher",
  "dateStyle",
  "timeStyle"
];
const INTL_OPTION_NAMES = /* @__PURE__ */ new Set([
  "calendar",
  "compactDisplay",
  "currency",
  "currencyDisplay",
  "currencySign",
  "dateStyle",
  "day",
  "dayPeriod",
  "era",
  "fractionalSecondDigits",
  "formatMatcher",
  "hour",
  "hour12",
  "hourCycle",
  "localeMatcher",
  "maximumFractionDigits",
  "maximumSignificantDigits",
  "minimumFractionDigits",
  "minimumIntegerDigits",
  "minimumSignificantDigits",
  "minute",
  "month",
  "notation",
  "numberingSystem",
  "numeric",
  "roundingIncrement",
  "roundingMode",
  "roundingPriority",
  "second",
  "signDisplay",
  "style",
  "timeStyle",
  "timeZone",
  "timeZoneName",
  "trailingZeroDisplay",
  "type",
  "unit",
  "unitDisplay",
  "useGrouping",
  "weekday",
  "year"
]);
function formatterCacheKey(locale, options) {
  if (locale.length > 64) return void 0;
  if (options === void 0) return JSON.stringify([locale, []]);
  if (options === null || typeof options !== "object") return void 0;
  try {
    const prototype = Object.getPrototypeOf(options);
    if (prototype !== null && prototype !== Object.prototype) return void 0;
    const names = Object.getOwnPropertyNames(options).sort();
    if (names.length > 64) return void 0;
    const ownNames = new Set(names);
    let inheritedPrototype = prototype;
    while (inheritedPrototype !== null) {
      for (const name of INTL_OPTION_NAMES) {
        if (!ownNames.has(name) && Object.hasOwn(inheritedPrototype, name)) {
          return void 0;
        }
      }
      inheritedPrototype = Object.getPrototypeOf(inheritedPrototype);
    }
    const entries = [];
    let length = locale.length;
    for (const name of names) {
      const descriptor = Object.getOwnPropertyDescriptor(options, name);
      if (!descriptor || !("value" in descriptor)) return void 0;
      const value = descriptor.value;
      if (value === void 0) continue;
      if (value !== null && typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return void 0;
      const encoded = String(value);
      length += name.length + encoded.length;
      if (length > 4096) return void 0;
      entries.push([name, value === null ? "null" : typeof value, encoded]);
    }
    const key = JSON.stringify([locale, entries]);
    return key.length <= 4096 ? key : void 0;
  } catch {
    return void 0;
  }
}
const dtfCache = new LRUCache(MAX_CACHE_SIZE);
const nfCache = new LRUCache(MAX_CACHE_SIZE);
const rtfCache = new LRUCache(MAX_CACHE_SIZE);
const lfCache = new LRUCache(MAX_CACHE_SIZE);
function clearFormatterCache() {
  dtfCache.clear();
  nfCache.clear();
  rtfCache.clear();
  lfCache.clear();
  warnedFormats.clear();
  warnedDateTimes.clear();
  warnedIntlRefusals.clear();
}
const warnedFormats = /* @__PURE__ */ new Set();
const warnedDateTimes = /* @__PURE__ */ new Set();
const warnedIntlRefusals = /* @__PURE__ */ new Set();
const MAX_WARNED_FORMATS = 200;
function warnOnce(store, key, message) {
  if (store.has(key)) return;
  if (store.size >= MAX_WARNED_FORMATS) store.clear();
  store.add(key);
  console.warn(message);
}
function resolveFormat(presets, options, kind) {
  if (options === void 0 || typeof options !== "string") return options;
  const preset = presets && Object.hasOwn(presets, options) ? presets[options] : void 0;
  if (!preset) {
    warnOnce(
      warnedFormats,
      `${kind}::${options}`,
      `[next-fluent] Unknown ${kind} format "${options}". Configure it in the request config "formats" option.`
    );
    return void 0;
  }
  return preset;
}
function usableTimeZone(timeZone) {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone }));
  } catch {
    return false;
  }
}
function warnIntlRefusal(kind, locale, options, fallback) {
  warnOnce(
    warnedIntlRefusals,
    `${kind}::${formatterCacheKey(locale, options) ?? "<uncacheable>"}`,
    `[next-fluent] Intl refused these ${kind} options for "${locale}" (${Object.keys(options ?? {}).join(", ")}); the value was rendered as ${JSON.stringify(fallback)}.`
  );
}
function validUtcYear(date) {
  const year = date.getUTCFullYear();
  return year >= 1 && year <= 9999;
}
function parseTemporalInput(value) {
  if (typeof value === "string") {
    if (value.length < 10 || value.length > 35) return void 0;
    const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
    if (!match || match[0] !== value) return void 0;
    const [, day, time, fraction, offset] = match;
    const base = day + "T" + (time ?? "00:00:00");
    const wall = /* @__PURE__ */ new Date(base + "Z");
    if (!validUtcYear(wall) || wall.toISOString().slice(0, 19) !== base) return void 0;
    if (!time) return { date: wall, kind: "date" };
    const millis2 = Number((fraction ?? "").padEnd(3, "0").slice(0, 3));
    let offsetMinutes = 0;
    if (offset && offset !== "Z") {
      const hours = Number(offset.slice(1, 3));
      const minutes = Number(offset.slice(4, 6));
      if (hours > 23 || minutes > 59 || offset === "-00:00") return void 0;
      offsetMinutes = (hours * 60 + minutes) * (offset[0] === "-" ? -1 : 1);
    }
    const date2 = new Date(wall.getTime() + millis2 - offsetMinutes * 6e4);
    return validUtcYear(date2) ? { date: date2, kind: offset ? "instant" : "wall" } : void 0;
  }
  let millis;
  try {
    millis = typeof value === "number" ? value : Date.prototype.getTime.call(value);
  } catch {
    return void 0;
  }
  if (!Number.isSafeInteger(millis)) return void 0;
  const date = new Date(millis);
  return validUtcYear(date) ? { date, kind: "instant" } : void 0;
}
function createFormatter(optionsOrLocale) {
  const options = typeof optionsOrLocale === "string" ? { locale: optionsOrLocale } : optionsOrLocale;
  const rawLocale = options.locale || "en";
  const locale = canonicalizeLocale(rawLocale) || rawLocale;
  const timeZone = options.timeZone;
  const formats = options.formats;
  return {
    locale,
    timeZone,
    dateTime(value, dtfOptionsOrName) {
      const dtfOptions = resolveFormat(formats?.dateTime, dtfOptionsOrName, "dateTime");
      const temporal = parseTemporalInput(value);
      if (!temporal) return String(value);
      const { date, kind } = temporal;
      const mergedOptions = /* @__PURE__ */ Object.create(null);
      try {
        for (const name of DATE_TIME_OPTIONS) {
          const option = dtfOptions?.[name];
          if (option !== void 0) Object.defineProperty(mergedOptions, name, {
            value: option,
            enumerable: true,
            configurable: true,
            writable: true
          });
        }
        if (mergedOptions.timeZone === void 0) mergedOptions.timeZone = timeZone;
      } catch {
        warnOnce(
          warnedDateTimes,
          `options::${locale}::access`,
          `[next-fluent] Could not read dateTime options for "${locale}"; the value was rendered as an ISO string.`
        );
        return date.toISOString();
      }
      if (kind !== "instant") {
        if (mergedOptions.timeZone !== void 0) return String(value);
        if (kind === "date" && [
          "timeStyle",
          "hour",
          "minute",
          "second",
          "dayPeriod",
          "fractionalSecondDigits",
          "timeZoneName"
        ].some((name) => mergedOptions[name] !== void 0)) {
          return String(value);
        }
        mergedOptions.timeZone = "UTC";
      }
      const cacheKey = formatterCacheKey(locale, mergedOptions);
      const reusable = cacheKey !== void 0 && mergedOptions.timeZone !== void 0;
      let formatter = reusable ? dtfCache.get(cacheKey) : void 0;
      if (!formatter) {
        let candidate;
        try {
          candidate = new Intl.DateTimeFormat(locale, mergedOptions);
        } catch {
          const requestedTimeZone = mergedOptions.timeZone;
          if (requestedTimeZone === void 0 || usableTimeZone(requestedTimeZone)) {
            const { dateStyle, timeStyle, ...components } = mergedOptions;
            const hasComponent = [
              "weekday",
              "era",
              "year",
              "month",
              "day",
              "dayPeriod",
              "hour",
              "minute",
              "second",
              "fractionalSecondDigits",
              "timeZoneName"
            ].some((key) => components[key] !== void 0);
            let withoutStyle;
            if ((dateStyle !== void 0 || timeStyle !== void 0) && hasComponent) {
              try {
                withoutStyle = new Intl.DateTimeFormat(locale, components);
              } catch {
                withoutStyle = void 0;
              }
            }
            if (withoutStyle) {
              candidate = withoutStyle;
              warnOnce(
                warnedDateTimes,
                `options::${cacheKey ?? "<uncacheable>"}`,
                `[next-fluent] Intl refused these dateTime options for "${locale}" (${Object.keys(mergedOptions).join(", ")}): \`dateStyle\` and \`timeStyle\` cannot be combined with any other component option, so the style was ignored.`
              );
            } else {
              warnOnce(
                warnedDateTimes,
                `options::${cacheKey ?? "<uncacheable>"}`,
                `[next-fluent] Intl refused these dateTime options for "${locale}" (${Object.keys(mergedOptions).join(", ")}); the value was rendered as an ISO string.`
              );
              return date.toISOString();
            }
          } else {
            warnOnce(
              warnedDateTimes,
              `timeZone::${locale}::${requestedTimeZone}`,
              `[next-fluent] Unknown time zone "${requestedTimeZone}" (see \`requestConfig.timeZone\`); the value was rendered as an ISO string.`
            );
            return date.toISOString();
          }
        }
        formatter = candidate;
        if (reusable) dtfCache.set(cacheKey, formatter);
      }
      try {
        const year = date.getUTCFullYear();
        if (year === 1 || year === 9999) {
          const parts = new Intl.DateTimeFormat("en-US", {
            calendar: "gregory",
            numberingSystem: "latn",
            era: "short",
            year: "numeric",
            timeZone: formatter.resolvedOptions().timeZone
          }).formatToParts(date);
          const localYear = Number(parts.find((part) => part.type === "year")?.value);
          if (parts.find((part) => part.type === "era")?.value !== "AD" || !Number.isInteger(localYear) || localYear < 1 || localYear > 9999) {
            return String(value);
          }
        }
        return formatter.format(date);
      } catch {
        return date.toISOString();
      }
    },
    number(value, nfOptionsOrName) {
      const nfOptions = resolveFormat(formats?.number, nfOptionsOrName, "number");
      const cacheKey = formatterCacheKey(locale, nfOptions);
      let formatter = cacheKey === void 0 ? void 0 : nfCache.get(cacheKey);
      if (!formatter) {
        try {
          formatter = new Intl.NumberFormat(locale, nfOptions);
          if (cacheKey !== void 0) nfCache.set(cacheKey, formatter);
        } catch {
          warnIntlRefusal("number", locale, nfOptions, String(value));
          return String(value);
        }
      }
      try {
        return formatter.format(value);
      } catch {
        return String(value);
      }
    },
    relativeTime(value, unit, rtfOptionsOrName) {
      const rtfOptions = resolveFormat(formats?.relativeTime, rtfOptionsOrName, "relativeTime");
      const cacheKey = formatterCacheKey(locale, rtfOptions);
      let formatter = cacheKey === void 0 ? void 0 : rtfCache.get(cacheKey);
      if (!formatter) {
        try {
          formatter = new Intl.RelativeTimeFormat(locale, rtfOptions);
          if (cacheKey !== void 0) rtfCache.set(cacheKey, formatter);
        } catch {
          const fallback = `${value} ${unit}`;
          warnIntlRefusal("relativeTime", locale, rtfOptions, fallback);
          return fallback;
        }
      }
      try {
        return formatter.format(value, unit);
      } catch {
        return `${value} ${unit}`;
      }
    },
    list(value, lfOptionsOrName) {
      const fallback = () => {
        if (typeof value === "string" || typeof value === "number" || typeof value === "bigint" || typeof value === "boolean" || typeof value === "symbol") {
          return String(value);
        }
        return "";
      };
      if (value === null || value === void 0) return "";
      let items;
      if (typeof value === "string") {
        items = [value];
      } else if (typeof value === "object") {
        try {
          if (typeof Reflect.get(value, Symbol.iterator) !== "function") return fallback();
          items = Array.from(value);
        } catch {
          return fallback();
        }
      } else {
        return fallback();
      }
      const fallbackItems = () => {
        try {
          return items.join(", ");
        } catch {
          return fallback();
        }
      };
      const lfOptions = resolveFormat(formats?.list, lfOptionsOrName, "list");
      const cacheKey = formatterCacheKey(locale, lfOptions);
      let formatter = cacheKey === void 0 ? void 0 : lfCache.get(cacheKey);
      if (!formatter) {
        try {
          formatter = new Intl.ListFormat(locale, lfOptions);
          if (cacheKey !== void 0) lfCache.set(cacheKey, formatter);
        } catch {
          return fallbackItems();
        }
      }
      try {
        return formatter.format(items);
      } catch {
        return fallbackItems();
      }
    }
  };
}
export {
  clearFormatterCache,
  createFormatter
};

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
function isBoundedTimeZone(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 128 && /^[\x21-\x7e]+$/.test(value);
}
function validateDateTimeOptionBounds(options) {
  if (options.timeZone !== void 0 && !isBoundedTimeZone(options.timeZone)) {
    throw new RangeError("Invalid time zone identifier");
  }
  const fraction = options.fractionalSecondDigits;
  if (fraction !== void 0 && (typeof fraction !== "number" || !Number.isInteger(fraction) || fraction < 1 || fraction > 3)) {
    throw new RangeError("fractionalSecondDigits must be an integer from 1 to 3");
  }
  for (const name of ["calendar", "numberingSystem", "hourCycle"]) {
    const value = options[name];
    if (value !== void 0 && (typeof value !== "string" || value.length > 64)) {
      throw new TypeError("Invalid date-time preference");
    }
  }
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
function hasTimeFields(options) {
  return [
    "timeStyle",
    "hour",
    "minute",
    "second",
    "dayPeriod",
    "fractionalSecondDigits",
    "timeZoneName"
  ].some((name) => options[name] !== void 0);
}
function isSupportedDisplayYear(date, formatter) {
  const year = date.getUTCFullYear();
  if (year !== 1 && year !== 9999) return true;
  const parts = new Intl.DateTimeFormat("en-US", {
    calendar: "gregory",
    numberingSystem: "latn",
    era: "short",
    year: "numeric",
    timeZone: formatter.resolvedOptions().timeZone
  }).formatToParts(date);
  const localYear = Number(parts.find((part) => part.type === "year")?.value);
  return parts.find((part) => part.type === "era")?.value === "AD" && Number.isInteger(localYear) && localYear >= 1 && localYear <= 9999;
}
function honorsDateTimePreferences(locale, options, formatter) {
  const requested = new Intl.Locale(locale);
  const resolved = formatter.resolvedOptions();
  const calendar = typeof options.calendar === "string" ? new Intl.Locale("und", { calendar: options.calendar }).calendar : options.calendar === void 0 ? requested.calendar : void 0;
  const numberingSystem = typeof options.numberingSystem === "string" ? new Intl.Locale("und", { numberingSystem: options.numberingSystem }).numberingSystem : options.numberingSystem === void 0 ? requested.numberingSystem : void 0;
  if (calendar !== void 0 && calendar !== resolved.calendar) return false;
  if (numberingSystem !== void 0 && numberingSystem !== resolved.numberingSystem) return false;
  if (options.hour12 === void 0) {
    const hourCycle = options.hourCycle ?? requested.hourCycle;
    if (hourCycle !== void 0 && !["h11", "h12", "h23", "h24"].includes(hourCycle)) return false;
    if (hourCycle !== void 0 && resolved.hourCycle !== void 0 && hourCycle !== resolved.hourCycle) return false;
  }
  return true;
}
export {
  DATE_TIME_OPTIONS,
  hasTimeFields,
  honorsDateTimePreferences,
  isBoundedTimeZone,
  isSupportedDisplayYear,
  parseTemporalInput,
  validateDateTimeOptionBounds
};

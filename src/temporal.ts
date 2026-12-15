export const DATE_TIME_OPTIONS = [
  'localeMatcher', 'calendar', 'numberingSystem', 'hour12', 'hourCycle',
  'timeZone', 'weekday', 'era', 'year', 'month', 'day', 'dayPeriod',
  'hour', 'minute', 'second', 'fractionalSecondDigits', 'timeZoneName',
  'formatMatcher', 'dateStyle', 'timeStyle',
] as const;

// Match the bounded IANA identifier input domain in rustok-ui-i18n.
export function isBoundedTimeZone(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128 &&
    /^[\x21-\x7e]+$/.test(value);
}

/** Check options which Intl otherwise coerces or can retain as oversized keys. */
export function validateDateTimeOptionBounds(options: Intl.DateTimeFormatOptions): void {
  if (options.timeZone !== undefined && !isBoundedTimeZone(options.timeZone)) {
    throw new RangeError('Invalid time zone identifier');
  }
  const fraction = options.fractionalSecondDigits;
  if (fraction !== undefined && (typeof fraction !== 'number' ||
      !Number.isInteger(fraction) || fraction < 1 || fraction > 3)) {
    throw new RangeError('fractionalSecondDigits must be an integer from 1 to 3');
  }
  for (const name of ['calendar', 'numberingSystem', 'hourCycle'] as const) {
    const value = options[name];
    if (value !== undefined && (typeof value !== 'string' || value.length > 64)) {
      throw new TypeError('Invalid date-time preference');
    }
  }
}

export type TemporalInput = { date: Date; kind: 'instant' | 'date' | 'wall' };

function validUtcYear(date: Date): boolean {
  const year = date.getUTCFullYear();
  return year >= 1 && year <= 9999;
}

// Validate the calendar fields before applying an offset. Date.parse alone
// accepts some impossible dates, and offset-free date-times use the host zone.
export function parseTemporalInput(value: Date | number | string): TemporalInput | undefined {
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

export function hasTimeFields(options: Intl.DateTimeFormatOptions): boolean {
  return [
    'timeStyle', 'hour', 'minute', 'second', 'dayPeriod',
    'fractionalSecondDigits', 'timeZoneName',
  ].some((name) => options[name as keyof Intl.DateTimeFormatOptions] !== undefined);
}

export function isSupportedDisplayYear(date: Date, formatter: Intl.DateTimeFormat): boolean {
  const year = date.getUTCFullYear();
  if (year !== 1 && year !== 9999) return true;
  const parts = new Intl.DateTimeFormat('en-US', {
    calendar: 'gregory', numberingSystem: 'latn', era: 'short',
    year: 'numeric', timeZone: formatter.resolvedOptions().timeZone,
  }).formatToParts(date);
  const localYear = Number(parts.find((part) => part.type === 'year')?.value);
  return parts.find((part) => part.type === 'era')?.value === 'AD' &&
    Number.isInteger(localYear) && localYear >= 1 && localYear <= 9999;
}

/** Reject explicit calendar/numbering preferences Intl silently discarded.
 * Locale and per-call options share ECMA-402 precedence; canonical aliases
 * are resolved by Intl.Locale rather than by a second calendar registry.
 */
export function honorsDateTimePreferences(
  locale: string,
  options: Intl.DateTimeFormatOptions,
  formatter: Intl.DateTimeFormat
): boolean {
  const requested = new Intl.Locale(locale);
  const resolved = formatter.resolvedOptions();
  const calendar = typeof options.calendar === 'string'
    ? new Intl.Locale('und', { calendar: options.calendar }).calendar
    : options.calendar === undefined ? requested.calendar : undefined;
  const numberingSystem = typeof options.numberingSystem === 'string'
    ? new Intl.Locale('und', { numberingSystem: options.numberingSystem }).numberingSystem
    : options.numberingSystem === undefined ? requested.numberingSystem : undefined;
  if (calendar !== undefined && calendar !== resolved.calendar) return false;
  if (numberingSystem !== undefined && numberingSystem !== resolved.numberingSystem) return false;
  // hour12 has precedence over both hourCycle and the locale extension.
  if (options.hour12 === undefined) {
    const hourCycle = options.hourCycle ?? requested.hourCycle;
    if (hourCycle !== undefined && !['h11', 'h12', 'h23', 'h24'].includes(hourCycle)) return false;
    if (hourCycle !== undefined && resolved.hourCycle !== undefined &&
        hourCycle !== resolved.hourCycle) return false;
  }
  return true;
}

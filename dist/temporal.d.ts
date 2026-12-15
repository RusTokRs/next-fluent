export declare const DATE_TIME_OPTIONS: readonly ['localeMatcher', 'calendar', 'numberingSystem', 'hour12', 'hourCycle', 'timeZone', 'weekday', 'era', 'year', 'month', 'day', 'dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits', 'timeZoneName', 'formatMatcher', 'dateStyle', 'timeStyle'];
export declare function isBoundedTimeZone(value: unknown): value is string;
/** Check options which Intl otherwise coerces or can retain as oversized keys. */
export declare function validateDateTimeOptionBounds(options: Intl.DateTimeFormatOptions): void;
export type TemporalInput = {
    date: Date;
    kind: 'instant' | 'date' | 'wall';
};
export declare function parseTemporalInput(value: Date | number | string): TemporalInput | undefined;
export declare function hasTimeFields(options: Intl.DateTimeFormatOptions): boolean;
export declare function isSupportedDisplayYear(date: Date, formatter: Intl.DateTimeFormat): boolean;
/** Reject explicit calendar/numbering preferences Intl silently discarded.
 * Locale and per-call options share ECMA-402 precedence; canonical aliases
 * are resolved by Intl.Locale rather than by a second calendar registry.
 */
export declare function honorsDateTimePreferences(locale: string, options: Intl.DateTimeFormatOptions, formatter: Intl.DateTimeFormat): boolean;

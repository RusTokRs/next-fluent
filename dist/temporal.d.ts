export declare const DATE_TIME_OPTIONS: readonly ['localeMatcher', 'calendar', 'numberingSystem', 'hour12', 'hourCycle', 'timeZone', 'weekday', 'era', 'year', 'month', 'day', 'dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits', 'timeZoneName', 'formatMatcher', 'dateStyle', 'timeStyle'];
export type TemporalInput = {
    date: Date;
    kind: 'instant' | 'date' | 'wall';
};
export declare function parseTemporalInput(value: Date | number | string): TemporalInput | undefined;
export declare function hasTimeFields(options: Intl.DateTimeFormatOptions): boolean;
export declare function isSupportedDisplayYear(date: Date, formatter: Intl.DateTimeFormat): boolean;

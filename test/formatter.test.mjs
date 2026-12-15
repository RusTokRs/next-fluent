import test from 'node:test';
import assert from 'node:assert/strict';
import { createFormatter, clearFormatterCache } from '../dist/formatter.js';
import { LRUCache } from '../dist/lru.js';

test('createFormatter formats dateTime across locales and options', () => {
  const enFormatter = createFormatter({ locale: 'en', timeZone: 'UTC' });
  const ruFormatter = createFormatter({ locale: 'ru', timeZone: 'UTC' });

  const date = new Date('2026-09-21T12:00:00Z');

  const enDate = enFormatter.dateTime(date, { dateStyle: 'medium' });
  assert.match(enDate, /Sep 21, 2026/);

  const ruDate = ruFormatter.dateTime(date, { dateStyle: 'medium' });
  assert.ok(ruDate.includes('2026') || ruDate.includes('21'));

  // Timestamp number input
  const fromTimestamp = enFormatter.dateTime(date.getTime(), { dateStyle: 'short' });
  assert.ok(typeof fromTimestamp === 'string' && fromTimestamp.length > 0);

  // ISO string input
  const fromIso = enFormatter.dateTime('2026-09-21T12:00:00Z', { dateStyle: 'short' });
  assert.ok(typeof fromIso === 'string' && fromIso.length > 0);

  // Invalid date fallback
  const invalid = enFormatter.dateTime('not-a-date');
  assert.equal(invalid, 'not-a-date');
});

test('createFormatter formats numbers with currency, percentage, and units', () => {
  const enFormatter = createFormatter('en');

  // Currency
  const usd = enFormatter.number(1234.56, { style: 'currency', currency: 'USD' });
  assert.ok(usd.includes('1,234.56') || usd.includes('$'));

  // Percentage
  const percent = enFormatter.number(0.25, { style: 'percent' });
  assert.equal(percent, '25%');

  // Decimal
  const decimal = enFormatter.number(1234567.89, { maximumFractionDigits: 1 });
  assert.match(decimal, /1,234,567\.9/);

  // BigInt
  const big = enFormatter.number(1000000000000n);
  assert.match(big, /1,000,000,000,000/);
});

test('createFormatter formats relativeTime correctly', () => {
  const enFormatter = createFormatter('en');
  const ruFormatter = createFormatter('ru');

  const yesterdayEn = enFormatter.relativeTime(-1, 'day', { numeric: 'auto' });
  assert.equal(yesterdayEn, 'yesterday');

  const tomorrowEn = enFormatter.relativeTime(1, 'day', { numeric: 'auto' });
  assert.equal(tomorrowEn, 'tomorrow');

  const inThreeHours = enFormatter.relativeTime(3, 'hour');
  assert.equal(inThreeHours, 'in 3 hours');

  const yesterdayRu = ruFormatter.relativeTime(-1, 'day', { numeric: 'auto' });
  assert.equal(yesterdayRu, 'вчера');
});

test('createFormatter formats list correctly', () => {
  const enFormatter = createFormatter('en');

  const conjunction = enFormatter.list(['Apple', 'Banana', 'Orange']);
  assert.match(conjunction, /Apple, Banana, and Orange|Apple, Banana, Orange/);

  const disjunction = enFormatter.list(['Apple', 'Banana', 'Orange'], { type: 'disjunction' });
  assert.match(disjunction, /Apple, Banana, or Orange/);
});

test('formatter cache operates boundedly and clearFormatterCache resets it', () => {
  clearFormatterCache();
  const formatter = createFormatter('en');

  // Exercise cache hits
  for (let i = 0; i < 5; i++) {
    formatter.number(100, { style: 'currency', currency: 'USD' });
    formatter.relativeTime(1, 'day');
    formatter.list(['a', 'b']);
  }

  clearFormatterCache();
  // Formatting still functions after clear
  const after = formatter.number(42);
  assert.equal(after, '42');
});

test('an unknown named format warns once, not on every render', () => {
  clearFormatterCache();
  const formatter = createFormatter({ locale: 'en' });
  let warnings = 0;
  const original = console.warn;
  console.warn = () => {
    warnings += 1;
  };
  try {
    for (let i = 0; i < 5; i++) formatter.number(1234.5, 'nope');
  } finally {
    console.warn = original;
  }
  assert.equal(warnings, 1, `expected one warning, got ${warnings}`);

  // A different kind is reported on its own.
  console.warn = () => {
    warnings += 1;
  };
  try {
    formatter.dateTime(new Date(0), 'nope');
  } finally {
    console.warn = original;
  }
  assert.equal(warnings, 2);
});

test('LRU get refreshes recency for an entry holding undefined', () => {
  const cache = new LRUCache(2);
  cache.set('a', undefined);
  cache.set('b', 2);
  cache.get('a');
  cache.set('c', 3);

  assert.equal(cache.has('a'), true, 'the touched entry must survive');
  assert.equal(cache.has('b'), false, 'the untouched entry must be evicted');
  assert.equal(cache.size, 2);
});

test('dateTime inherits the configured zone when a preset supplies undefined', () => {
  clearFormatterCache();
  const date = new Date('2026-01-02T03:04:05Z');
  const formatter = createFormatter({ locale: 'en', timeZone: 'Pacific/Honolulu' });
  const options = { dateStyle: 'short', timeStyle: 'short', timeZone: undefined };
  assert.equal(formatter.dateTime(date, options),
    new Intl.DateTimeFormat('en', { ...options, timeZone: 'Pacific/Honolulu' }).format(date));
  assert.equal(formatter.dateTime(date, { ...options, timeZone: 'UTC' }),
    new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(date));
});

test('dateTime reports refused options even without an explicit time zone', () => {
  clearFormatterCache();
  const formatter = createFormatter('en');
  const date = new Date('2026-01-02T03:04:05Z');
  const messages = [];
  const original = console.warn;
  console.warn = (message) => messages.push(message);
  try {
    const conflict = { dateStyle: 'short', year: 'numeric' };
    const expected = new Intl.DateTimeFormat('en', { year: 'numeric' }).format(date);
    assert.equal(formatter.dateTime(date, conflict), expected);
    assert.equal(formatter.dateTime(date, conflict), expected);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /style was ignored/);
    const invalid = { dateStyle: 'invalid', timeZone: 'UTC' };
    assert.equal(formatter.dateTime(date, invalid), date.toISOString());
    assert.match(messages[1], /rendered as an ISO string/);
    assert.equal(formatter.dateTime(date, { hourCycle: 'invalid' }), date.toISOString());
    assert.equal(formatter.dateTime(date, { hourCycle: 'invalid' }), date.toISOString());
    assert.equal(messages.length, 3);
    assert.match(messages[2], /rendered as an ISO string/);
  } finally {
    console.warn = original;
  }
});

test('inherited object properties are not named formatting presets', () => {
  clearFormatterCache();
  const formatter = createFormatter({ locale: 'en', formats: { number: {} } });
  const messages = [];
  const original = console.warn;
  console.warn = (message) => messages.push(message);
  try {
    for (const name of ['constructor', 'toString', '__proto__']) {
      assert.equal(formatter.number(1234, name), '1,234');
      assert.equal(formatter.number(1234, name), '1,234');
    }
    assert.equal(messages.length, 3);
    assert.ok(messages.every((message) => message.includes('Unknown number format')));
  } finally {
    console.warn = original;
  }
});

test('number cache never aliases null, NaN or missing options', () => {
  clearFormatterCache();
  const f = createFormatter('en');
  const messages = [];
  const original = console.warn;
  console.warn = (message) => messages.push(message);
  try {
    const value = 1234.567;
    assert.equal(f.number(value, { maximumFractionDigits: null }), '1,235');
    assert.equal(f.number(value, { maximumFractionDigits: NaN }), String(value));
    assert.equal(f.number(value, { maximumFractionDigits: Infinity }), String(value));
    assert.equal(f.number(value), '1,234.567');
    assert.equal(f.number(value, null), String(value));
    assert.equal(messages.length, 3);
  } finally {
    console.warn = original;
  }
});

test('formatter cache respects inherited, hidden and accessor Intl options', () => {
  clearFormatterCache();
  const f = createFormatter('en');
  assert.equal(f.number(0.25), '0.25');
  assert.equal(f.number(0.25, Object.create({ style: 'percent' })), '25%');
  const hidden = Object.defineProperty({}, 'style', { value: 'percent' });
  assert.equal(f.number(0.25, hidden), '25%');
  let style = 'percent';
  const accessor = { get style() { return style; } };
  assert.equal(f.number(0.25, accessor), '25%');
  style = 'decimal';
  assert.equal(f.number(0.25, accessor), '0.25');
  const list = ['a', 'b', 'c'];
  assert.equal(f.list(list), new Intl.ListFormat('en').format(list));
  const disjunction = Object.create({ type: 'disjunction' });
  assert.equal(f.list(list, disjunction), new Intl.ListFormat('en', disjunction).format(list));
  assert.equal(f.relativeTime(-1, 'day'), '1 day ago');
  assert.equal(f.relativeTime(-1, 'day', Object.create({ numeric: 'auto' })), 'yesterday');
});

test('formatter cache bypasses Intl options inherited from Object.prototype', () => {
  clearFormatterCache();
  const formatter = createFormatter({ locale: 'en', timeZone: 'UTC' });
  const date = new Date('2026-09-21T12:00:00.000Z');
  const originalYear = Object.getOwnPropertyDescriptor(Object.prototype, 'year');
  const originalStyle = Object.getOwnPropertyDescriptor(Object.prototype, 'style');

  try {
    Object.defineProperty(Object.prototype, 'year', { configurable: true, value: 'numeric' });
    const withInheritedYear = formatter.dateTime(date, {});
    assert.equal(withInheritedYear, '2026');

    delete Object.prototype.year;
    const withoutInheritedYear = formatter.dateTime(date, {});
    assert.equal(withoutInheritedYear, new Intl.DateTimeFormat('en', { timeZone: 'UTC' }).format(date));
    assert.notEqual(withInheritedYear, withoutInheritedYear);

    Object.defineProperty(Object.prototype, 'style', { configurable: true, value: 'percent' });
    assert.equal(formatter.number(0.25, {}), '25%');

    delete Object.prototype.style;
    assert.equal(formatter.number(0.25, {}), '0.25');
  } finally {
    if (originalYear) Object.defineProperty(Object.prototype, 'year', originalYear);
    else delete Object.prototype.year;
    if (originalStyle) Object.defineProperty(Object.prototype, 'style', originalStyle);
    else delete Object.prototype.style;
    clearFormatterCache();
  }
});

test('non-primitive option values bypass serialization and cache reuse', () => {
  clearFormatterCache();
  const f = createFormatter('en');
  let digits = 1;
  const option = { valueOf: () => digits, toJSON: () => { throw new Error('not a cache key'); } };
  const opts = { maximumFractionDigits: option };
  assert.equal(f.number(1.234, opts), '1.2');
  digits = 2;
  assert.equal(f.number(1.234, opts), '1.23');
  const cyclic = {};
  cyclic.self = cyclic;
  assert.equal(f.number(1234, cyclic), '1,234');
});


test('dateTime preserves inherited and hidden options and reads the zone getter once', () => {
  clearFormatterCache();
  const formatter = createFormatter({ locale: 'en', timeZone: 'UTC' });
  const date = new Date('2026-09-21T12:00:00Z');
  let reads = 0;
  const options = Object.create({ year: 'numeric', month: 'long' });
  Object.defineProperty(options, 'day', { value: 'numeric' });
  Object.defineProperty(options, 'timeZone', { get() { reads++; return 'Pacific/Honolulu'; } });
  assert.equal(formatter.dateTime(date, options), new Intl.DateTimeFormat('en', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Pacific/Honolulu',
  }).format(date));
  assert.equal(reads, 1);
});

test('dateTime does not cache an implicit runtime zone across TZ changes', () => {
  clearFormatterCache();
  const previous = process.env.TZ;
  const formatter = createFormatter('en');
  const date = new Date('2026-09-21T03:04:05Z');
  const options = { hour: 'numeric', minute: 'numeric', hourCycle: 'h23' };
  try {
    process.env.TZ = 'UTC';
    const utc = formatter.dateTime(date, options);
    assert.equal(utc, new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(date));
    process.env.TZ = 'Pacific/Honolulu';
    const honolulu = formatter.dateTime(date, options);
    assert.equal(honolulu, new Intl.DateTimeFormat('en', { ...options, timeZone: 'Pacific/Honolulu' }).format(date));
    assert.notEqual(utc, honolulu);
    assert.equal(formatter.dateTime(date, { ...options, timeZone: 'UTC' }), utc);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
    clearFormatterCache();
  }
});

test('list fallback retains all values of a one-shot iterator', () => {
  const formatter = createFormatter('en');
  function* items() {
    yield 'first';
    yield 42;
    yield 'last';
  }
  assert.equal(formatter.list(items()), 'first, 42, last');
  assert.equal(formatter.list(items(), { type: 'invalid' }), 'first, 42, last');
});

test('dateTime refuses an invalid explicit zone without using the runtime zone', () => {
  clearFormatterCache();
  const previousTZ = process.env.TZ;
  const originalWarn = console.warn;
  const warnings = [];
  const date = new Date('2025-01-01T00:30:00Z');
  const formatter = createFormatter({ locale: 'en', timeZone: 'Invalid/Zone' });
  const options = { dateStyle: 'short', timeStyle: 'short' };
  console.warn = (message) => warnings.push(message);
  try {
    for (const zone of ['UTC', 'Pacific/Honolulu']) {
      process.env.TZ = zone;
      assert.equal(formatter.dateTime(date, options), date.toISOString());
      assert.equal(formatter.dateTime(date, { ...options, timeZone: 'America/New_York' }),
        new Intl.DateTimeFormat('en', { ...options, timeZone: 'America/New_York' }).format(date));
    }
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Unknown time zone.*ISO string/);
    assert.equal(createFormatter('en').dateTime(date, { ...options, timeZone: 'Invalid/Zone' }),
      date.toISOString());
  } finally {
    console.warn = originalWarn;
    if (previousTZ === undefined) delete process.env.TZ;
    else process.env.TZ = previousTZ;
    clearFormatterCache();
  }
});

test('dateTime explicit IANA zone compares case-insensitively across a DST boundary', () => {
  clearFormatterCache();
  const formatter = createFormatter('en');
  const options = { hour: 'numeric', minute: '2-digit', hourCycle: 'h23' };
  for (const instant of ['2025-03-09T06:59:00Z', '2025-03-09T07:00:00Z',
    '2025-11-02T05:30:00Z', '2025-11-02T06:30:00Z']) {
    assert.equal(formatter.dateTime(instant, { ...options, timeZone: 'america/new_york' }),
      new Intl.DateTimeFormat('en', { ...options, timeZone: 'America/New_York' }).format(new Date(instant)));
  }
});

test('dateTime validates civil and instant strings without Date.parse normalization', () => {
  const formatter = createFormatter('en');
  const options = { dateStyle: 'long', timeZone: 'UTC' };
  for (const value of [
    '2025-02-29', '2025-02-30T12:00:00Z', '2025-04-31T00:00:00Z',
    '0000-01-01T00:00:00Z', '2025-01-01T24:00:00Z',
    '2025-01-01T23:59:60Z', '2025-01-01T00:00:00-00:00',
    '2025-01-01T00:00:00+24:00', '2025-01-01T00:00:00+01:60',
    '2025-01-01T00:00:00.1234567890Z', '2025-01-01T00:00:00Z\n',
    '2025-1-1', '2025/01/01', '0001-01-01T00:00:00+01:00',
    '9999-12-31T23:59:59-01:00',
  ]) {
    assert.equal(formatter.dateTime(value, options), value);
  }
  for (const value of [0.5, -0.5, NaN, Infinity, 253402300800000, -62135596800001]) {
    assert.equal(formatter.dateTime(value, options), String(value));
  }
  assert.equal(formatter.dateTime('2024-02-29T00:00:00Z', options),
    new Intl.DateTimeFormat('en', options).format(new Date('2024-02-29T00:00:00Z')));
  assert.equal(formatter.dateTime('2025-01-01T00:15:00+01:00', options),
    formatter.dateTime('2024-12-31T23:15:00Z', options));
  assert.equal(formatter.dateTime('2025-01-01T00:00:00.123456789Z', options),
    formatter.dateTime('2025-01-01T00:00:00.123Z', options));
});

test('dateTime keeps civil fields independent of the runtime zone', () => {
  const previousTZ = process.env.TZ;
  const formatter = createFormatter('en-GB');
  const options = { dateStyle: 'long' };
  const timeOptions = { timeStyle: 'medium', hourCycle: 'h23' };
  try {
    for (const zone of ['UTC', 'Pacific/Honolulu', 'Asia/Tokyo']) {
      process.env.TZ = zone;
      assert.equal(formatter.dateTime('2025-01-01', options),
        new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' })
          .format(new Date('2025-01-01T00:00:00Z')));
      assert.equal(formatter.dateTime('2025-01-01T16:09:35', timeOptions), '16:09:35');
      assert.equal(formatter.dateTime('2025-01-01', timeOptions), '2025-01-01');
      assert.equal(formatter.dateTime('2025-01-01', { ...options, timeZone: 'UTC' }), '2025-01-01');
      for (const wall of ['2025-03-09T02:30:00', '2025-11-02T01:30:00']) {
        assert.equal(formatter.dateTime(wall, { ...timeOptions, timeZone: 'America/New_York' }), wall);
      }
    }
    for (const [instant, zone] of [
      ['0001-01-01T00:00:00Z', 'Etc/GMT+12'],
      ['9999-12-31T23:59:59Z', 'Etc/GMT-14'],
    ]) {
      assert.equal(formatter.dateTime(instant, { ...options, timeZone: zone }), instant);
    }
  } finally {
    if (previousTZ === undefined) delete process.env.TZ;
    else process.env.TZ = previousTZ;
    clearFormatterCache();
  }
});

test('Fluent DATETIME uses strict ISO inputs, explicit zones and resolver errors', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = [
    'value = { DATETIME($instant, timeStyle: "medium", hourCycle: "h23") }',
    'explicit = { DATETIME($instant, timeStyle: "medium", hourCycle: "h23", timeZone: "Asia/Tokyo") }',
    'literal = { DATETIME("2025-01-01T00:15:00+01:00", timeStyle: "medium", hourCycle: "h23", timeZone: "UTC") }',
    'bad = { DATETIME($instant, timeZone: "Bad/Zone") }',
    'extra = { DATETIME($instant, $instant) }',
    'nested = { DATETIME(DATETIME($instant, timeStyle: "medium"), hourCycle: "h23") }',
    'field = Field',
    '    .label = { DATETIME($instant, timeStyle: "medium", hourCycle: "h23") }',
  ].join('\n');
  const utc = createFluentBundle('en-GB', source, { timeZone: 'UTC' });
  const tokyo = createFluentBundle('en-GB', source, { timeZone: 'Asia/Tokyo' });
  assert.notEqual(utc, tokyo);
  assert.equal(utc, createFluentBundle('en-GB', source, { timeZone: 'UTC' }));
  const errors = [];
  const t = createTranslator(utc, {
    onError: (error) => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const args = { instant: new Date('2025-01-01T00:00:00Z') };
  assert.equal(t('value', args), '00:00:00');
  assert.equal(t('explicit', args), '09:00:00');
  assert.equal(t('literal'), '23:15:00');
  assert.equal(t('nested', args), '00:00:00');
  assert.equal(t.attrs('field', args).label, '00:00:00');
  assert.equal(createTranslator(tokyo)('value', args), '09:00:00');
  for (const instant of ['2025-02-30T00:00:00Z', 0.5, '2025-11-02T01:30:00', 253402300800000]) {
    assert.equal(t('value', { instant }), 'fallback');
  }
  assert.equal(t('bad', args), 'fallback');
  assert.equal(t('extra', args), 'fallback');
  assert.equal(errors.length, 6);
  const fallback = createTranslator(createFluentBundle('de', 'other = Other'), {
    fallbackBundle: tokyo,
  });
  assert.equal(fallback('value', args), '09:00:00');
  const civil = createTranslator(createFluentBundle('en-GB',
    'date = { DATETIME($date, dateStyle: "long") }'));
  assert.equal(civil('date', { date: '2025-01-01' }), '1 January 2025');
});

test('dateTime calendar preferences match native Intl and respect explicit overrides', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const instant = new Date('2025-01-15T16:09:00Z');
  const options = { dateStyle: 'long', timeZone: 'UTC' };
  for (const calendar of ['gregory', 'buddhist', 'japanese', 'hebrew', 'persian',
    'islamic-civil', 'roc', 'indian', 'chinese', 'dangi', 'coptic', 'ethiopic']) {
    const locale = 'en-u-ca-' + calendar;
    const native = new Intl.DateTimeFormat(locale, options);
    assert.equal(native.resolvedOptions().calendar, calendar);
    const expected = native.format(instant);
    assert.equal(createFormatter(locale).dateTime(instant, options), expected);
    const t = createTranslator(createFluentBundle(locale,
      'value = { DATETIME($instant, dateStyle: "long", timeZone: "UTC") }'));
    assert.equal(t('value', { instant }), expected);
  }
  const locale = 'en-u-ca-buddhist-hc-h23-nu-arab';
  const override = { ...options, calendar: 'gregory', numberingSystem: 'latn' };
  assert.equal(createFormatter(locale).dateTime(instant, override),
    new Intl.DateTimeFormat(locale, override).format(instant));
  const time = { timeStyle: 'short', timeZone: 'UTC' };
  assert.equal(createFormatter(locale).dateTime(instant, time),
    new Intl.DateTimeFormat(locale, time).format(instant));
  const hour12 = { ...time, hour12: true };
  assert.equal(createFormatter(locale).dateTime(instant, hour12),
    new Intl.DateTimeFormat(locale, hour12).format(instant));
});

test('dateTime and Fluent DATETIME reject silently discarded preferences', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  clearFormatterCache();
  const instant = new Date('2025-01-15T16:09:00Z');
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (message) => warnings.push(message);
  try {
    const options = { dateStyle: 'long', timeZone: 'UTC' };
    for (const locale of ['en-u-ca-unknown', 'en-u-nu-unknown', 'en-u-hc-h99']) {
      const formatter = createFormatter(locale);
      assert.equal(formatter.dateTime(instant, options), instant.toISOString());
      assert.equal(formatter.dateTime(instant, options), instant.toISOString());
    }
    assert.equal(createFormatter('en').dateTime(instant, { ...options, calendar: 'unknown' }),
      instant.toISOString());
    assert.equal(warnings.length, 4);
    const t = createTranslator(createFluentBundle('en',
      'value = { DATETIME($instant, calendar: "unknown", dateStyle: "long") }'), {
      onError: () => {},
      getMessageFallback: () => 'fallback',
    });
    assert.equal(t('value', { instant }), 'fallback');
    const validOverride = { ...options, calendar: 'gregory' };
    assert.equal(createFormatter('en-u-ca-unknown').dateTime(instant, validOverride),
      new Intl.DateTimeFormat('en', validOverride).format(instant));
  } finally {
    console.warn = originalWarn;
    clearFormatterCache();
  }
});

test('Fluent DATETIME honors calendar overrides and literal hour12 booleans', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = [
    'calendar = { DATETIME($instant, calendar: "gregory", numberingSystem: "latn", dateStyle: "long") }',
    'default = { DATETIME($instant, dateStyle: "long") }',
    'twenty-four = { DATETIME($instant, hour12: "false", hourCycle: "h12", timeStyle: "short") }',
    'twelve = { DATETIME($instant, hour12: "true", hourCycle: "h23", timeStyle: "short") }',
    'numeric-false = { DATETIME($instant, hour12: 0, timeStyle: "short") }',
    'nested = { DATETIME(DATETIME($instant, calendar: "buddhist", numberingSystem: "arab", dateStyle: "long"), calendar: "gregory", numberingSystem: "latn") }',
    'invalid-hour = { DATETIME($instant, hour12: "nope", timeStyle: "short") }',
    'invalid-calendar = { DATETIME($instant, calendar: 123, dateStyle: "long") }',
    'invalid-numbering = { DATETIME($instant, numberingSystem: 123, dateStyle: "long") }',
  ].join('\n');
  const locale = 'en-u-ca-buddhist-hc-h23-nu-arab';
  const timeZone = 'UTC';
  const instant = new Date('2025-01-15T16:09:00Z');
  const args = { instant };
  const errors = [];
  const t = createTranslator(createFluentBundle(locale, source, { timeZone }), {
    onError: (error) => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const expected = (options) => new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(instant);
  for (const [key, options] of [
    ['calendar', { calendar: 'gregory', numberingSystem: 'latn', dateStyle: 'long' }],
    ['default', { dateStyle: 'long' }],
    ['twenty-four', { hour12: false, hourCycle: 'h12', timeStyle: 'short' }],
    ['twelve', { hour12: true, hourCycle: 'h23', timeStyle: 'short' }],
    ['numeric-false', { hour12: false, timeStyle: 'short' }],
    ['nested', { calendar: 'gregory', numberingSystem: 'latn', dateStyle: 'long' }],
    ['default', { dateStyle: 'long' }],
    ['calendar', { calendar: 'gregory', numberingSystem: 'latn', dateStyle: 'long' }],
  ]) {
    assert.equal(t(key, args), expected(options), key);
  }
  for (const key of ['invalid-hour', 'invalid-calendar', 'invalid-numbering']) {
    assert.equal(t(key, args), 'fallback', key);
  }
  assert.equal(errors.length, 3);
});

test('Fluent NUMBER preserves visible scale, ordinal rules and rounded exact selectors', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
scale = { NUMBER(1.00, minimumFractionDigits: 1) }
scaled-category = { NUMBER(1.00, minimumFractionDigits: 0) ->
    [one] one
   *[other] other
}
rounded = { NUMBER($n, maximumFractionDigits: 0) ->
    [1] exact
    [one] one
   *[other] other
}
ordinal = { NUMBER($n, type: "ordinal") ->
    [one] first
    [two] second
    [few] third
   *[other] other
}
nested = { NUMBER(NUMBER($n, minimumFractionDigits: 3), minimumFractionDigits: 1) }
grouped = { NUMBER($n, useGrouping: "false") }
bigint = { $n ->
    [1] exact
   *[other] other
}
invalid = { NUMBER($n, type: "invalid") }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en', source), {
    onError: (error) => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  assert.equal(t('scale'), '1.00');
  assert.equal(t('scaled-category'), 'other');
  assert.equal(t('rounded', { n: 1.4 }), 'exact');
  for (const [n, expected] of [[1, 'first'], [2, 'second'], [3, 'third'], [11, 'other'], [22, 'second'], [-23, 'third']]) {
    assert.equal(t('ordinal', { n }), expected);
  }
  assert.equal(t('nested', { n: 1 }), '1.000');
  assert.equal(t('grouped', { n: 12345 }), '12345');
  assert.equal(t('bigint', { n: 1n }), 'exact');
  assert.equal(t('invalid', { n: 1 }), 'fallback');
  assert.equal(t('rounded', { n: 9007199254740993n }), 'fallback');
  assert.equal(errors.length, 2);
});

test('decimal NUMBER numeric grouping flags preserve nested formatting and exact selection', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
off = { NUMBER($n, useGrouping: 0) }
on = { NUMBER($n, useGrouping: 1) }
signed-off = { NUMBER($n, useGrouping: -0) }
text-off = { NUMBER($n, useGrouping: "false") }
text-on = { NUMBER($n, useGrouping: "true") }
nested = { NUMBER(NUMBER($n, useGrouping: 0), useGrouping: 1) }
inherited = { NUMBER(NUMBER($n, useGrouping: 0)) }
selected = { NUMBER($n, useGrouping: 0) ->
    [1234] exact
   *[other] other
}
`;
  for (const [locale, grouped] of [['en', '1,234'], ['de', '1.234']]) {
    for (const disableCache of [true, false]) {
      const t = createTranslator(createFluentBundle(locale, source, { disableCache }));
      for (const [key, expected] of [
        ['off', '1234'], ['on', grouped], ['signed-off', '1234'],
        ['text-off', '1234'], ['text-on', grouped], ['nested', grouped],
        ['inherited', '1234'], ['selected', 'exact'],
      ]) {
        assert.equal(t(key, { n: 1234 }), expected, locale + ' ' + key);
      }
    }
  }
  for (const option of ['2', '-1', '0.5', '"0"', '"1"']) {
    const errors = [];
    const t = createTranslator(createFluentBundle('en',
      'value = { NUMBER($n, useGrouping: ' + option + ') }'), {
      onError: error => errors.push(error),
      getMessageFallback: () => 'fallback',
    });
    assert.equal(t('value', { n: 1234 }), 'fallback', option);
    assert.equal(errors.length, 1, option);
  }
});

test('invalid numeric padding is not a successful unpadded translation', async () => {
  const { FluentNumber } = await import('@fluent/bundle');
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const errors = [];
  const invalid = new FluentNumber(1.5, { minimumFractionDigits: Number.MAX_SAFE_INTEGER });
  const source = `
value = { $n }
callback = { PAD() }
precision = { NUMBER($n, minimumFractionDigits: 19) }
safe = Safe
`;
  const bundle = createFluentBundle('en', source, {
    functions: { PAD: () => invalid },
  });
  const t = createTranslator(bundle, {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  assert.equal(t('value', { n: invalid }), 'fallback');
  assert.equal(t('callback'), 'fallback');
  assert.equal(errors.length, 2);
  assert.equal(t('precision', { n: 1 }), '1.0000000000000000000');
  assert.equal(t('safe'), 'Safe');
  assert.equal(errors.length, 2);
});

test('non-hour timezone transitions and strict ISO boundaries preserve instants', async () => {
  const { parseTemporalInput } = await import('../dist/temporal.js');
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const formatter = createFormatter('en-GB');
  const cases = [
    ['Australia/Lord_Howe', '2025-10-04T15:29:59.999999999Z', '5 October 2025', '01:59:59'],
    ['Australia/Lord_Howe', '2025-10-04T15:30:00Z', '5 October 2025', '02:30:00'],
    ['Australia/Lord_Howe', '2025-04-05T14:59:59Z', '6 April 2025', '01:59:59'],
    ['Australia/Lord_Howe', '2025-04-05T15:00:00Z', '6 April 2025', '01:30:00'],
    ['Pacific/Apia', '2011-12-30T09:59:59Z', '29 December 2011', '23:59:59'],
    ['Pacific/Apia', '2011-12-30T10:00:00Z', '31 December 2011', '00:00:00'],
  ];
  for (const [zone, instant, date, time] of cases) {
    const source = 'date = { DATETIME($instant, dateStyle: "long") }\n'
      + 'time = { DATETIME($instant, timeStyle: "medium", hourCycle: "h23") }';
    const t = createTranslator(createFluentBundle('en-GB', source, { timeZone: zone }), {
      onError: () => {}, getMessageFallback: () => 'fallback',
    });
    assert.equal(t('date', { instant }), date);
    assert.equal(t('time', { instant }), time);
    assert.equal(formatter.dateTime(instant, { dateStyle: 'long', timeZone: zone }), date);
    assert.equal(formatter.dateTime(instant, {
      timeStyle: 'medium', hourCycle: 'h23', timeZone: zone,
    }), time);
    // Next requires an explicit instant for any zoned input, unlike Rust's
    // unambiguous local-wall-time API. Neither silently resolves a gap/overlap.
    const wall = zone === 'Pacific/Apia' ? '2011-12-30T12:00:00' : '2025-04-06T01:45:00';
    assert.equal(t('time', { instant: wall }), 'fallback');
  }
  assert.equal(parseTemporalInput('2000-02-29').kind, 'date');
  assert.equal(parseTemporalInput('2024-02-29T23:59:59.999999999Z').date.toISOString(),
    '2024-02-29T23:59:59.999Z');
  for (const invalid of [
    '1900-02-29', '2100-02-29', '2024-02-29T23:59:60Z',
    '2024-02-29T23:59:59-00:00', '0001-01-01T00:00:00+00:01',
    '9999-12-31T23:59:59-00:01',
  ]) {
    assert.equal(parseTemporalInput(invalid), undefined, invalid);
  }
});

test('NUMBER preserves fractional CLDR operands across regional and rare plural rules', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const select = minimum => ' { NUMBER($n, minimumFractionDigits: ' + minimum + ') ->\n'
    + '    [zero] zero\n    [one] one\n    [two] two\n    [few] few\n    [many] many\n   *[other] other\n}\n';
  const source = 'category =' + select(0) + 'scaled =' + select(2);
  const cases = [
    ['en', 'category', 1.0001, 'other'],
    ['en', 'category', -1, 'one'],
    ['sl', 'scaled', 1, 'few'],
    ['sl', 'category', 2, 'two'],
    ['sl', 'category', 3, 'few'],
    ['lv', 'category', 0, 'zero'],
    ['lv', 'scaled', 0.11, 'zero'],
    ['lv', 'scaled', 0.21, 'one'],
    ['cy', 'category', 0, 'zero'],
    ['cy', 'category', 3, 'few'],
    ['cy', 'category', 6, 'many'],
    ['pl', 'category', 12, 'many'],
    ['pl', 'category', 22, 'few'],
    ['pl', 'scaled', 2, 'other'],
    ['pt-PT', 'category', 0, 'other'],
    ['pt-BR', 'category', 0, 'one'],
  ];
  for (const [locale, key, n, expected] of cases) {
    const t = createTranslator(createFluentBundle(locale, source));
    assert.equal(t(key, { n }), expected, locale + ' ' + key + ' ' + n);
  }
});

test('ordinary numeric selectors retain fractional precision without requiring NUMBER', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const { FluentNumber } = await import('@fluent/bundle');
  const source = `
category = { $n ->
    [one] one
   *[other] other
}
literal = { 1.0001 ->
    [one] one
   *[other] other
}
scaled = { 1.0000 ->
    [one] one
   *[other] other
}
exact = { $n ->
    [1.0001] exact
   *[other] other
}
`;
  const t = createTranslator(createFluentBundle('en', source));
  for (const n of [1.0001, -1.0001, 1.0000000000000002]) {
    assert.equal(t('category', { n }), 'other', String(n));
  }
  assert.equal(t('category', { n: 1 }), 'one');
  assert.equal(t('category', { n: new FluentNumber(1.0001, { maximumFractionDigits: 3 }) }), 'one');
  assert.equal(t('literal'), 'other');
  assert.equal(t('scaled'), 'other');
  assert.equal(t('exact', { n: 1.0001 }), 'exact');
});

test('NUMBER rejects invalid inherited precision and lossy decimal carriers before rounding', async () => {
  const { FluentNumber } = await import('@fluent/bundle');
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const errors = [];
  const t = createTranslator(createFluentBundle('en',
    'value = { NUMBER($n, maximumFractionDigits: 2) }\nplain = { NUMBER($n) }',
    { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const invalid = [
    new FluentNumber(1, { minimumFractionDigits: 20 }),
    new FluentNumber(1, { minimumFractionDigits: 1.5 }),
    new FluentNumber(1, { maximumFractionDigits: NaN }),
    new FluentNumber(1, { minimumFractionDigits: 4, maximumFractionDigits: 2 }),
    new FluentNumber(1, { minimumSignificantDigits: 5, maximumSignificantDigits: 2 }),
    new FluentNumber('1.0000000000000001'),
    new FluentNumber(''),
    new FluentNumber('0x10'),
    1e-20,
    Infinity,
    NaN,
  ];
  for (const n of invalid) assert.equal(t('value', { n }), 'fallback');
  assert.equal(errors.length, invalid.length);
  assert.equal(t('value', { n: 1.234 }), '1.23');
  assert.equal(t('plain', { n: new FluentNumber(1, { minimumFractionDigits: 19 }) }),
    '1.0000000000000000000');
  assert.equal(t('plain', { n: 1n }), '1');
});

test('DATETIME validates inherited options and rejects silent fractional precision coercion', async () => {
  const { FluentDateTime } = await import('@fluent/bundle');
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const instant = new Date('2026-01-02T16:04:05.123Z');
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', [
    'value = { DATETIME($instant, timeStyle: "short") }',
    'nested = { DATETIME(DATETIME($instant, hour12: "false", timeStyle: "short")) }',
    'bad-fraction = { DATETIME($instant, second: "numeric", fractionalSecondDigits: 1.5) }',
    'fraction = { DATETIME($instant, second: "numeric", fractionalSecondDigits: 3) }',
  ], { useIsolating: false, timeZone: 'UTC' }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const expected = new Intl.DateTimeFormat('en-US', {
    timeStyle: 'short', hour12: false, timeZone: 'UTC',
  }).format(instant);
  assert.equal(t('value', { instant: new FluentDateTime(instant, { hour12: 'false' }) }), expected);
  assert.equal(t('nested', { instant }), expected);
  for (const opts of [
    { hour12: 'nope' },
    { calendar: 123 },
    { numberingSystem: 123 },
    { timeZone: 'x'.repeat(129) },
    { timeZone: '' },
  ]) {
    assert.equal(t('value', { instant: new FluentDateTime(instant, opts) }), 'fallback');
  }
  assert.equal(t('bad-fraction', { instant }), 'fallback');
  assert.equal(errors.length, 6);
  assert.equal(t('fraction', { instant }), new Intl.DateTimeFormat('en-US', {
    second: 'numeric', fractionalSecondDigits: 3, timeZone: 'UTC',
  }).format(instant));
});

test('dateTime option bounds avoid silent coercion and oversized bundle keys', async () => {
  const { createFluentBundle } = await import('../dist/bundle.js');
  const instant = new Date('2026-01-02T16:04:05.123Z');
  const formatter = createFormatter('en-US');
  for (const fractionalSecondDigits of [0, 1.5, 4, '2', NaN]) {
    assert.equal(formatter.dateTime(instant, {
      second: 'numeric', fractionalSecondDigits, timeZone: 'UTC',
    }), instant.toISOString());
  }
  for (const timeZone of ['', 'x'.repeat(129), 'é']) {
    assert.equal(formatter.dateTime(instant, { timeZone }), instant.toISOString());
    assert.throws(() => createFluentBundle('en', 'value = Value', { timeZone }), /128 bytes/);
  }
  assert.equal(formatter.dateTime(instant, {
    second: 'numeric', fractionalSecondDigits: 2, timeZone: 'UTC',
  }), new Intl.DateTimeFormat('en-US', {
    second: 'numeric', fractionalSecondDigits: 2, timeZone: 'UTC',
  }).format(instant));
});

test('dimension parity: exact currency and percent half-expand vectors', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', `
money = { CURRENCY($amount, currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 4) }
ratio = { PERCENT($ratio, minimumFractionDigits: 2, maximumFractionDigits: 2) }
`, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  // Shared vectors with rustok-ui-i18n's NUMBER dimension styles. Currency
  // precision is explicit here to match the domain-supplied Rust scale.
  for (const [key, arg, value, expected] of [
    ['money', 'amount', '9007199254740993.2500', '$9,007,199,254,740,993.2500'],
    ['money', 'amount', '-12.3400', '-$12.3400'],
    ['money', 'amount', '00012.3400', '$12.3400'],
    ['ratio', 'ratio', '0.12505', '12.51%'],
    ['ratio', 'ratio', '-0.12505', '-12.51%'],
    ['ratio', 'ratio', '0.00005', '0.01%'],
    ['ratio', 'ratio', '-0.00005', '-0.01%'],
    ['ratio', 'ratio', '0.99995', '100.00%'],
    ['ratio', 'ratio', '0.12', '12.00%'],
  ]) {
    assert.equal(t(key, { [arg]: value }), expected, `${key}: ${value}`);
  }
  assert.deepEqual(errors, []);
});

test('direct CURRENCY and PERCENT share the Rust explicit display subset', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  // Keep this source identical to the direct-function subset in
  // rustok-ui-i18n's dimension_format_tests.rs. Explicit percent precision
  // and two-digit USD amounts avoid the different default scale policies.
  const source = `
money = { CURRENCY($amount, currency: "USD") }
ratio = { PERCENT($ratio, minimumFractionDigits: 2, maximumFractionDigits: 2) }
`;
  for (const locale of ['en-US', 'de-DE']) {
    const errors = [];
    const t = createTranslator(createFluentBundle(locale, source, { useIsolating: false }), {
      onError: error => errors.push(error),
      getMessageFallback: () => 'fallback',
    });
    const amount = '9007199254740993.25';
    const ratio = '-0.12505';
    const moneyExpected = locale === 'en-US' ? '$9,007,199,254,740,993.25' : '9.007.199.254.740.993,25\u00a0$';
    const ratioExpected = locale === 'en-US' ? '-12.51%' : '-12,51\u00a0%';
    assert.equal(t('money', { amount }), moneyExpected);
    assert.equal(t('ratio', { ratio }), ratioExpected);
    assert.deepEqual(errors, []);
  }
});

test('decimal NUMBER shares Rust safe integer bounds before and after rounding', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
value = { NUMBER($n, useGrouping: "false") }
round = { NUMBER($n, maximumSignificantDigits: 3, useGrouping: "false") }
selector = { NUMBER($n) ->
    [9007199254740991] exact
   *[other] other
}
nested = { NUMBER(NUMBER($n, maximumSignificantDigits: 3)) }
raw = { $n }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', source, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  for (const [key, n, expected] of [
    ['value', Number.MAX_SAFE_INTEGER, '9007199254740991'],
    ['value', -Number.MAX_SAFE_INTEGER, '-9007199254740991'],
    ['selector', Number.MAX_SAFE_INTEGER, 'exact'],
    ['round', 9000000000000000, '9000000000000000'],
    ['value', 1e-19, '0.0000000000000000001'],
    ['raw', 2 ** 53, '9,007,199,254,740,992'],
  ]) {
    assert.equal(t(key, { n }), expected, `${key}: ${n}`);
  }
  assert.deepEqual(errors, []);
  for (const [key, n] of [
    ['value', 2 ** 53],
    ['value', -(2 ** 53)],
    ['selector', 2 ** 53],
    ['round', Number.MAX_SAFE_INTEGER],
    ['round', -Number.MAX_SAFE_INTEGER],
    ['nested', Number.MAX_SAFE_INTEGER],
    ['value', 2 ** 64],
    ['value', 1e-20],
    ['value', NaN],
    ['value', Infinity],
    ['value', -Infinity],
  ]) {
    const previous = errors.length;
    assert.equal(t(key, { n }), 'fallback', `${key}: ${n}`);
    assert.equal(errors.length, previous + 1);
  }
  assert.equal(t('value', { n: 1 }), '1');
});

test('NUMBER preserves signed zero and nested precision transitions with Rust', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
zero = { NUMBER($n) }
rounded = { NUMBER($n, maximumFractionDigits: 0) }
fixed = { NUMBER($n, minimumFractionDigits: 2, maximumFractionDigits: 2) }
nested-zero = { NUMBER(NUMBER($n, maximumFractionDigits: 0), minimumFractionDigits: 2) }
exact-zero = { NUMBER($n, maximumFractionDigits: 0) ->
    [0] exact
   *[other] other
}
literal-zero = { NUMBER(-0.00) }
significant-to-fraction = { NUMBER(NUMBER($n, minimumSignificantDigits: 3), maximumFractionDigits: 2) }
fraction-to-significant = { NUMBER(NUMBER($n, minimumFractionDigits: 3), maximumSignificantDigits: 2) }
nested-fraction-category = { NUMBER(NUMBER($n, minimumSignificantDigits: 3), maximumFractionDigits: 2) ->
    [one] one
   *[other] other
}
nested-significant-category = { NUMBER(NUMBER($n, minimumFractionDigits: 3), maximumSignificantDigits: 2) ->
    [one] one
   *[other] other
}
nested-padding = { NUMBER(NUMBER($n, minimumIntegerDigits: 4, useGrouping: 0), minimumFractionDigits: 2) }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', source, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  for (const [key, n, expected] of [
    ['zero', -0, '-0'],
    ['zero', 0, '0'],
    ['rounded', -0.4, '-0'],
    ['rounded', -0.5, '-1'],
    ['rounded', 0.4, '0'],
    ['fixed', -0.004, '-0.00'],
    ['nested-zero', -0.4, '-0.00'],
    ['exact-zero', -0.4, 'exact'],
    ['literal-zero', 0, '-0.00'],
    ['significant-to-fraction', 1, '1.00'],
    ['fraction-to-significant', 1, '1'],
    ['nested-fraction-category', 1, 'other'],
    ['nested-significant-category', 1, 'one'],
    ['nested-padding', 1, '0001.00'],
  ]) {
    assert.equal(t(key, { n }), expected, key);
  }
  assert.deepEqual(errors, []);
});

test('NUMBER rejects conflicting precision modes in a single call', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
mixed = { NUMBER($n, minimumFractionDigits: 2, maximumSignificantDigits: 3) }
reversed = { NUMBER($n, minimumSignificantDigits: 2, maximumFractionDigits: 3) }
valid = { NUMBER($n, maximumFractionDigits: 2) }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', source, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  assert.equal(t('mixed', { n: 1.234 }), 'fallback');
  assert.equal(t('reversed', { n: 1.234 }), 'fallback');
  assert.equal(errors.length, 2);
  assert.equal(t('valid', { n: 1.234 }), '1.23');
});

test('nested DATETIME preserves instants and explicit preferences with Rust', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
zone = { DATETIME(DATETIME($instant, timeStyle: "medium", timeZone: "Asia/Tokyo", hourCycle: "h23"), timeZone: "UTC") }
inherited = { DATETIME(DATETIME($instant, timeStyle: "short", timeZone: "Asia/Tokyo", hourCycle: "h23")) }
style = { DATETIME(DATETIME($instant), timeStyle: "medium", hourCycle: "h23") }
calendar = { DATETIME(DATETIME($instant, dateStyle: "long", calendar: "buddhist"), calendar: "gregory") }
civil = { DATETIME(DATETIME($civil, dateStyle: "long"), dateStyle: "medium") }
wall-zone = { DATETIME(DATETIME($wall, timeStyle: "medium", timeZone: "Asia/Tokyo", hourCycle: "h23"), timeZone: "UTC") }
missing-time = { DATETIME(DATETIME($civil), timeStyle: "short") }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en-GB', source, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const args = { instant: 0, civil: '2025-01-15', wall: '1970-01-01T09:00:00' };
  for (const [key, expected] of [
    ['zone', '00:00:00'],
    ['inherited', '09:00'],
    ['style', '00:00:00'],
    ['calendar', '1 January 1970'],
    ['civil', '15 Jan 2025'],
  ]) {
    assert.equal(t(key, args), expected, key);
  }
  assert.deepEqual(errors, []);
  assert.equal(t('missing-time', args), 'fallback');
  // Both Fluent runtimes require an instant for an explicit zone.
  // The direct Rust wall-time formatting API remains independent.
  assert.equal(t('wall-zone', args), 'fallback');
  assert.equal(errors.length, 2);
  assert.equal(t('zone', { ...args, instant: '1970-01-01T09:00:00+09:00' }), '00:00:00');
  assert.equal(errors.length, 2);
});

test('Fluent DATETIME shares strict civil and instant zone rules with Rust', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
local = { DATETIME($date, timeStyle: "medium", hourCycle: "h23") }
new-york = { DATETIME($date, timeStyle: "medium", hourCycle: "h23", timeZone: "America/New_York") }
utc = { DATETIME($date, timeStyle: "medium", hourCycle: "h23", timeZone: "UTC") }
nested-zone = { DATETIME(DATETIME($date, timeStyle: "medium", hourCycle: "h23"), timeZone: "America/New_York") }
tokyo = { DATETIME($date, timeStyle: "medium", hourCycle: "h23", timeZone: "Asia/Tokyo") }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en-GB', source, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  for (const [key, date, expected] of [
    ['local', '2025-03-09T02:30:00', '02:30:00'],
    ['new-york', '2025-03-09T06:59:59.999999999Z', '01:59:59'],
    ['new-york', '2025-03-09T07:00:00Z', '03:00:00'],
    ['new-york', '2025-11-02T01:30:00-04:00', '01:30:00'],
    ['new-york', '2025-11-02T01:30:00-05:00', '01:30:00'],
    ['utc', '2025-11-02T01:30:00-04:00', '05:30:00'],
    ['utc', '2025-11-02T01:30:00-05:00', '06:30:00'],
    ['nested-zone', '2025-03-09T07:00:00Z', '03:00:00'],
    ['utc', '2000-02-29T23:59:59.999999999Z', '23:59:59'],
    ['utc', '0001-01-01T00:00:00Z', '00:00:00'],
    ['utc', '9999-12-31T23:59:59Z', '23:59:59'],
  ]) {
    assert.equal(t(key, { date }), expected, `${key}: ${date}`);
  }
  assert.deepEqual(errors, []);
  for (const [key, date] of [
    ['new-york', '2025-03-09T02:30:00'],
    ['new-york', '2025-11-02T01:30:00'],
    ['new-york', '2025-01-15T12:00:00'],
    ['nested-zone', '2025-01-15T12:00:00'],
    ['utc', '2025-01-15'],
    ['utc', '1900-02-29T00:00:00Z'],
    ['utc', '2024-02-29T23:59:60Z'],
    ['utc', '2025-01-01T00:00:00-00:00'],
    ['utc', '0001-01-01T00:00:00+00:01'],
    ['tokyo', '9999-12-31T23:59:59Z'],
  ]) {
    const previous = errors.length;
    assert.equal(t(key, { date }), 'fallback', `${key}: ${date}`);
    assert.equal(errors.length, previous + 1);
  }
  assert.equal(t('utc', { date: 0 }), '00:00:00');
});

test('NUMBER defaults preserve visible precision with Rust', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
plain = { NUMBER($n) }
floor = { NUMBER($n, minimumFractionDigits: 2) }
literal = { NUMBER(1.2300) }
nested = { NUMBER(NUMBER($n, minimumFractionDigits: 4)) }
category = { NUMBER(1.0000) ->
    [one] one
   *[other] other
}
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', source, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  for (const [key, n, expected] of [
    ['plain', 1.23456789, '1.23456789'],
    ['plain', 1e-19, '0.0000000000000000001'],
    ['floor', 1.23456789, '1.23456789'],
    ['literal', 0, '1.2300'],
    ['nested', 1, '1.0000'],
    ['category', 0, 'other'],
  ]) {
    assert.equal(t(key, { n }), expected, key);
  }
  assert.deepEqual(errors, []);
});

test('DATETIME implicit medium style is shared with Rust', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
default = { DATETIME($date) }
medium = { DATETIME($date, dateStyle: "medium") }
zone = { DATETIME($date, timeZone: "UTC") }
nested = { DATETIME(DATETIME($date), timeStyle: "medium", hourCycle: "h23") }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en-GB', source, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const date = '2025-01-01T00:15:00+01:00';
  const expected = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date));
  assert.equal(t('default', { date }), expected);
  assert.equal(t('zone', { date }), expected);
  assert.equal(t('medium', { date }), '31 Dec 2024');
  assert.equal(t('nested', { date }), '23:15:00');
  assert.deepEqual(errors, []);
});

test('dimension defaults preserve exact scale and explicit precision matches Rust signed zero', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
plain = { PERCENT($ratio) }
fixed = { PERCENT($ratio, minimumFractionDigits: 2, maximumFractionDigits: 2) }
whole = { PERCENT($ratio, maximumFractionDigits: 0) }
money = { CURRENCY($amount, currency: "USD") }
money-exact = { CURRENCY($amount, currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 4) }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', source, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  for (const [key, ratio, expected] of [
    ['plain', '0.1250', '12.50%'],
    ['plain', '0.125678', '12.5678%'],
    ['plain', '-0.0000', '-0.00%'],
    ['fixed', '-0.00004', '-0.00%'],
    ['fixed', '0.00004', '0.00%'],
    ['fixed', '-0.00005', '-0.01%'],
    ['whole', '-0.004', '-0%'],
    ['whole', '-0.005', '-1%'],
  ]) {
    assert.equal(t(key, { ratio }), expected, `${key}: ${ratio}`);
  }
  assert.equal(t('money', { amount: '12' }), '$12');
  assert.equal(t('money', { amount: '12.3456' }), '$12.3456');
  assert.equal(t('money', { amount: '9007199254740993.2500' }), '$9,007,199,254,740,993.2500');
  assert.equal(t('money-exact', { amount: '12.3456' }), '$12.3456');
  assert.equal(t('money-exact', { amount: '9007199254740993.2500' }), '$9,007,199,254,740,993.2500');
  assert.deepEqual(errors, []);
});

test('strict NUMBER and DATETIME failures are terminal even with a fallback catalog', async () => {
  const { createFluentBundle, createTranslator, FluentErrorCode } = await import('../dist/bundle.js');
  const primary = createFluentBundle('de', `
number = Prefix { NUMBER($n) } suffix
date = Prefix { DATETIME($n) } suffix
field = Field
    .label = Prefix { NUMBER($n) } suffix
`, { useIsolating: false });
  const fallback = createFluentBundle('en', `
number = Fallback { $n }
date = Fallback { $n }
field = Field
    .label = Fallback { $n }
missing = Missing only in fallback
`, { useIsolating: false });
  const errors = [];
  const t = createTranslator(primary, {
    fallbackBundle: fallback,
    onError: error => errors.push(error),
    getMessageFallback: () => 'terminal fallback',
  });
  for (const key of ['number', 'date', 'field.label']) {
    const before = errors.length;
    assert.equal(t(key, { n: 'invalid' }), 'terminal fallback', key);
    assert.equal(errors.length, before + 1);
    assert.equal(errors.at(-1).code, FluentErrorCode.FORMATTING_ERROR);
  }
  assert.equal(t('missing'), 'Missing only in fallback');
  assert.equal(t('number', { n: 1 }), 'Prefix 1 suffix');
  assert.equal(errors.length, 3);
});

test('NUMBER and DATETIME reject invalid explicit options without leaking partial text', async () => {
  const { createFluentBundle, createTranslator, FluentErrorCode } = await import('../dist/bundle.js');
  const source = `
number-unknown = Prefix { NUMBER($n, unknownOption: "x") } suffix
number-type = Prefix { NUMBER($n, maximumFractionDigits: "2") } suffix
number-arity = Prefix { NUMBER($n, $n) } suffix
date-unknown = Prefix { DATETIME($n, unknownOption: "x") } suffix
date-zone = Prefix { DATETIME($n, timeZone: "Invalid/Zone") } suffix
date-arity = Prefix { DATETIME($n, $n) } suffix
valid = { NUMBER($n) }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en', source, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'terminal fallback',
  });
  for (const key of ['number-unknown', 'number-type', 'number-arity', 'date-unknown', 'date-zone', 'date-arity']) {
    const before = errors.length;
    assert.equal(t(key, { n: 1 }), 'terminal fallback', key);
    assert.equal(errors.length, before + 1);
    assert.equal(errors.at(-1).code, FluentErrorCode.FORMATTING_ERROR);
  }
  assert.equal(t('valid', { n: 1 }), '1');
  assert.equal(errors.length, 6);
});

test('CURRENCY and PERCENT fail atomically on invalid domain input or options', async () => {
  const { createFluentBundle, createTranslator, FluentErrorCode } = await import('../dist/bundle.js');
  const source = `
money = Prefix { CURRENCY($n, currency: "USD") } suffix
percent = Prefix { PERCENT($n) } suffix
missing-code = { CURRENCY($n) }
lowercase-code = { CURRENCY($n, currency: "usd") }
bad-code = { CURRENCY($n, currency: "US1") }
unknown = { PERCENT($n, unknownOption: "x") }
wrong-type = { PERCENT($n, maximumFractionDigits: "2") }
conflict = { PERCENT($n, minimumFractionDigits: 3, maximumFractionDigits: 2) }
extra = { CURRENCY($n, $n, currency: "USD") }
bad-grouping = { PERCENT($n, useGrouping: "invalid") }
style = { PERCENT($n, style: "decimal") }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', source, { useIsolating: false }), {
    fallbackBundle: createFluentBundle('en', 'money = Other locale\npercent = Other locale'),
    onError: error => errors.push(error),
    getMessageFallback: () => 'terminal fallback',
  });
  const reject = (key, n) => {
    const previous = errors.length;
    assert.equal(t(key, { n }), 'terminal fallback', key);
    assert.equal(errors.length, previous + 1);
    assert.equal(errors.at(-1).code, FluentErrorCode.FORMATTING_ERROR);
  };
  for (const n of ['', ' ', ' 1', '1 ', '1\n', '1e2', '0x10', '+1', 'NaN', 'Infinity', '1,000', '١٢', '1.', '9'.repeat(257), NaN, Infinity, -Infinity, 2 ** 53]) {
    reject('money', n);
    reject('percent', n);
  }
  for (const key of ['missing-code', 'lowercase-code', 'bad-code', 'unknown', 'wrong-type', 'conflict', 'extra', 'bad-grouping', 'style']) {
    reject(key, '0.25');
  }
  assert.equal(t('money', { n: '12.50' }), 'Prefix $12.50 suffix');
  assert.equal(t('percent', { n: '0.25' }), 'Prefix 25% suffix');
});

test('dimension precision preserves authored scale, clamps only explicit maxima and bounds Intl capacity', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
money = { CURRENCY($n, currency: "USD") }
money-floor = { CURRENCY($n, currency: "USD", minimumFractionDigits: 2) }
money-max = { CURRENCY($n, currency: "USD", maximumFractionDigits: 2) }
percent = { PERCENT($n) }
percent-floor = { PERCENT($n, minimumFractionDigits: 2) }
percent-max = { PERCENT($n, maximumFractionDigits: 3) }
percent-literal = { PERCENT(0.1250) }
percent-nested = { PERCENT(NUMBER($n, minimumFractionDigits: 4)) }
`;
  for (const disableCache of [false, true]) {
    const errors = [];
    const t = createTranslator(createFluentBundle('en-US', source, { disableCache, useIsolating: false }), {
      onError: error => errors.push(error),
      getMessageFallback: () => 'fallback',
    });
    for (const [key, n, expected] of [
      ['money', '12.3400', '$12.3400'],
      ['money', '12', '$12'],
      ['money-floor', '12.3456', '$12.3456'],
      ['money-floor', '12', '$12.00'],
      ['money-max', '12.3456', '$12.35'],
      ['money-max', '12.3', '$12.3'],
      ['percent', '0.1250', '12.50%'],
      ['percent-floor', '0.125678', '12.5678%'],
      ['percent-max', '0.12000', '12.000%'],
      ['percent-max', '0.1250', '12.50%'],
      ['percent-max', '0.125678', '12.568%'],
      ['percent-literal', 0, '12.50%'],
      ['percent-nested', 0.125, '12.50%'],
      ['money', '0.' + '0'.repeat(99) + '1', '$0.' + '0'.repeat(99) + '1'],
      ['percent', '0.' + '0'.repeat(101) + '1', '0.' + '0'.repeat(99) + '1%'],
    ]) {
      assert.equal(t(key, { n }), expected, key);
    }
    assert.deepEqual(errors, []);
    assert.equal(t('money', { n: '0.' + '0'.repeat(100) + '1' }), 'fallback');
    assert.equal(t('percent', { n: '0.' + '0'.repeat(102) + '1' }), 'fallback');
    assert.equal(errors.length, 2);
    assert.equal(t('money-max', { n: '0.' + '0'.repeat(100) + '1' }), '$0.00');
  }
});

test('DATETIME defaults do not become explicit inherited styles, and NUMBER rejects dates', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
default = { DATETIME($n) }
nested-time = { DATETIME(DATETIME($n), timeStyle: "medium", hourCycle: "h23") }
nested-date = { DATETIME(DATETIME($n), dateStyle: "long") }
explicit-both = { DATETIME(DATETIME($n, dateStyle: "long"), timeStyle: "medium", hourCycle: "h23") }
number-date = { NUMBER(DATETIME($n)) }
number-currency-option = { NUMBER($n, currencyDisplay: "symbol") }
number-unit-option = { NUMBER($n, unitDisplay: "short") }
date-number = { DATETIME(NUMBER($n)) }
`;
  const errors = [];
  const t = createTranslator(createFluentBundle('en-GB', source, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  const n = 0;
  assert.equal(t('default', { n }), '1 Jan 1970');
  assert.equal(t('nested-time', { n }), '00:00:00');
  assert.equal(t('nested-date', { n }), '1 January 1970');
  assert.equal(t('explicit-both', { n }), new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long', timeStyle: 'medium', hourCycle: 'h23', timeZone: 'UTC',
  }).format(new Date(n)));
  assert.equal(t('date-number', { n }), '1 Jan 1970');
  assert.deepEqual(errors, []);
  for (const key of ['number-date', 'number-currency-option', 'number-unit-option']) {
    assert.equal(t(key, { n }), 'fallback');
  }
  assert.equal(errors.length, 3);
  assert.equal(t('nested-date', { n: '2025-01-15' }), '15 January 2025');
});

test('PERCENT shares the safe numeric input boundary with Rust without limiting exact scaled output', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', 'value = { PERCENT($n) }', {
    useIsolating: false,
  }), { onError: error => errors.push(error), getMessageFallback: () => 'fallback' });
  assert.equal(t('value', { n: Number.MAX_SAFE_INTEGER }), '900,719,925,474,099,100%');
  assert.equal(t('value', { n: '9007199254740992' }), '900,719,925,474,099,200%');
  assert.equal(t('value', { n: '-9007199254740992' }), '-900,719,925,474,099,200%');
  for (const n of [2 ** 53, -(2 ** 53), 1e-20]) {
    assert.equal(t('value', { n }), 'fallback');
  }
  assert.equal(errors.length, 3);
});

test('typed numeric operands reject unsupported metadata before formatting', async () => {
  const { FluentNumber } = await import('@fluent/bundle');
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', `
number = { NUMBER($n) }
percent = { PERCENT($n) }
money = { CURRENCY($n, currency: "USD") }
nested = { PERCENT(NUMBER($n, minimumFractionDigits: 4)) }
`, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  for (const opts of [
    { style: 'currency', currency: 'USD' },
    { currency: 'USD' },
    { notation: 'compact' },
    { type: 'invalid' },
    { useGrouping: 'invalid' },
    { minimumIntegerDigits: 22 },
    { minimumFractionDigits: 20 },
  ]) {
    for (const key of ['number', 'percent', 'money']) {
      assert.equal(t(key, { n: new FluentNumber(0.125, opts) }), 'fallback', key);
    }
  }
  for (const opts of [{ maximumFractionDigits: 2 }, { minimumSignificantDigits: 3 }]) {
    for (const key of ['percent', 'money']) {
      assert.equal(t(key, { n: new FluentNumber(0.125, opts) }), 'fallback', key);
    }
  }
  assert.equal(errors.length, 25);
  assert.equal(t('percent', { n: new FluentNumber(0.125, { minimumFractionDigits: 4 }) }), '12.50%');
  assert.equal(t('nested', { n: 0.125 }), '12.50%');
});

test('rounded cardinal categories agree across Russian and Arabic shared vectors', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
rounded = { NUMBER($n, maximumFractionDigits: 0) ->
    [zero] zero
    [one] one
    [two] two
    [few] few
    [many] many
   *[other] other
}
scaled = { NUMBER($n, minimumFractionDigits: 2) ->
    [zero] zero
    [one] one
    [two] two
    [few] few
    [many] many
   *[other] other
}
`;
  for (const [locale, key, n, expected] of [
    ['ru', 'rounded', 1.49, 'one'],
    ['ru', 'rounded', 1.5, 'few'],
    ['ru', 'rounded', 4.5, 'many'],
    ['ru', 'rounded', -21.4, 'one'],
    ['ru', 'scaled', 1, 'other'],
    ['ar', 'rounded', 0.49, 'zero'],
    ['ar', 'rounded', 1.5, 'two'],
    ['ar', 'rounded', 2.5, 'few'],
    ['ar', 'rounded', 10.5, 'many'],
    ['ar', 'scaled', 1.25, 'other'],
  ]) {
    const t = createTranslator(createFluentBundle(locale, source));
    assert.equal(t(key, { n }), expected, locale + ' ' + key + ' ' + n);
  }
});

test('DATETIME honors shared explicit calendars and numbering systems without cache contamination', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
gregory = { DATETIME($date, dateStyle: "long", calendar: "gregory", numberingSystem: "latn") }
buddhist = { DATETIME($date, dateStyle: "long", calendar: "buddhist", numberingSystem: "latn") }
japanese = { DATETIME($date, dateStyle: "long", calendar: "japanese", numberingSystem: "latn") }
islamic = { DATETIME($date, dateStyle: "long", calendar: "islamic-civil", numberingSystem: "latn") }
latin = { DATETIME($date, timeStyle: "short", hourCycle: "h23", numberingSystem: "latn") }
arabic = { DATETIME($date, timeStyle: "short", hourCycle: "h23", numberingSystem: "arab") }
extended = { DATETIME($date, timeStyle: "short", hourCycle: "h23", numberingSystem: "arabext") }
devanagari = { DATETIME($date, timeStyle: "short", hourCycle: "h23", numberingSystem: "deva") }
nested = { DATETIME(DATETIME($date, dateStyle: "long", calendar: "buddhist", numberingSystem: "arab"), calendar: "gregory", numberingSystem: "latn") }
`;
  const instant = '2025-01-15T16:09:00Z';
  for (const locale of ['en-US', 'en-US-u-ca-buddhist-hc-h12-nu-arab']) {
    const errors = [];
    const t = createTranslator(createFluentBundle(locale, source, { useIsolating: false }), {
      onError: error => errors.push(error),
      getMessageFallback: () => 'fallback',
    });
    for (const [key, calendar, year] of [
      ['gregory', 'gregory', '2025'],
      ['buddhist', 'buddhist', '2568'],
      ['japanese', 'japanese', '7'],
      ['islamic', 'islamic-civil', '1446'],
      ['nested', 'gregory', '2025'],
    ]) {
      const actual = t(key, { date: instant });
      assert.equal(actual, new Intl.DateTimeFormat(locale, {
        dateStyle: 'long', calendar, numberingSystem: 'latn', timeZone: 'UTC',
      }).format(new Date(instant)));
      assert.ok(actual.includes(year), key);
    }
    for (const [key, expected] of [
      ['latin', '16:09'], ['arabic', '١٦:٠٩'], ['extended', '۱۶:۰۹'], ['devanagari', '१६:०९'],
    ]) {
      assert.equal(t(key, { date: instant }), expected, key);
    }
    assert.equal(t('gregory', { date: instant }), t('nested', { date: instant }));
    assert.deepEqual(errors, []);
  }
});

test('DATETIME inherited date components suppress the implicit medium style', async () => {
  const { FluentDateTime } = await import('@fluent/bundle');
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const date = new Date('2025-01-15T16:09:00Z');
  const errors = [];
  const t = createTranslator(createFluentBundle(
    'en-US',
    'value = { DATETIME($date) }',
    { useIsolating: false, timeZone: 'UTC' }
  ), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  for (const options of [
    { weekday: 'long' },
    { era: 'short' },
    { year: 'numeric' },
    { month: 'long' },
    { day: '2-digit' },
  ]) {
    const expected = new Intl.DateTimeFormat('en-US', {
      ...options,
      timeZone: 'UTC',
    }).format(date);
    assert.equal(t('value', { date: new FluentDateTime(date, options) }), expected,
      JSON.stringify(options));
  }
  assert.deepEqual(errors, []);
});

test('DATETIME validates wrapped object inputs before returning a nested Fluent value', async () => {
  const { FluentDateTime } = await import('@fluent/bundle');
  const { createDefaultFunctions } = await import('../dist/functions.js');
  const { DATETIME } = createDefaultFunctions('en-US', 'UTC');
  const temporalLike = { valueOf() { return this; } };
  const nested = DATETIME([new FluentDateTime(temporalLike)], {});
  assert.ok(nested instanceof FluentDateTime);
  assert.throws(
    () => DATETIME([temporalLike], {}),
    /Invalid DATETIME argument/
  );
  assert.throws(
    () => DATETIME([new FluentDateTime(temporalLike, { calendar: 'foobar' })], {}),
    /Unsupported DATETIME formatting preference/
  );
});

test('CURRENCY rejects Fluent numeric metadata that requests a non-decimal source style', async () => {
  const { FluentNumber } = await import('@fluent/bundle');
  const { createDefaultFunctions } = await import('../dist/functions.js');
  const { CURRENCY } = createDefaultFunctions('en-US');
  assert.throws(
    () => CURRENCY([new FluentNumber(12.5, { style: 'currency' })], { currency: 'USD' }),
    /Numeric operand requires decimal style/
  );
});

test('DATETIME rejects unknown inherited and non-string formatting options', async () => {
  const { FluentDateTime } = await import('@fluent/bundle');
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const date = new Date('2025-01-15T16:09:00Z');
  const errors = [];
  const t = createTranslator(createFluentBundle('en-US', `
value = { DATETIME($date, dateStyle: "long") }
bad = { DATETIME($date, year: 2025) }
`, { useIsolating: false }), {
    onError: error => errors.push(error),
    getMessageFallback: () => 'fallback',
  });
  for (const opts of [
    { unknownOption: 'x' }, { calendar: 123 }, { numberingSystem: true }, { weekday: 1 },
  ]) {
    assert.equal(t('value', { date: new FluentDateTime(date, opts) }), 'fallback');
  }
  assert.equal(t('bad', { date }), 'fallback');
  assert.equal(errors.length, 5);
  assert.equal(t('value', { date: new FluentDateTime(date, { calendar: 'buddhist' }) }),
    new Intl.DateTimeFormat('en-US', { calendar: 'buddhist', dateStyle: 'long', timeZone: 'UTC' }).format(date));
});

test('NUMBER dimension styles share direct display formatting and exact scale', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
money = { NUMBER($n, style: "currency", currency: "USD") }
money-direct = { CURRENCY($n, currency: "USD") }
ratio = { NUMBER($n, style: "percent", maximumFractionDigits: 2) }
ratio-direct = { PERCENT($n, maximumFractionDigits: 2) }
nested = { NUMBER(NUMBER($n, minimumFractionDigits: 4), style: "percent") }
decimal = { NUMBER($n, style: "decimal") }
`;
  for (const locale of ['en-US', 'de-DE']) {
    const errors = [];
    const t = createTranslator(createFluentBundle(locale, source, { useIsolating: false }), {
      onError: error => errors.push(error),
      getMessageFallback: () => 'fallback',
    });
    for (const n of ['9007199254740993.2500', '-12.3400', '00012.3400']) {
      assert.equal(t('money', { n }), t('money-direct', { n }));
    }
    for (const n of ['0.12505', '-0.12505', '-0.00004', '0.99995', 0.125]) {
      assert.equal(t('ratio', { n }), t('ratio-direct', { n }));
    }
    assert.equal(t('nested', { n: 0.125 }), t('ratio-direct', { n: '0.1250' }));
    assert.equal(t('decimal', { n: 1.25 }), new Intl.NumberFormat(locale).format(1.25));
    assert.deepEqual(errors, []);
  }
  const t = createTranslator(createFluentBundle('en-US', source, { useIsolating: false }));
  assert.equal(t('money', { n: '9007199254740993.2500' }), '$9,007,199,254,740,993.2500');
  assert.equal(t('ratio', { n: '-0.12505' }), '-12.51%');
});


test('explicit Fluent time components and fractional seconds match portable Rust vectors', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
minutes = { DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23") }
seconds = { DATETIME($date, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23") }
one = { DATETIME($date, hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 1, hourCycle: "h23") }
two = { DATETIME($date, hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 2, hourCycle: "h23") }
three = { DATETIME($date, hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hourCycle: "h23") }
nested = { DATETIME(DATETIME($date, hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 1, hourCycle: "h23", timeZone: "Asia/Tokyo"), fractionalSecondDigits: 3, timeZone: "UTC") }
bad-zero = { DATETIME($date, hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 0) }
bad-four = { DATETIME($date, hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 4) }
bad-string = { DATETIME($date, hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: "2") }
bad-fraction = { DATETIME($date, hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 1.5) }
bad-style = { DATETIME($date, hour: "2-digit", minute: "2-digit", timeStyle: "short") }
`;
  const args = { date: '2025-01-15T09:04:05.987654321Z' };
  for (const disableCache of [false, true]) {
    const t = createTranslator(createFluentBundle('en-GB', source, { disableCache }), {
      onError: () => {},
      getMessageFallback: () => 'fallback',
    });
    for (const [key, expected] of [
      ['minutes', '09:04'],
      ['seconds', '09:04:05'],
      ['one', '09:04:05.9'],
      ['two', '09:04:05.98'],
      ['three', '09:04:05.987'],
      ['nested', '09:04:05.987'],
    ]) {
      assert.equal(t(key, args).replace(/[\u2068\u2069]/g, ''), expected, key);
    }
    for (const key of ['bad-zero', 'bad-four', 'bad-string', 'bad-fraction', 'bad-style']) {
      assert.equal(t(key, args), 'fallback', key);
    }
    assert.equal(t('three', { date: '2025-01-15' }), 'fallback');
  }
});


test('explicit Fluent date components match portable Rust vectors', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
year = { DATETIME($date, year: "numeric", calendar: "gregory") }
month = { DATETIME($date, month: "long", calendar: "gregory") }
short-month = { DATETIME($date, month: "short", calendar: "gregory") }
day = { DATETIME($date, day: "numeric", calendar: "gregory") }
weekday = { DATETIME($date, weekday: "long", calendar: "gregory") }
month-day = { DATETIME($date, month: "long", day: "numeric", calendar: "gregory") }
year-month = { DATETIME($date, year: "numeric", month: "long", calendar: "gregory") }
date = { DATETIME($date, year: "numeric", month: "long", day: "numeric", calendar: "gregory") }
full-date = { DATETIME($date, year: "numeric", month: "long", day: "numeric", weekday: "long", calendar: "gregory") }
era = { DATETIME($date, year: "numeric", era: "short", calendar: "gregory") }
nested = { DATETIME(DATETIME($date, year: "numeric", month: "short", calendar: "gregory"), month: "long") }
rollover = { DATETIME($instant, year: "numeric", month: "long", day: "numeric", calendar: "gregory", timeZone: "Asia/Tokyo") }
invalid-year = { DATETIME($date, year: "invalid") }
invalid-month = { DATETIME($date, month: "invalid") }
invalid-day = { DATETIME($date, day: "invalid") }
invalid-weekday = { DATETIME($date, weekday: "invalid") }
invalid-era = { DATETIME($date, year: "numeric", era: "invalid") }
invalid-style = { DATETIME($date, month: "long", dateStyle: "long") }
zoned-civil = { DATETIME($date, month: "long", timeZone: "UTC") }
`;
  const args = { date: '2025-01-15', instant: '2025-01-15T23:30:00Z' };
  for (const disableCache of [false, true]) {
    const t = createTranslator(createFluentBundle('en-US', source, { disableCache }), {
      onError: () => {},
      getMessageFallback: () => 'fallback',
    });
    for (const [key, expected] of [
      ['year', '2025'],
      ['month', 'January'],
      ['short-month', 'Jan'],
      ['day', '15'],
      ['weekday', 'Wednesday'],
      ['month-day', 'January 15'],
      ['year-month', 'January 2025'],
      ['date', 'January 15, 2025'],
      ['full-date', 'Wednesday, January 15, 2025'],
      ['era', '2025 AD'],
      ['nested', 'January 2025'],
      ['rollover', 'January 16, 2025'],
    ]) {
      assert.equal(t(key, args).replace(/[\u2068\u2069]/g, ''), expected, key);
    }
    for (const key of ['invalid-year', 'invalid-month', 'invalid-day', 'invalid-weekday', 'invalid-era', 'invalid-style', 'zoned-civil']) {
      assert.equal(t(key, args), 'fallback', key);
    }
  }
});


test('Fluent localized zone offsets preserve instants across DST and nesting', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
short = { DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/New_York", timeZoneName: "shortOffset") }
long = { DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/New_York", timeZoneName: "longOffset") }
india = { DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata", timeZoneName: "longOffset") }
utc = { DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "shortOffset") }
nested = { DATETIME(DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/New_York", timeZoneName: "shortOffset"), timeZone: "Asia/Kolkata", timeZoneName: "longOffset") }
nested-civil = { DATETIME(DATETIME($date, hour: "2-digit", minute: "2-digit"), timeZoneName: "longOffset") }
invalid = { DATETIME($date, hour: "2-digit", minute: "2-digit", timeZoneName: "invalid") }
`;
  for (const disableCache of [false, true]) {
    const t = createTranslator(createFluentBundle('en-US', source, { disableCache }), {
      onError: () => {},
      getMessageFallback: () => 'fallback',
    });
    for (const [key, date, expected] of [
      ['short', '2025-03-09T06:59:00Z', '01:59 GMT-5'],
      ['short', '2025-03-09T07:00:00Z', '03:00 GMT-4'],
      ['long', '2025-11-02T01:30:00-04:00', '01:30 GMT-04:00'],
      ['long', '2025-11-02T01:30:00-05:00', '01:30 GMT-05:00'],
      ['india', '2025-01-15T04:00:00Z', '09:30 GMT+05:30'],
      ['nested', '2025-01-15T04:00:00Z', '09:30 GMT+05:30'],
      // ICU/CLDR versions differ on the localized zero-offset name.
      // Compare the wrapper against the active native formatter for this case.
      ['utc', '2025-01-15T04:00:00Z', new Intl.DateTimeFormat('en-US', {
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        timeZone: 'UTC', timeZoneName: 'shortOffset',
      }).format(new Date('2025-01-15T04:00:00Z'))
        .replace(/[\u00a0\u202f]/g, ' ').replace(/\u2212/g, '-')],
    ]) {
      const actual = t(key, { date }).replace(/[\u2068\u2069]/g, '')
        .replace(/[\u00a0\u202f]/g, ' ').replace(/\u2212/g, '-');
      assert.equal(actual, expected, key);
    }
    for (const date of ['2025-01-15', '2025-01-15T04:00:00']) {
      assert.equal(t('utc', { date }), 'fallback');
      assert.equal(t('nested-civil', { date }), 'fallback');
    }
    assert.equal(t('invalid', { date: '2025-01-15T04:00:00Z' }), 'fallback');
  }
});


test('Fluent specific and generic zone names match portable Rust vectors', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
short = { DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/New_York", timeZoneName: "short") }
long = { DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/New_York", timeZoneName: "long") }
short-generic = { DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/New_York", timeZoneName: "shortGeneric") }
long-generic = { DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/New_York", timeZoneName: "longGeneric") }
nested = { DATETIME(DATETIME($date, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/New_York", timeZoneName: "short"), timeZone: "America/Los_Angeles", timeZoneName: "long") }
`;
  for (const disableCache of [false, true]) {
    const t = createTranslator(createFluentBundle('en-US', source, { disableCache }), {
      onError: () => {},
      getMessageFallback: () => 'fallback',
    });
    for (const [key, date, expected] of [
      ['short', '2025-01-15T12:00:00Z', '07:00 EST'],
      ['short', '2025-07-15T12:00:00Z', '08:00 EDT'],
      ['long', '2025-01-15T12:00:00Z', '07:00 Eastern Standard Time'],
      ['long', '2025-07-15T12:00:00Z', '08:00 Eastern Daylight Time'],
      ['short-generic', '2025-01-15T12:00:00Z', '07:00 ET'],
      ['long-generic', '2025-07-15T12:00:00Z', '08:00 Eastern Time'],
      ['short', '2025-11-02T01:30:00-04:00', '01:30 EDT'],
      ['short', '2025-11-02T01:30:00-05:00', '01:30 EST'],
      ['nested', '2025-07-15T12:00:00Z', '05:00 Pacific Daylight Time'],
    ]) {
      const actual = t(key, { date }).replace(/[\u2068\u2069]/g, '')
        .replace(/[\u00a0\u202f]/g, ' ');
      assert.equal(actual, expected, key);
    }
  }
});


test('Fluent currency symbol widths and localized names preserve exact decimal scale', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
symbol = { CURRENCY($amount, currency: "CAD", currencyDisplay: "symbol") }
narrow = { CURRENCY($amount, currency: "CAD", currencyDisplay: "narrowSymbol") }
name = { CURRENCY($amount, currency: "USD", currencyDisplay: "name") }
alias = { NUMBER($amount, style: "currency", currency: "USD", currencyDisplay: "name") }
code = { CURRENCY($amount, currency: "CAD", currencyDisplay: "code") }
invalid = { CURRENCY($amount, currency: "CAD", currencyDisplay: "invalid") }
`;
  for (const disableCache of [false, true]) {
    const t = createTranslator(createFluentBundle('en-US', source, { disableCache, useIsolating: false }), {
      onError: () => {},
      getMessageFallback: () => 'fallback',
    });
    for (const [key, amount, expected] of [
      ['symbol', '12.3400', 'CA$12.3400'],
      ['narrow', '12.3400', '$12.3400'],
      ['name', '1', '1 US dollar'],
      ['name', '2.00', '2.00 US dollars'],
      ['alias', '9007199254740993.2500', '9,007,199,254,740,993.2500 US dollars'],
      ['code', '12.3400', 'CAD 12.3400'],
    ]) {
      assert.equal(t(key, { amount }).replace(/[\u00a0\u202f]/g, ' '), expected, key);
    }
    assert.equal(t('invalid', { amount: '12.3400' }), 'fallback');
  }
});


test('dimension sign display and percent grouping preserve exact scale and cache isolation', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
auto = { PERCENT($n, maximumFractionDigits: 2, signDisplay: "auto") }
always = { PERCENT($n, maximumFractionDigits: 2, signDisplay: "always") }
never = { PERCENT($n, maximumFractionDigits: 2, signDisplay: "never") }
except-zero = { PERCENT($n, maximumFractionDigits: 2, signDisplay: "exceptZero") }
negative = { PERCENT($n, maximumFractionDigits: 2, signDisplay: "negative") }
ungrouped = { NUMBER($n, style: "percent", useGrouping: 0) }
grouped = { PERCENT($n, useGrouping: "true") }
money-always = { CURRENCY($n, currency: "USD", signDisplay: "always") }
money-never = { NUMBER($n, style: "currency", currency: "USD", signDisplay: "never") }
money-negative = { CURRENCY($n, currency: "USD", signDisplay: "negative") }
invalid = { PERCENT($n, signDisplay: "invalid") }
invalid-currency-grouping = { CURRENCY($n, currency: "USD", useGrouping: 0) }
`;
  for (const disableCache of [false, true]) {
    const t = createTranslator(createFluentBundle('en-US', source, { disableCache, useIsolating: false }), {
      onError: () => {},
      getMessageFallback: () => 'fallback',
    });
    for (const [key, n, expected] of [
      ['auto', '-0.00001', '-0.00%'],
      ['always', '0.1250', '+12.50%'],
      ['always', '-0.00001', '-0.00%'],
      ['never', '-0.1250', '12.50%'],
      ['except-zero', '-0.00001', '0.00%'],
      ['except-zero', '0.1250', '+12.50%'],
      ['negative', '-0.00001', '0.00%'],
      ['negative', '-0.1250', '-12.50%'],
      ['ungrouped', '12345.1250', '1234512.50%'],
      ['grouped', '12345.1250', '1,234,512.50%'],
      ['money-always', '12.3400', '+$12.3400'],
      ['money-never', '-12.3400', '$12.3400'],
      ['money-negative', '-0.00', '$0.00'],
    ]) {
      assert.equal(t(key, { n }), expected, key);
    }
    assert.equal(t('invalid', { n: '0.1250' }), 'fallback');
    assert.equal(t('invalid-currency-grouping', { n: '1234.00' }), 'fallback');
  }
});


test('UNIT and NUMBER unit aliases preserve exact decimal scale and localized widths', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
long = { UNIT($n, unit: "meter", unitDisplay: "long") }
short = { UNIT($n, unit: "meter", unitDisplay: "short") }
narrow = { UNIT($n, unit: "meter", unitDisplay: "narrow") }
alias = { NUMBER($n, style: "unit", unit: "meter", unitDisplay: "long") }
signed = { UNIT($n, unit: "meter", signDisplay: "always") }
missing = { UNIT($n) }
invalid = { UNIT($n, unit: "unknown") }
bad-width = { UNIT($n, unit: "meter", unitDisplay: "invalid") }
rounding = { UNIT($n, unit: "meter", maximumFractionDigits: 2) }
`;
  for (const disableCache of [false, true]) {
    const t = createTranslator(createFluentBundle('en-US', source, { disableCache, useIsolating: false }), {
      onError: () => {},
      getMessageFallback: () => 'fallback',
    });
    for (const [key, n, expected] of [
      ['long', '1', '1 meter'],
      ['long', '2.00', '2.00 meters'],
      ['short', '12345.6700', '12,345.6700 m'],
      ['narrow', '2', '2m'],
      ['alias', '9007199254740993.2500', '9,007,199,254,740,993.2500 meters'],
      ['signed', '2.00', '+2.00 m'],
      ['long', 2, '2 meters'],
    ]) {
      assert.equal(t(key, { n }), expected, key);
    }
    for (const key of ['missing', 'invalid', 'bad-width', 'rounding']) {
      assert.equal(t(key, { n: '2.00' }), 'fallback', key);
    }
  }
});


test('RELATIVETIME matches portable Rust numeric modes, widths and precision', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
auto = { RELATIVETIME($n, unit: "day", numeric: "auto") }
always = { RELATIVETIME($n, unit: "day") }
short = { RELATIVETIME($n, unit: "hour", style: "short") }
narrow = { RELATIVETIME($n, unit: "hour", style: "narrow") }
quarter = { RELATIVETIME($n, unit: "quarter") }
literal = { RELATIVETIME(-1.00, unit: "day", numeric: "auto") }
missing = { RELATIVETIME($n) }
bad-unit = { RELATIVETIME($n, unit: "meter") }
bad-style = { RELATIVETIME($n, unit: "day", style: "invalid") }
bad-numeric = { RELATIVETIME($n, unit: "day", numeric: "invalid") }
`;
  for (const disableCache of [false, true]) {
    const t = createTranslator(createFluentBundle('en-US', source, { disableCache, useIsolating: false }), {
      onError: () => {},
      getMessageFallback: () => 'fallback',
    });
    for (const [key, n, expected] of [
      ['auto', -1, 'yesterday'],
      ['auto', 0, 'today'],
      ['auto', 1, 'tomorrow'],
      ['always', 1, 'in 1 day'],
      ['always', -3, '3 days ago'],
      ['always', 1.5, 'in 1.5 days'],
      ['always', -0, '0 days ago'],
      ['short', 2, 'in 2 hr.'],
      ['narrow', -2, '2h ago'],
      ['quarter', 2, 'in 2 quarters'],
      ['literal', 0, 'yesterday'],
    ]) {
      assert.equal(t(key, { n }), expected, key);
    }
    for (const key of ['missing', 'bad-unit', 'bad-style', 'bad-numeric']) {
      assert.equal(t(key, { n: 1 }), 'fallback', key);
    }
    for (const n of ['1', 0.0001, Number.MAX_SAFE_INTEGER + 1]) {
      assert.equal(t('always', { n }), 'fallback');
    }
  }
});


test('LIST matches portable Rust localized list types and widths', async () => {
  const { createFluentBundle, createTranslator } = await import('../dist/bundle.js');
  const source = `
empty = { LIST() }
single = { LIST($a) }
and = { LIST($a, $b, $c) }
or = { LIST($a, $b, type: "disjunction") }
unit = { LIST($a, $b, type: "unit", style: "short") }
short = { LIST($a, $b, style: "short") }
narrow = { LIST($a, $b, style: "narrow") }
bad-type = { LIST($a, type: "invalid") }
bad-style = { LIST($a, style: "invalid") }
`;
  for (const disableCache of [false, true]) {
    const t = createTranslator(createFluentBundle('en-US', source, { disableCache, useIsolating: false }), {
      onError: () => {},
      getMessageFallback: () => 'fallback',
    });
    for (const [key, expected] of [
      ['empty', ''],
      ['single', 'A'],
      ['and', 'A, B, and C'],
      ['or', 'A or B'],
      ['unit', 'A, B'],
      ['short', 'A & B'],
      ['narrow', 'A, B'],
    ]) {
      assert.equal(t(key, { a: 'A', b: 'B', c: 'C' }), expected, key);
    }
    for (const key of ['bad-type', 'bad-style']) {
      assert.equal(t(key, { a: 'A' }), 'fallback');
    }
    assert.equal(t('single', { a: 1 }), 'fallback');
    assert.equal(t('single', { a: 'é'.repeat(8193) }), 'fallback');
    const es = createTranslator(createFluentBundle('es', source, { disableCache, useIsolating: false }));
    assert.equal(es('short', { a: 'España', b: 'Italia' }), 'España e Italia');
  }
});

test('dateTime refuses unreadable options and invalid preference values without poisoning valid calls', () => {
  const formatter = createFormatter({ locale: 'en-US', timeZone: 'UTC' });
  const instant = new Date('2026-01-02T16:04:05.123Z');
  const unreadable = { get timeZone() { throw new Error('unreadable zone'); } };
  assert.equal(formatter.dateTime(instant, unreadable), instant.toISOString());
  for (const options of [
    { calendar: 42 },
    { numberingSystem: 'x'.repeat(65) },
    { hourCycle: null },
  ]) {
    assert.equal(formatter.dateTime(instant, options), instant.toISOString());
  }
  const valid = { year: 'numeric', timeZone: 'UTC' };
  assert.equal(formatter.dateTime(instant, valid), new Intl.DateTimeFormat('en-US', valid).format(instant));
});

test('list fallback handles uncoercible items without throwing or retaining failed input', () => {
  const formatter = createFormatter('en-US');
  const item = Object.create(null);
  assert.equal(formatter.list(['first', item, 'last']), '');
  assert.equal(formatter.list(['first', item], { type: 'invalid' }), '');
  assert.equal(formatter.list(['first', 'last']), new Intl.ListFormat('en-US').format(['first', 'last']));
});

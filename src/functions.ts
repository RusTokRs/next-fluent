import type { FluentFunction, FluentValue } from '@fluent/bundle';
import { LRUCache } from './lru';

/**
 * Unwraps FluentType wrapper to extract raw underlying value.
 */
export function unwrapFluentValue(val: unknown): unknown {
  if (typeof val !== 'object' || val === null) return val;
  try {
    const valueOf: unknown = Reflect.get(val, 'valueOf');
    if (typeof valueOf !== 'function' || valueOf === Object.prototype.valueOf) return val;
    return Reflect.apply(valueOf, val, []);
  } catch {
    return val;
  }
}

function formatFallbackValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Date) return value.toString();
  return '';
}

const numberFormatCache = new LRUCache<Intl.NumberFormat>(200);

/**
 * Argument sets `Intl` refused, already reported.
 *
 * A Fluent function runs inside `formatPattern`, where the pattern's own error
 * channel only sees what Fluent itself rejects — a function that catches its
 * own `Intl` failure reports nothing at all. `CURRENCY($price, currencyDisplay:
 * "nope")` therefore rendered `12.5 USD` in complete silence: a number that
 * looks deliberate, produced by a configuration that was never applied. The
 * formatter reports the same class of failure for `number` and `dateTime`, and
 * this is the FTL-side half of that contract.
 */
const refusedNumberFormats = new Set<string>();
const MAX_REFUSED_REPORTS = 200;

function warnRefusedFormat(
  name: string,
  locale: string,
  named: Record<string, FluentValue>,
  fallback: string
): void {
  const key = `${name}::${locale}::${Object.entries(named)
    .map(([k, v]) => `${k}=${formatFallbackValue(unwrapFluentValue(v))}`)
    .sort()
    .join(',')}`;
  if (refusedNumberFormats.has(key)) return;
  if (refusedNumberFormats.size >= MAX_REFUSED_REPORTS) refusedNumberFormats.clear();
  refusedNumberFormats.add(key);
  console.warn(
    `[next-fluent] Intl refused the options of ${name}() for "${locale}" ` +
      `(${key.split('::').slice(2).join('::')}); the value was rendered as ${JSON.stringify(fallback)}.`
  );
}

export function clearFunctionsCache(): void {
  numberFormatCache.clear();
  refusedNumberFormats.clear();
}

function getCachedNumberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const cacheKey = JSON.stringify([
    locale, options.style, options.currency, options.currencyDisplay,
    options.minimumFractionDigits === undefined ? undefined : String(options.minimumFractionDigits),
    options.maximumFractionDigits === undefined ? undefined : String(options.maximumFractionDigits),
  ]);
  let nf = numberFormatCache.get(cacheKey);
  if (!nf) {
    // Internal options are own data; do not let unrelated prototype properties
    // affect a cached formatter whose key cannot represent them.
    nf = new Intl.NumberFormat(locale, Object.assign(Object.create(null) as Intl.NumberFormatOptions, options));
    numberFormatCache.set(cacheKey, nf);
  }
  return nf;
}

// FluentNumber can carry exact integer strings from bigint translation
// arguments. Do not round those back through binary64 in display helpers.
// Preserve the existing coercion for other legacy CURRENCY/PERCENT inputs.
function displayNumber(raw: unknown): number | bigint | string {
  if (typeof raw === 'bigint') return raw;
  // Intl.NumberFormat in supported Node/Next runtimes accepts exact decimal
  // strings. Keep the bounded business-decimal input out of binary64.
  if (typeof raw === 'string' && raw.length <= 256 && /^-?\d+\.\d+$/.test(raw)) {
    return raw;
  }
  let number: number;
  try {
    number = typeof raw === 'number' ? raw : Number(raw);
  } catch {
    return Number.NaN;
  }
  if (typeof raw === 'string' &&
      /^[+-]?\d+$/.test(raw) && !Number.isSafeInteger(number)) {
    try {
      return BigInt(raw);
    } catch {
      return number;
    }
  }
  return number;
}

// Intl's type declarations can lag its exact decimal-string input support.
function formatDisplayNumber(formatter: Intl.NumberFormat, value: number | bigint | string): string {
  return formatter.format(value as number | bigint);
}

function percentFallback(value: number | bigint | string): string {
  if (typeof value !== 'string') {
    return `${typeof value === 'bigint' ? value * 100n : value * 100}%`;
  }
  const negative = value.startsWith('-');
  const [integer, fraction] = (negative ? value.slice(1) : value).split('.');
  const digits = integer + fraction.padEnd(2, '0');
  const point = integer.length + 2;
  const whole = digits.slice(0, point).replace(/^0+(?=\d)/, '');
  const rest = digits.slice(point);
  return `${negative ? '-' : ''}${whole}${rest ? '.' + rest : ''}%`;
}

/**
 * Creates standard built-in Intl formatter functions for FluentBundle.
 */
export function createDefaultFunctions(locale: string): Record<string, FluentFunction> {
  return {
    CURRENCY: (positional, named) => {
      const rawVal = unwrapFluentValue(positional[0]);
      const num = displayNumber(rawVal);
      if (typeof num === 'number' && Number.isNaN(num)) {
        return formatFallbackValue(rawVal);
      }

      const currency = formatFallbackValue(unwrapFluentValue(named.currency)) || 'USD';
      const rawCurrencyDisplay = unwrapFluentValue(named.currencyDisplay);
      const currencyDisplay =
        rawCurrencyDisplay === undefined || rawCurrencyDisplay === null
          ? undefined
          : (formatFallbackValue(rawCurrencyDisplay) as Intl.NumberFormatOptions['currencyDisplay']);

      const minFraction =
        named.minimumFractionDigits !== undefined
          ? Number(unwrapFluentValue(named.minimumFractionDigits))
          : undefined;
      const maxFraction =
        named.maximumFractionDigits !== undefined
          ? Number(unwrapFluentValue(named.maximumFractionDigits))
          : undefined;

      try {
        return formatDisplayNumber(getCachedNumberFormat(locale, {
          style: 'currency',
          currency,
          currencyDisplay,
          minimumFractionDigits: minFraction,
          maximumFractionDigits: maxFraction,
        }), num);
      } catch {
        const fallback = `${num} ${currency}`;
        warnRefusedFormat('CURRENCY', locale, named, fallback);
        return fallback;
      }
    },

    PERCENT: (positional, named) => {
      const rawVal = unwrapFluentValue(positional[0]);
      const num = displayNumber(rawVal);
      if (typeof num === 'number' && Number.isNaN(num)) {
        return formatFallbackValue(rawVal);
      }

      const minFraction =
        named.minimumFractionDigits !== undefined
          ? Number(unwrapFluentValue(named.minimumFractionDigits))
          : undefined;
      const maxFraction =
        named.maximumFractionDigits !== undefined
          ? Number(unwrapFluentValue(named.maximumFractionDigits))
          : undefined;

      try {
        return formatDisplayNumber(getCachedNumberFormat(locale, {
          style: 'percent',
          minimumFractionDigits: minFraction,
          maximumFractionDigits: maxFraction,
        }), num);
      } catch {
        const fallback = percentFallback(num);
        warnRefusedFormat('PERCENT', locale, named, fallback);
        return fallback;
      }
    },
  };
}

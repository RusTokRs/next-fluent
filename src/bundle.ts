import { FluentNumber, FluentType, type FluentBundle } from '@fluent/bundle';
import React from 'react';
import type {
  FluentArgs,
  FluentVariable,
  GetMessageFallbackFn,
  OnErrorFn,
  RichTranslationValues,
  Translations,
} from './types';
import { buildKeyCandidates, canonicalizeLocale, withKebabKey } from './utils';
import { toFluentSource, type MessageSource } from './catalog';
import {
  parseRichText,
  createRichMarkupContext,
  type RichMarkupContext,
  createReactElementToken,
  REACT_ELEMENT_TOKEN_PREFIX,
} from './rich';
import {
  getCachedFluentBundle,
  clearBundleCache as clearInternalBundleCache,
  getBundleCacheStats,
  LRUCache,
  type CreateFluentBundleOptions,
} from './cache';
import { clearFunctionsCache } from './functions';
import { snapshotRichTranslationValues } from './translation-options';
import {
  FluentErrorCode,
  FluentError,
  createErrorReporter,
  type FluentErrorDetails,
} from './errors';

export function clearBundleCache(): void {
  clearInternalBundleCache();
  clearFunctionsCache();
}

export {
  getCachedFluentBundle,
  clearFunctionsCache,
  getBundleCacheStats,
  LRUCache,
  FluentError,
  FluentErrorCode,
  type CreateFluentBundleOptions,
};

function fluentBundleLocaleDiagnostic(locale: unknown): string {
  if (typeof locale !== 'string') {
    const kind = locale === null ? 'null' : typeof locale;
    return `<non-string locale: ${kind}>`;
  }
  if (locale.length > 64) {
    return `<oversized locale: ${locale.length} code units>`;
  }
  return locale;
}

export function createFluentBundle(
  locale: string,
  ftlSource: MessageSource,
  options: CreateFluentBundleOptions = {}
): FluentBundle {
  const canonicalLocale = canonicalizeLocale(locale);
  if (!canonicalLocale) {
    throw new Error(
      `[next-fluent] Invalid Fluent bundle locale: "${fluentBundleLocaleDiagnostic(locale)}"`
    );
  }

  // JSON catalogs are converted here so every entry point (provider, server
  // config, explicit messages) accepts the same three shapes.
  return getCachedFluentBundle(canonicalLocale, toFluentSource(ftlSource), options);
}

export interface CreateTranslatorOptions {
  fallbackBundle?: FluentBundle | null;
  fallbackBundles?: FluentBundle | readonly FluentBundle[] | null;
  namespace?: string;
  debug?: boolean;
  defaultTranslationValues?: RichTranslationValues;
  strictNamespace?: boolean;
  onError?: OnErrorFn;
  getMessageFallback?: GetMessageFallbackFn;
}

type FormatCandidateResult =
  | { kind: 'ok'; value: string }
  | { kind: 'error'; errors: readonly Error[] }
  | { kind: 'missing' };
type RawCandidateResult = string[] | string | null;

function isFluentBundleArray(value: FluentBundle | readonly FluentBundle[]): value is readonly FluentBundle[] {
  return Array.isArray(value);
}

function stripBidiIsolates(value: string): string {
  return value.replace(/[\u2068\u2069]/g, '');
}

interface BuiltArgs {
  args: FluentArgs;
  /** Names of values Fluent cannot represent; kept for error reporting. */
  rejected: string[];
}

/**
 * A `FluentType`-shaped value Fluent can format: it wraps a primitive in
 * `value` and exposes it through `valueOf`.
 *
 * Fluent itself only accepts values that are `instanceof` *its* `FluentType`, so
 * a `FluentNumber` from a second copy of `@fluent/bundle` (or an application
 * value object such as a `Money` type) is rejected with "Variable type not
 * supported" even though it carries everything needed to format it. Such values
 * are unwrapped to the primitive they wrap, which the local copy formats
 * exactly. A plain data object (`{ value: 1 }` without its own `valueOf`) does
 * not qualify: it is a caller mistake, and reporting the argument name is more
 * useful than handing Fluent an opaque object.
 */
function unwrapFluentValueObject(value: object): unknown {
  if (!('value' in value)) return undefined;
  const valueOf: unknown = Reflect.get(value, 'valueOf');
  if (typeof valueOf !== 'function' || valueOf === Object.prototype.valueOf) {
    return undefined;
  }
  try {
    return Reflect.apply(valueOf, value, []);
  } catch {
    return undefined;
  }
}

/**
 * The Fluent argument for a primitive value, or `undefined` when Fluent cannot
 * represent it. `null`/`undefined` never reach this call.
 */
// Above the finite binary64 range, retain exact display without disguising
// a numeric argument as a string selector.
class OutOfRangeFluentInteger extends FluentNumber {
  toString(): string { return String(this.valueOf()); }
}

function toFluentArgument(value: unknown): FluentVariable | undefined {
  if (typeof value === 'string' || typeof value === 'number' || value instanceof Date) {
    return value;
  }
  // Fluent has no boolean type, so booleans are stringified instead of being
  // dropped — dropping them turned every message that used the variable into an
  // unresolvable reference.
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'bigint') {
    // `Number(v)` rounds past 2^53, so a 64-bit id lost its last digit, and it
    // overflows to Infinity for anything larger — both silently. Keep the exact
    // digits instead: Intl.NumberFormat formats numeric strings exactly. Past
    // the double range even Intl cannot represent the value, and the raw digits
    // beat rendering "∞".
    const digits = value.toString();
    const safe = Number(value);
    if (Number.isSafeInteger(safe)) return safe;
    // The typings declare `FluentNumber(number)`, but it forwards the value to
    // Intl.NumberFormat, which formats numeric strings exactly (ES2023
    // Intl.NumberFormat v3). A test pins the exact digits, so a change upstream
    // cannot silently reintroduce the rounding.
    return Number.isFinite(safe)
      ? new FluentNumber(digits as unknown as number)
      : new OutOfRangeFluentInteger(digits as unknown as number);
  }
  return undefined;
}

/**
 * Converts user-facing translation values into Fluent arguments.
 *
 * React elements become placeholder tokens that `parseRichText` resolves later.
 * Fluent has no boolean type, so booleans are stringified (`true`/`"true"`)
 * instead of being dropped — dropping them turned every message that used the
 * variable into an unresolvable reference.
 */
function buildFluentArgs(values: Record<string, unknown> | undefined, markup?: RichMarkupContext): BuiltArgs {
  // Fluent checks argument presence with `in`; never inherit Object.prototype.
  const args: FluentArgs = Object.create(null) as FluentArgs;
  const rejected: string[] = [];
  if (!values) return { args, rejected };

  for (const [k, v] of Object.entries(values)) {
    if (React.isValidElement(v)) {
      args[k] = markup ? markup.markElement(v) : createReactElementToken(k);
      continue;
    }
    if (v === null || v === undefined) {
      rejected.push(k);
      continue;
    }
    const primitive = toFluentArgument(v);
    if (primitive !== undefined) {
      args[k] = primitive;
      continue;
    }
    if (v instanceof FluentType) {
      args[k] = v;
      continue;
    }
    if (typeof v === 'object') {
      // A FluentType-shaped value Fluent cannot use directly (see
      // `unwrapFluentValueObject`), or an application value object.
      const unwrapped = unwrapFluentValueObject(v);
      const argument = toFluentArgument(unwrapped);
      if (argument !== undefined) {
        args[k] = argument;
        continue;
      }
      if (unwrapped instanceof FluentType) {
        args[k] = unwrapped;
        continue;
      }
    }
    rejected.push(k);
  }

  return { args, rejected };
}

export function createTranslator(
  bundle: FluentBundle | null,
  namespaceOrFallbackOrOpts?: string | FluentBundle | CreateTranslatorOptions | null,
  maybeNamespace?: string
): Translations {
  const allBundles: FluentBundle[] = [];
  if (bundle) allBundles.push(bundle);

  let namespace: string | undefined;
  let debug = false;
  let defaultTranslationValues: RichTranslationValues | undefined;
  let strictNamespace: boolean | undefined;
  let onError: OnErrorFn | undefined;
  let getMessageFallback: GetMessageFallbackFn | undefined;

  if (typeof namespaceOrFallbackOrOpts === 'string') {
    namespace = namespaceOrFallbackOrOpts;
  } else if (namespaceOrFallbackOrOpts && typeof namespaceOrFallbackOrOpts === 'object') {
    if ('locales' in namespaceOrFallbackOrOpts) {
      const fb = namespaceOrFallbackOrOpts;
      if (!allBundles.includes(fb)) allBundles.push(fb);
      namespace = maybeNamespace;
    } else {
      const opts = namespaceOrFallbackOrOpts;
      if (opts.fallbackBundle && !allBundles.includes(opts.fallbackBundle)) {
        allBundles.push(opts.fallbackBundle);
      }
      if (opts.fallbackBundles) {
        const list = isFluentBundleArray(opts.fallbackBundles)
          ? opts.fallbackBundles
          : [opts.fallbackBundles];
        for (const fb of list) {
          if (fb && !allBundles.includes(fb)) allBundles.push(fb);
        }
      }
      namespace = opts.namespace ?? maybeNamespace;
      debug = opts.debug ?? false;
      defaultTranslationValues = opts.defaultTranslationValues;
      strictNamespace = opts.strictNamespace;
      onError = opts.onError;
      getMessageFallback = opts.getMessageFallback;
    }
  } else {
    namespace = maybeNamespace;
  }

  const report = createErrorReporter({ onError, getMessageFallback, debug });
  const defaults = snapshotRichTranslationValues(defaultTranslationValues);

  // Merge the original values before conversion. An explicit unsupported value
  // must not silently resurrect a default, and every rendering mode must see
  // the same snapshot (including Date-valued defaults).
  const mergeValues = (values?: RichTranslationValues): RichTranslationValues | undefined =>
    defaults || values ? { ...defaults, ...values } : undefined;

  const bundleLocale = (targetBundle: FluentBundle): string | undefined =>
    targetBundle.locales?.[0];

  // Upstream's error-collection mode attempts recovery and may invoke outer
  // callbacks after a failed inner expression. Ordinary translation is
  // terminal on error; use its throwing mode and preserve our diagnostics.
  const formatStrictPattern = (
    bundle: FluentBundle,
    pattern: Parameters<FluentBundle['formatPattern']>[0],
    args?: FluentArgs
  ): { kind: 'ok'; value: string } | { kind: 'error'; errors: Error[] } => {
    try {
      return { kind: 'ok', value: bundle.formatPattern(pattern, args, null) };
    } catch (cause) {
      return { kind: 'error', errors: [cause instanceof Error ? cause : new Error('Fluent resolution failed', { cause })] };
    }
  };

  const formatCandidate = (
    targetBundle: FluentBundle,
    candidate: string,
    args?: FluentArgs,
    markup?: RichMarkupContext
  ): FormatCandidateResult => {
    // Fluent 0.19.1 applies _transform only to catalog pattern text, not
    // interpolated values. Use an isolated view inheriting the existing
    // bundle's resources/functions/Intl cache; never mutate the shared bundle.
    const formatter: FluentBundle = markup
      ? Object.create(targetBundle, {
          _transform: { value: (text: string) => markup.markCatalogText(targetBundle._transform(text)) },
        }) as FluentBundle
      : targetBundle;
    const msg = targetBundle.getMessage(candidate);
    if (msg?.value) {
      return formatStrictPattern(formatter, msg.value, args);
    }

    // Direct attribute access: e.g. 'dialog.confirm' or 'login-button.label'
    const lastDot = candidate.lastIndexOf('.');
    if (lastDot !== -1) {
      const msgId = candidate.slice(0, lastDot);
      const attrName = candidate.slice(lastDot + 1);
      const parentMsg =
        targetBundle.getMessage(msgId) ??
        targetBundle.getMessage(withKebabKey(msgId));

      if (parentMsg?.attributes) {
        const pattern =
          parentMsg.attributes[attrName] ??
          parentMsg.attributes[withKebabKey(attrName)];

        if (pattern) {
          return formatStrictPattern(formatter, pattern, args);
        }
      }
    }

    return { kind: 'missing' };
  };

  /**
   * Formats a key to a plain string. Unresolvable keys go through the
   * configured `onError` / `getMessageFallback` pair. React element tokens may
   * survive in the output — `t()` rejects them while `t.rich()` resolves them.
   */
  const formatKey = (
    key: string,
    args: FluentArgs | undefined,
    rejectedArgs: readonly string[],
    markup?: RichMarkupContext
  ): string => {
    const rejected = rejectedArgs.length > 0 ? rejectedArgs : undefined;
    const candidates = buildKeyCandidates(namespace, key, { strictNamespace });

    for (const b of allBundles) {
      for (const candidate of candidates) {
        const formatted = formatCandidate(b, candidate, args, markup);
        if (formatted.kind === 'error') {
          // Never expose Fluent's partially formatted output. A message that
          // exists but cannot be formatted is a terminal resolution failure
          // rather than a silent fall-through to another locale.
          const details: FluentErrorDetails = rejected
            ? {
                code: FluentErrorCode.INVALID_ARGUMENT,
                key,
                namespace,
                locale: bundleLocale(b),
                cause: { unsupportedArguments: rejected, errors: formatted.errors },
              }
            : {
                code: FluentErrorCode.FORMATTING_ERROR,
                key,
                namespace,
                locale: bundleLocale(b),
                cause: formatted.errors,
              };
          return report(details);
        }
        if (formatted.kind === 'ok') return formatted.value;
      }
    }

    return report({ code: FluentErrorCode.MISSING_MESSAGE, key, namespace });
  };

  const tFn = ((key: string, args?: FluentArgs): string => {
    // Plain `t()` interpolations may contain React elements only by mistake —
    // resolve them to tokens first so a clear error can be raised, instead of
    // leaking placeholder tokens into strings or failing deep inside Fluent.
    const built = buildFluentArgs(mergeValues(args));
    const formatted = formatKey(key, built.args, built.rejected);
    if (formatted.includes(REACT_ELEMENT_TOKEN_PREFIX)) {
      const fallbackKey = namespace ? `${namespace}.${key}` : key;
      throw new FluentError({
        code: FluentErrorCode.UNSUPPORTED_VALUE,
        key,
        namespace,
        message:
          `[next-fluent] Message "${fallbackKey}" interpolates a React element. ` +
          'Use t.rich() or <FormattedMessage> for rich content.',
      });
    }
    return formatted;
  }) as Translations;

  /**
   * Formats a pattern for `raw()`. Unlike `t()`, unresolved references are not
   * fatal: missing variables render as `{ $name }`-style placeholders so the
   * raw text of a message is always available.
   */
  const formatRawPattern = (
    targetBundle: FluentBundle,
    pattern: Parameters<FluentBundle['formatPattern']>[0],
    args?: FluentArgs
  ): string => {
    const formatted = targetBundle.formatPattern(pattern, args, []);
    return stripBidiIsolates(formatted);
  };

  const getRawValue = (
    targetBundle: FluentBundle,
    candidate: string,
    args?: FluentArgs
  ): RawCandidateResult => {
    const msg = targetBundle.getMessage(candidate);

    if (!msg) {
      const lastDot = candidate.lastIndexOf('.');
      if (lastDot !== -1) {
        const msgId = candidate.slice(0, lastDot);
        const attrName = candidate.slice(lastDot + 1);
        const parentMsg =
          targetBundle.getMessage(msgId) ??
          targetBundle.getMessage(withKebabKey(msgId));

        if (parentMsg?.attributes) {
          const pattern =
            parentMsg.attributes[attrName] ??
            parentMsg.attributes[withKebabKey(attrName)];

          if (pattern) {
            return formatRawPattern(targetBundle, pattern, args);
          }
        }
      }
      return null;
    }

    // The message value is the primary content; attributes are available via
    // `key.attr` or by reading a message that has attributes only.
    if (msg.value) {
      const rawText = formatRawPattern(targetBundle, msg.value, args);
      const trimmed = rawText.trim();
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        try {
          const parsed: unknown = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            return parsed.map(String);
          }
        } catch {
          // fallback to raw text
        }
      }
      return rawText;
    }

    if (msg.attributes && Object.keys(msg.attributes).length > 0) {
      // Declaration order — sorting alphabetically detached the values from the
      // attribute names a caller sees in the catalog.
      return Object.keys(msg.attributes).map((attrKey) =>
        formatRawPattern(targetBundle, msg.attributes[attrKey], args)
      );
    }

    return null;
  };

  tFn.raw = ((key: string, args?: FluentArgs): string[] | string => {
    const built = buildFluentArgs(mergeValues(args));
    const candidates = buildKeyCandidates(namespace, key, { strictNamespace });
    for (const b of allBundles) {
      for (const candidate of candidates) {
        const res = getRawValue(b, candidate, built.args);
        if (res !== null && res !== undefined) return res;
      }
    }

    return report({ code: FluentErrorCode.MISSING_MESSAGE, key, namespace });
  });

  tFn.rich = (key: string, values?: RichTranslationValues): React.ReactNode => {
    const mergedValues = mergeValues(values);

    const markup = createRichMarkupContext();
    const built = buildFluentArgs(mergedValues, markup);
    const formattedText = formatKey(key, built.args, built.rejected, markup);
    return parseRichText(formattedText, mergedValues, markup);
  };

  /**
   * Every attribute of a message, in declaration order.
   *
   * `t('id')` resolves the message value, so attributes such as `aria-label`
   * or `title` needed one lookup per attribute (`t('id.aria-label')`). This
   * returns them all at once, with the catalog's own ordering intact, for the
   * common case of spreading localized attributes onto an element.
   *
   * Bidi isolation marks are stripped because attribute values end up in HTML
   * attributes, where invisible characters are a bug rather than a feature.
   */
  tFn.attrs = ((key: string, args?: FluentArgs): Record<string, string> => {
    const built = buildFluentArgs(mergeValues(args));
    const candidates = buildKeyCandidates(namespace, key, { strictNamespace });
    const seenAttributes = new Set<string>();
    const result: Array<[string, string]> = [];
    const errors: Error[] = [];
    let errorBundle: FluentBundle | undefined;

    // Resolve each attribute independently, just like t("message.attribute"):
    // the primary locale wins when present; missing attributes continue through
    // the ordered fallback catalogs. Keep insertion order across those catalogs.
    attributeScan: for (const b of allBundles) {
      for (const candidate of candidates) {
        const msg = b.getMessage(candidate) ?? b.getMessage(withKebabKey(candidate));
        if (!msg?.attributes) continue;

        for (const [attrKey, pattern] of Object.entries(msg.attributes)) {
          if (seenAttributes.has(attrKey)) continue;
          seenAttributes.add(attrKey);

          const formatted = formatStrictPattern(b, pattern, built.args);
          if (formatted.kind === 'error') {
            errorBundle = b;
            errors.push(...formatted.errors);
            break attributeScan;
          } else if (formatted.value.includes(REACT_ELEMENT_TOKEN_PREFIX)) {
            // Attribute results are strings, never rich React content.
            report({
              code: FluentErrorCode.UNSUPPORTED_VALUE,
              key,
              namespace,
              locale: bundleLocale(b),
            });
            return {};
          } else {
            result.push([attrKey, stripBidiIsolates(formatted.value)]);
          }
        }
      }
    }

    if (errors.length > 0) {
      // A present attribute that fails formatting is terminal, rather than
      // silently replaced by a lower-priority locale.
      const unsupported = built.rejected;
      report(
        unsupported.length > 0
          ? {
              code: FluentErrorCode.INVALID_ARGUMENT,
              key,
              namespace,
              locale: errorBundle ? bundleLocale(errorBundle) : undefined,
              cause: { unsupportedArguments: unsupported, errors },
            }
          : {
              code: FluentErrorCode.FORMATTING_ERROR,
              key,
              namespace,
              locale: errorBundle ? bundleLocale(errorBundle) : undefined,
              cause: errors,
            }
      );
      return {};
    }

    if (result.length === 0) {
      report({ code: FluentErrorCode.MISSING_MESSAGE, key, namespace });
      return {};
    }

    // Object.fromEntries creates safe own properties even for "__proto__".
    return Object.fromEntries(result);
  });

  /**
   * Formats a message to plain text, dropping rich-text markers instead of
   * throwing (unlike `t()`) or returning React nodes (unlike `t.rich()`).
   *
   * Useful when one catalog entry carries markup for the visible UI but the
   * same text is also needed in `aria-label`, `title`, `alt` or `<meta>`.
   */
  tFn.plain = ((key: string, args?: FluentArgs): string => {
    const markup = createRichMarkupContext();
    const built = buildFluentArgs(mergeValues(args), markup);
    return markup.plain(formatKey(key, built.args, built.rejected, markup));
  });

  /**
   * Reports whether `t(key)` can render something for this key.
   *
   * A Fluent message may exist with attributes only and no value; `t()` cannot
   * format such a message (it falls back to the key), so `has()` must not claim
   * it is renderable — `FormattedMessage` uses the answer to decide whether to
   * show its `fallback`. Attribute *paths* (`id.attr`) stay queryable: they are
   * exactly what `t.attrs('id')`/`t.plain('id.attr')` render.
   */
  tFn.has = (key: string): boolean => {
    const candidates = buildKeyCandidates(namespace, key, { strictNamespace });
    for (const candidate of candidates) {
      for (const b of allBundles) {
        const message = b.getMessage(candidate);
        // `value` is null for a message that only carries attributes; every
        // alias `t()` would try is already enumerated by buildKeyCandidates.
        if (message?.value != null) return true;
        const lastDot = candidate.lastIndexOf('.');
        if (lastDot !== -1) {
          const msgId = candidate.slice(0, lastDot);
          const attrName = candidate.slice(lastDot + 1);
          const parentMsg =
            b.getMessage(msgId) ?? b.getMessage(withKebabKey(msgId));
          if (
            parentMsg?.attributes &&
            (parentMsg.attributes[attrName] || parentMsg.attributes[withKebabKey(attrName)])
          ) {
            return true;
          }
        }
      }
    }
    return false;
  };

  return tFn;
}

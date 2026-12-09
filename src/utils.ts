import type { LocalePrefixConfig, LocalePrefixMode } from './types';
import { hasUnsafePathSegment } from './path-safety';

const MAX_LOCALE_TAG_LENGTH = 64;
export const MAX_ACCEPT_LANGUAGE_LEN = 4096;
export const MAX_ACCEPT_LANGUAGE_RANGES = 64;
const HTTP_QVALUE = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/;

function localeDiagnosticValue(locale: unknown): string {
  if (typeof locale !== 'string') {
    const kind = locale === null ? 'null' : typeof locale;
    return `<non-string locale: ${kind}>`;
  }
  if (locale.length > MAX_LOCALE_TAG_LENGTH) {
    return `<oversized locale: ${locale.length} code units>`;
  }
  return locale;
}

/**
 * `Intl.getCanonicalLocales` is comparatively expensive, and locale resolution
 * asks for the same handful of configured tags on every request — measurably
 * ~113 us to match the last of 184 locales versus ~29 us for the first, which
 * showed up as ~3.5 ms of middleware time per request on a 200-locale site.
 *
 * Bounded, because the input can be request-controlled: an attacker could
 * otherwise grow the map without limit by varying the cookie. Caching negative
 * results matters too — it makes repeated garbage cheap instead of expensive.
 */
const CANONICAL_CACHE_MAX = 500;
const canonicalCache = new Map<string, string | undefined>();

export function canonicalizeLocale(locale?: string | null): string | undefined {
  if (!locale || typeof locale !== 'string') return undefined;
  if (locale.length > MAX_LOCALE_TAG_LENGTH) return undefined;
  if (canonicalCache.has(locale)) return canonicalCache.get(locale);
  const resolved = computeCanonicalLocale(locale);
  if (canonicalCache.size >= CANONICAL_CACHE_MAX) canonicalCache.clear();
  canonicalCache.set(locale, resolved);
  return resolved;
}

function computeCanonicalLocale(locale: string): string | undefined {

  // Bound request-controlled raw input before trim/replaceAll can allocate copies.
  if (new TextEncoder().encode(locale).byteLength > MAX_LOCALE_TAG_LENGTH) return undefined;
  let raw = locale.trim();
  if (!raw) return undefined;

  // Strip surrounding quotes if present (e.g. from quoted HTTP cookies: "en")
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    raw = raw.slice(1, -1).trim();
    if (!raw) return undefined;
  }

  const normalized = raw.replaceAll('_', '-');

  try {
    const canonical = Intl.getCanonicalLocales(normalized);
    const value = canonical[0];
    return value && value.length <= MAX_LOCALE_TAG_LENGTH ? value : undefined;
  } catch {
    return undefined;
  }
}

export function normalizeLocaleTag(value?: string | null): string | undefined {
  return canonicalizeLocale(value);
}


// CLDR 48.2 supplemental parentLocales (cldr-json bb334e8d6250c9363e957e131bf7e6d08ec72f91).
// Same-language regional entries only; Unicode-3.0, see LICENSE.
const REGIONAL_PARENT_GROUPS: readonly (readonly [string, string])[] = [
  ['en-001', 'en-150 en-AG en-AI en-AU en-BB en-BM en-BS en-BW en-BZ en-CC en-CK en-CM en-CX en-CY en-DG en-DM en-ER en-FJ en-FK en-FM en-GB en-GD en-GG en-GH en-GI en-GM en-GS en-GY en-HK en-ID en-IE en-IL en-IM en-IN en-IO en-JE en-JM en-KE en-KI en-KN en-KY en-LC en-LR en-LS en-MG en-MO en-MS en-MT en-MU en-MV en-MW en-MY en-NA en-NF en-NG en-NR en-NU en-NZ en-PG en-PK en-PN en-PW en-RW en-SB en-SC en-SD en-SG en-SH en-SL en-SS en-SX en-SZ en-TC en-TK en-TO en-TT en-TV en-TZ en-UG en-VC en-VG en-VU en-WS en-ZA en-ZM en-ZW'],
  ['en-150', 'en-AT en-BE en-CH en-CZ en-DE en-DK en-EE en-ES en-FI en-FR en-GE en-HU en-IT en-LT en-LV en-NL en-NO en-PL en-PT en-RO en-SE en-SI en-SK en-UA'],
  ['es-419', 'es-AR es-BO es-BR es-BZ es-CL es-CO es-CR es-CU es-DO es-EC es-GT es-HN es-JP es-MX es-NI es-PA es-PE es-PR es-PY es-SV es-US es-UY es-VE'],
  ['pt-PT', 'pt-AO pt-CH pt-CV pt-FR pt-GQ pt-GW pt-LU pt-MO pt-MZ pt-ST pt-TL'],
  ['zh-Hant-HK', 'zh-Hant-MO'],
];

function regionalParent(tag: string): string | undefined {
  for (const [parent, children] of REGIONAL_PARENT_GROUPS) {
    if (` ${children} `.includes(` ${tag} `)) return parent;
  }
  return undefined;
}

// Intl exposes likely subtags but not CLDR parentLocales. Never let
// maximization invent a different message language or a replacement region.
function likelyRegionalScript(language: string, region: string): string | undefined {
  const maximized = new Intl.Locale(`${language}-${region}`).maximize();
  return maximized.language === language && maximized.region === region
    ? maximized.script
    : undefined;
}

function inferredRegionalScript(language: string, region: string): string | undefined {
  const regional = likelyRegionalScript(language, region);
  return regional !== new Intl.Locale(language).maximize().script ? regional : undefined;
}

function pushRegionalParents(
  language: string,
  script: string | undefined,
  region: string,
  push: (candidate: string) => void
): void {
  const seen = new Set<string>();
  let currentRegion = region;
  let currentScript = script;
  while (true) {
    const ordinaryScript = likelyRegionalScript(language, currentRegion);
    const effectiveScript = currentScript ?? ordinaryScript;
    const bare = `${language}-${currentRegion}`;
    const full = effectiveScript ? `${language}-${effectiveScript}-${currentRegion}` : bare;
    if (seen.has(full)) return;
    seen.add(full);
    const parent = regionalParent(full) ??
      (currentScript === undefined || currentScript === ordinaryScript ? regionalParent(bare) : undefined);
    if (!parent) return;
    const locale = new Intl.Locale(parent);
    if (locale.language !== language || !locale.region || locale.region === currentRegion) return;
    const parentScript = locale.script ?? likelyRegionalScript(language, locale.region);
    if (effectiveScript && parentScript !== effectiveScript) return;
    // Match Rust's compact inferred-script branch for scriptless parents.
    if (!locale.script) {
      const inferred = inferredRegionalScript(language, locale.region);
      if (inferred) push(`${language}-${inferred}-${locale.region}`);
    }
    push(parent);
    // A regional parent has the same symmetric script aliases as the original
    // request. Keep the existing CLDR parent spelling first (including the
    // inferred-script preference above), then probe its equivalent spelling.
    if (!locale.script && parentScript) {
      push(`${language}-${parentScript}-${locale.region}`);
    } else if (locale.script === likelyRegionalScript(language, locale.region)) {
      push(`${language}-${locale.region}`);
    }
    currentRegion = locale.region;
    currentScript = locale.script;
  }
}

function localeVariantSuffix(locale: Intl.Locale): string {
  const corePartCount = [locale.language, locale.script, locale.region].filter(Boolean).length;
  const variants = locale.baseName.split('-').slice(corePartCount);
  return variants.length > 0 ? `-${variants.join('-')}` : '';
}

export function localeLookupCandidates(canonical: string): string[] {
  const candidates: string[] = [];
  const pushCandidate = (candidate?: string): void => {
    if (candidate && candidate.length <= MAX_LOCALE_TAG_LENGTH && !candidates.some((item) => item.toLowerCase() === candidate.toLowerCase())) {
      candidates.push(candidate);
    }
  };

  pushCandidate(canonical);

  try {
    const locale = new Intl.Locale(canonical);

    // Extensions are not a structural fallback layer for catalog selection.
    // Probe the extension-free base name before removing variant/core parts.
    pushCandidate(locale.baseName);

    // An undetermined language has no language identity to inherit from. Inferring
    // a region's likely script can otherwise turn "und-CA" into the unrelated
    // Catalan catalog "ca-CA". Keep only exact/base-name matches.
    if (!locale.language || locale.language === 'und') return candidates;

    // Preserve exact unknown-marker catalog keys above, then treat Zzzz/ZZ as
    // absent for fallback inference. This keeps a literal marker catalog first
    // without allowing an unknown marker to block a useful parent.
    const script = locale.script === 'Zzzz' ? undefined : locale.script;
    const region = locale.region === 'ZZ' ? undefined : locale.region;
    const variantSuffix = localeVariantSuffix(locale);
    const sanitizedBase = [
      locale.language,
      script,
      region,
    ].filter((part): part is string => Boolean(part)).join('-') + variantSuffix;
    if (sanitizedBase !== locale.baseName) pushCandidate(sanitizedBase);

    const regionalScript = region
      ? likelyRegionalScript(locale.language, region)
      : undefined;

    // Symmetric regional spelling: scriptless requests may find a catalog
    // carrying the region's likely script; an explicit script may be removed
    // only when it is exactly the script CLDR assigns to that region.
    const pushRegionalEquivalent = (suffix: string): void => {
      if (!region || !regionalScript) return;
      if (!script) {
        pushCandidate(`${locale.language}-${regionalScript}-${region}${suffix}`);
      } else if (script === regionalScript) {
        pushCandidate(`${locale.language}-${region}${suffix}`);
      }
    };
    pushRegionalEquivalent(variantSuffix);

    // Treat all variants as one specificity layer. Intl canonicalization can
    // reorder variants, so peeling serialized subtags one-by-one can manufacture
    // arbitrary partial-variant parents just like unic-langid can on Rust.
    const core = [locale.language, script, region]
      .filter((part): part is string => Boolean(part))
      .join('-');
    pushCandidate(core);
    pushRegionalEquivalent('');

    if (region) {
      // Parent-locale data is keyed by the scriptless regional identity when
      // an explicit script agrees with the region's likely script.
      const parentScript = script && script !== regionalScript ? script : undefined;
      pushRegionalParents(locale.language, parentScript, region, pushCandidate);
    }

    const scriptParent = script ?? regionalScript;
    if (scriptParent) pushCandidate(`${locale.language}-${scriptParent}`);
    if (script || region) pushCandidate(locale.language);
  } catch {
    // `canonical` came from Intl.getCanonicalLocales, so this is defensive only.
  }

  return candidates;
}

/** Exact configured locale identity, without language negotiation or parent fallback. */
export function matchConfiguredLocale(
  value: string | null | undefined,
  locales: readonly string[]
): string | undefined {
  const canonical = canonicalizeLocale(value);
  if (!canonical) return undefined;
  return locales.find((locale) => canonicalizeLocale(locale) === canonical);
}

export function matchSupportedLocale(
  value: string | null | undefined,
  locales: readonly string[]
): string | undefined {
  if (!value) return undefined;
  const canonical = canonicalizeLocale(value);
  if (!canonical) return undefined;

  for (const candidate of localeLookupCandidates(canonical)) {
    const normalizedCandidate = candidate.toLowerCase();
    const matched = locales.find((loc) => {
      const locCanonical = canonicalizeLocale(loc);
      return locCanonical?.toLowerCase() === normalizedCandidate;
    });
    if (matched) return matched;
  }

  return undefined;
}

export interface AcceptLanguagePreference {
  /** Canonical complete locale, or null for the wildcard. */
  readonly range: string | null;
  /** Quality as exact integer thousandths. */
  readonly qualityThousandths: number;
}

function boundedLanguageRanges(header: string | null | undefined): string[] {
  if (typeof header !== 'string' || !header || header.length > MAX_ACCEPT_LANGUAGE_LEN || new TextEncoder().encode(header).byteLength > MAX_ACCEPT_LANGUAGE_LEN) return [];
  const ranges = header.split(',');
  return ranges.length <= MAX_ACCEPT_LANGUAGE_RANGES ? ranges : [];
}
function parseQuality(value: string): number | null {
  if (!HTTP_QVALUE.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return whole === '1' ? 1000 : Number.parseInt(fraction.padEnd(3, '0'), 10);
}
function parseAcceptLanguageEntry(entry: string): AcceptLanguagePreference | null {
  for (let index = 0; index < entry.length; index++) {
    const unit = entry.charCodeAt(index);
    if (unit > 0x7e || (unit < 0x20 && unit !== 0x09)) return null;
  }
  const segments = entry.split(';');
  const tag = segments[0].trim();
  if (!tag || tag.length > MAX_LOCALE_TAG_LENGTH) return null;
  let range: string | null = null;
  if (tag !== '*') {
    if (!/^[A-Za-z0-9_-]+$/.test(tag)) return null;
    const canonical = canonicalizeLocale(tag);
    if (!canonical || canonical.length > MAX_LOCALE_TAG_LENGTH) return null;
    range = canonical;
  }
  let qualityThousandths = 1000;
  let qualitySeen = false;
  for (const parameter of segments.slice(1)) {
    const trimmed = parameter.trim();
    const eq = trimmed.indexOf('=');
    const name = (eq < 0 ? trimmed : trimmed.slice(0, eq)).trim();
    if (!VALID_HEADER_NAME.test(name)) return null;
    if (name.toLowerCase() !== 'q') continue;
    if (eq < 0 || qualitySeen) return null;
    qualitySeen = true;
    const parsed = parseQuality(trimmed.slice(eq + 1).trim());
    if (parsed === null) return null;
    qualityThousandths = parsed;
  }
  return { range, qualityThousandths };
}
/** Parses bounded preferences in descending quality, preserving source order for ties. */
export function parseAcceptLanguage(header: string | null | undefined): AcceptLanguagePreference[] {
  const preferences: AcceptLanguagePreference[] = [];
  for (const raw of boundedLanguageRanges(header)) {
    const preference = parseAcceptLanguageEntry(raw);
    if (preference !== null) preferences.push(preference);
  }
  return preferences.sort((left, right) => right.qualityThousandths - left.qualityThousandths);
}
/** Returns distinct positive, non-wildcard canonical locales in quality order. */
export function acceptedLanguageRanges(header: string | null | undefined): string[] {
  const ranges: string[] = [];
  for (const preference of parseAcceptLanguage(header)) {
    if (preference.qualityThousandths === 0 || preference.range === null) continue;
    if (!ranges.includes(preference.range)) ranges.push(preference.range);
  }
  return ranges;
}

/**
 * Whether a canonical basic language range names this configured locale.
 * This is intentionally not locale lookup: lookup may broaden a specific
 * refusal (for example en-US) to its parent catalog (en), while a q=0 range
 * must exclude descendants of the range and never its parents.
 */
function matchesRejectedLanguageRange(range: string, locale: string): boolean {
  const canonicalLocale = canonicalizeLocale(locale);
  if (!canonicalLocale) return false;
  const normalizedRange = range.toLowerCase();
  const normalizedLocale = canonicalLocale.toLowerCase();
  return normalizedLocale === normalizedRange || normalizedLocale.startsWith(`${normalizedRange}-`);
}

export function resolveAcceptLanguage(
  header: string | null | undefined,
  locales: readonly string[],
  preferred?: string
): string | undefined {
  // Reuse the bounded syntax parser without sorting the preferences: only
  // the best supported match and wildcard exclusions are needed here.
  let bestLocale: string | undefined;
  let bestQuality = Number.NEGATIVE_INFINITY;
  let bestIsWildcard = false;
  /**
   * Locales the client explicitly refused with `q=0`. Allocated only when such
   * an entry appears, so the common header costs nothing extra.
   */
  let refused: Set<string> | undefined;

  for (const raw of boundedLanguageRanges(header)) {
    const candidate = parseAcceptLanguageEntry(raw);

    if (candidate && candidate.qualityThousandths === 0) {
      if (candidate.range !== null) {
        for (const locale of locales) {
          if (matchesRejectedLanguageRange(candidate.range, locale)) {
            (refused ??= new Set()).add(locale);
          }
        }
      }
    } else if (candidate && candidate.qualityThousandths > bestQuality) {
      if (candidate.range === null) {
        // Resolved after the scan: a `q=0` entry further right still applies to
        // the wildcard, and the header has to be read to the end to know.
        bestIsWildcard = true;
        bestQuality = candidate.qualityThousandths;
        bestLocale = undefined;
      } else {
        const matched = matchSupportedLocale(candidate.range, locales);
        if (matched) {
          bestIsWildcard = false;
          bestLocale = matched;
          bestQuality = candidate.qualityThousandths;
        }
      }
    }

  }

  if (bestIsWildcard) return wildcardMatch(preferred, locales, refused);
  return bestLocale;
}

/**
 * `*` selects the preferred locale, falling back to the first supported one —
 * skipping locales the header refused with `q=0`, which is what the wildcard
 * means: any language, except the ones named as unacceptable.
 */
function wildcardMatch(
  preferred: string | undefined,
  locales: readonly string[],
  refused: Set<string> | undefined
): string | undefined {
  const preferredMatch = preferred ? matchSupportedLocale(preferred, locales) : undefined;
  if (preferredMatch && !refused?.has(preferredMatch)) return preferredMatch;
  if (!refused) return preferredMatch ?? locales[0];
  for (const locale of locales) {
    if (!refused.has(locale)) return locale;
  }
  return undefined;
}

export interface BaseI18nConfig {
  locales: readonly string[];
  defaultLocale: string;
  localePrefix?: LocalePrefixConfig;
  cookieName?: string;
  headerName?: string;
  loadMessages?: unknown;
}

const LOCALE_PREFIX_MODES = ['always', 'as-needed', 'never'] as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isLocalePrefixMode(value: unknown): value is LocalePrefixMode {
  return typeof value === 'string' && LOCALE_PREFIX_MODES.some((mode) => mode === value);
}

/** Throws on malformed `localePrefix` maps so misconfiguration fails at boot. */
export function validateLocalePrefix(
  locales: readonly string[],
  localePrefix?: LocalePrefixConfig
): void {
  if (localePrefix === undefined) return;
  if (typeof localePrefix === 'string') {
    if (!isLocalePrefixMode(localePrefix)) {
      throw new Error(
        '[next-fluent] "localePrefix" must be one of ' +
          LOCALE_PREFIX_MODES.map((mode) => '"' + mode + '"').join(', ') +
          ' (received "' + String(localePrefix) + '").'
      );
    }
    return;
  }
  if (!isPlainRecord(localePrefix)) {
    throw new Error('[next-fluent] "localePrefix" must be a mode or a plain object.');
  }

  const mode = Object.hasOwn(localePrefix, 'mode') ? localePrefix.mode : undefined;
  const prefixes = Object.hasOwn(localePrefix, 'prefixes') ? localePrefix.prefixes : undefined;
  if (mode !== undefined && !isLocalePrefixMode(mode)) {
    throw new Error(
      '[next-fluent] "localePrefix.mode" must be one of ' +
        LOCALE_PREFIX_MODES.map((item) => '"' + item + '"').join(', ') +
        ' (received "' + String(mode) + '").'
    );
  }
  if (prefixes === undefined) return;
  if (!isPlainRecord(prefixes)) {
    throw new Error('[next-fluent] "localePrefix.prefixes" must be a plain object.');
  }

  const effective = new Map<string, string>();
  for (const [locale, prefix] of Object.entries(prefixes)) {
    const supported = matchConfiguredLocale(locale, locales);
    if (!supported) {
      throw new Error(
        '[next-fluent] "localePrefix.prefixes" contains an unsupported locale: "' + locale + '".'
      );
    }
    if (
      typeof prefix !== 'string' || !prefix.startsWith('/') || prefix.startsWith('//') ||
      prefix.endsWith('/') ||
      // eslint-disable-next-line no-control-regex -- reject control characters and URL delimiters in locale prefixes
      /[?#\\\u0000-\u001f\u007f]/.test(prefix) ||
      prefix.split('/').slice(1).some((segment) => segment === '')
    ) {
      throw new Error(
        '[next-fluent] "localePrefix.prefixes.' + locale +
          '" must be an absolute path without a trailing slash or repeated separators (received ' +
          JSON.stringify(prefix) + ').'
      );
    }
    if (hasUnsafePathSegment(prefix)) {
      throw new Error(
        '[next-fluent] "localePrefix.prefixes.' + locale +
          '" must not contain traversal or encoded separator segments (received ' +
          JSON.stringify(prefix) + ').'
      );
    }
    // Match normalizeLocalePrefix: the first alias of a supported locale wins.
    if (!effective.has(supported)) effective.set(supported, prefix);
  }

  // Validate what routing will actually use, not just the explicitly supplied
  // entries: e.g. ru: '/en' collides with en's implicit default prefix.
  const seen = new Set<string>();
  for (const locale of locales) {
    const prefix = effective.get(locale) ?? '/' + locale;
    const identity = prefix.toLowerCase();
    if (seen.has(identity)) {
      throw new Error('[next-fluent] Duplicate locale prefix: ' + prefix);
    }
    for (const other of seen) {
      if (other.startsWith(identity + '/') || identity.startsWith(other + '/')) {
        throw new Error('[next-fluent] Ambiguous locale prefixes: ' + identity + ' and ' + other);
      }
    }
    seen.add(identity);
  }
}

/** RFC 6265 cookie-name: token characters except `=`. */
const VALID_COOKIE_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
/** RFC 9110 field-name: token characters. */
const VALID_HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/** Type guard for "is this value one of the configured locales". */
export function hasLocale(
  locales: readonly string[],
  locale: string | null | undefined
): locale is string {
  return matchSupportedLocale(locale ?? undefined, locales) !== undefined;
}

/** Writing direction a locale is rendered in. */
export type LocaleDirection = 'ltr' | 'rtl';

// CLDR 48 common/properties/scriptMetadata.txt, field 6 (RTL = YES).
// Unicode-3.0, see LICENSE. Use script metadata instead of the optional
// Intl.Locale textInfo/getTextInfo API, which varies by JS engine and version.
const RTL_SCRIPTS = new Set([
  'Adlm', 'Arab', 'Armi', 'Avst', 'Chrs', 'Cprt', 'Elym', 'Gara', 'Hatr',
  'Hebr', 'Hung', 'Khar', 'Lydi', 'Mand', 'Mani', 'Mend', 'Merc', 'Mero',
  'Narb', 'Nbat', 'Nkoo', 'Orkh', 'Ougr', 'Palm', 'Phli', 'Phlp', 'Phnx',
  'Prti', 'Rohg', 'Samr', 'Sarb', 'Sidt', 'Sogd', 'Sogo', 'Syrc', 'Thaa',
  'Yezi',
]);

/**
 * Return the direction of the explicit script or, when absent, the likely
 * script supplied by Intl.Locale. Unknown and invalid locale tags are LTR.
 * This works without the optional Intl.Locale text information APIs and
 * respects alternate scripts, e.g. ar-Latn and az-Arab.
 */
export function getLocaleDirection(locale: string): LocaleDirection {
  const canonical = canonicalizeLocale(locale);
  if (!canonical) return 'ltr';
  try {
    const tag = new Intl.Locale(canonical);
    const explicitScript = tag.script;
    if (explicitScript && explicitScript !== 'Zzzz') {
      return RTL_SCRIPTS.has(explicitScript) ? 'rtl' : 'ltr';
    }
    // Do not infer an unrelated language from the undetermined-language tag.
    if (!tag.language || tag.language === 'und') return 'ltr';
    const region = tag.region === 'ZZ' ? undefined : tag.region;
    const base = region ? `${tag.language}-${region}` : tag.language;
    const likely = new Intl.Locale(base).maximize().script;
    return likely && RTL_SCRIPTS.has(likely) ? 'rtl' : 'ltr';
  } catch {
    return 'ltr';
  }
}

function isDenseArray(value: unknown): value is readonly unknown[] {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (!descriptor || !('value' in descriptor)) return false;
  }
  return true;
}

export function validateI18nConfig(options: BaseI18nConfig): void {
  if (!options || !Array.isArray(options.locales) || options.locales.length === 0) {
    throw new Error('[next-fluent] "locales" must be a non-empty array.');
  }
  if (!isDenseArray(options.locales)) {
    throw new Error('[next-fluent] "locales" must be a dense non-empty array.');
  }

  // Locale matching throughout the package is canonical and case-insensitive.
  // Reject duplicate canonical identities at configuration time instead of
  // allowing two raw spellings to compete for the same runtime locale.
  const canonicalLocales = new Set<string>();
  for (const loc of options.locales as readonly unknown[]) {
    const canonical = canonicalizeLocale(typeof loc === 'string' ? loc : undefined);
    if (!canonical) {
      throw new Error(
        `[next-fluent] Invalid locale tag in "locales": "${localeDiagnosticValue(loc)}"`
      );
    }

    const identity = canonical.toLowerCase();
    if (canonicalLocales.has(identity)) {
      throw new Error(
        `[next-fluent] Duplicate locale identity in "locales": "${canonical}"`
      );
    }
    canonicalLocales.add(identity);
  }

  const defaultCanonical = canonicalizeLocale(options.defaultLocale);
  if (!defaultCanonical) {
    throw new Error(
      `[next-fluent] Invalid "defaultLocale": "${localeDiagnosticValue(options.defaultLocale)}"`
    );
  }

  if (!canonicalLocales.has(defaultCanonical.toLowerCase())) {
    throw new Error(
      `[next-fluent] "defaultLocale" ("${options.defaultLocale}") must be included in "locales" [${options.locales.join(', ')}].`
    );
  }

  // A mistyped prefix mode silently degrades to 'always' in the middleware and
  // to prefixed URLs in navigation, so reject unknown values up front.
  validateLocalePrefix(options.locales, options.localePrefix);

  if (options.cookieName !== undefined && (
    typeof options.cookieName !== 'string' || !VALID_COOKIE_NAME.test(options.cookieName)
  )) {
    throw new Error(
      `[next-fluent] "cookieName" must be a valid HTTP cookie name (received ${JSON.stringify(options.cookieName)}).`
    );
  }

  if (options.headerName !== undefined && (
    typeof options.headerName !== 'string' || !VALID_HEADER_NAME.test(options.headerName)
  )) {
    throw new Error(
      `[next-fluent] "headerName" must be a valid HTTP header name (received ${JSON.stringify(options.headerName)}).`
    );
  }
}

export interface TrustedHostPattern {
  readonly hostname: string;
  readonly port?: number;
  readonly wildcard: boolean;
}

interface ParsedHostAuthority {
  hostname: string;
  port?: number;
}

function invalidTrustedHost(): never {
  throw new Error(
    '[next-fluent] Invalid "trustedHosts" entry. Use a hostname, an optional numeric port, ' +
      'or a *.example.com subdomain wildcard without a scheme or path.'
  );
}

function explicitHostPort(authority: string): number | undefined {
  let portText: string | undefined;
  if (authority.startsWith('[')) {
    const closingBracket = authority.indexOf(']');
    if (closingBracket < 0) return invalidTrustedHost();
    const suffix = authority.slice(closingBracket + 1);
    if (!suffix) return undefined;
    if (!suffix.startsWith(':')) return invalidTrustedHost();
    portText = suffix.slice(1);
  } else {
    const colon = authority.lastIndexOf(':');
    if (colon < 0) return undefined;
    if (authority.indexOf(':') !== colon) return invalidTrustedHost();
    portText = authority.slice(colon + 1);
  }

  if (!portText || !/^\d{1,5}$/.test(portText)) return invalidTrustedHost();
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) return invalidTrustedHost();
  return port;
}

function parseHostAuthority(
  authority: string,
  protocol: 'http:' | 'https:'
): ParsedHostAuthority {
  if (
    typeof authority !== 'string' || authority.length === 0 || authority.length > 320 ||
    authority.trim() !== authority || /[\s/?#@\\,]/.test(authority)
  ) return invalidTrustedHost();

  const port = explicitHostPort(authority);
  let parsed: URL;
  try {
    parsed = new URL(protocol + '//' + authority);
  } catch {
    return invalidTrustedHost();
  }
  if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    return invalidTrustedHost();
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname) return invalidTrustedHost();
  if (!(hostname.startsWith('[') && hostname.endsWith(']'))) {
    const labels = hostname.split('.');
    if (
      hostname.length > 253 ||
      labels.some((label) =>
        label.length === 0 || label.length > 63 ||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
      )
    ) return invalidTrustedHost();
  }
  return { hostname, ...(port === undefined ? {} : { port }) };
}

/** Validates and compiles the Host allow-list once when middleware is created. */
export function compileTrustedHosts(value: unknown): readonly TrustedHostPattern[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('[next-fluent] "trustedHosts" must be a non-empty array of host names.');
  }

  const entries: readonly unknown[] = value;
  const patterns: TrustedHostPattern[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < entries.length; index++) {
    if (!Object.hasOwn(entries, index) || typeof entries[index] !== 'string') {
      throw new Error('[next-fluent] "trustedHosts" must contain only non-empty host names.');
    }
    const raw = entries[index] as string;
    const wildcard = raw.startsWith('*.');
    if (raw.includes('*') && !wildcard) return invalidTrustedHost();
    const authority = wildcard ? raw.slice(2) : raw;
    const parsed = parseHostAuthority(authority, 'http:');
    const isIpv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(parsed.hostname);
    if (wildcard && (parsed.hostname.startsWith('[') || isIpv4 || !parsed.hostname.includes('.'))) return invalidTrustedHost();

    const key = (wildcard ? '*.' : '') + parsed.hostname + ':' + (parsed.port ?? '*');
    if (seen.has(key)) {
      throw new Error('[next-fluent] "trustedHosts" contains duplicate host entries after normalization.');
    }
    seen.add(key);
    patterns.push(Object.freeze({ ...parsed, wildcard }));
  }
  return Object.freeze(patterns);
}

/** Checks a parsed request Host against a previously validated allow-list. */
export function hostMatchesTrustedList(
  requestHost: string,
  protocol: string,
  patterns: readonly TrustedHostPattern[],
  portlessMatchesAny = true
): boolean {
  if (protocol !== 'http:' && protocol !== 'https:') return false;
  let candidate: ParsedHostAuthority;
  try {
    candidate = parseHostAuthority(requestHost, protocol);
  } catch {
    return false;
  }
  const effectivePort = candidate.port ?? (protocol === 'https:' ? 443 : 80);
  return patterns.some((pattern) => {
    if (pattern.port !== undefined && pattern.port !== effectivePort) return false;
    if (pattern.port === undefined && !portlessMatchesAny && candidate.port !== undefined) return false;
    if (!pattern.wildcard) return pattern.hostname === candidate.hostname;
    return candidate.hostname !== pattern.hostname &&
      candidate.hostname.endsWith('.' + pattern.hostname);
  });
}

export function withKebabKey(key: string): string {
  return key.replaceAll('.', '-');
}

export interface BuildKeyCandidatesOptions {
  strictNamespace?: boolean;
}

export function buildKeyCandidates(
  namespace: string | undefined,
  key: string,
  options?: BuildKeyCandidatesOptions
): string[] {
  const candidates: string[] = [];
  const pushCandidate = (candidate: string): void => {
    if (!candidates.includes(candidate)) {
      candidates.push(candidate);
    }
  };

  const cleanNs = namespace?.trim();
  if (cleanNs) {
    const joined = `${cleanNs}.${key}`;
    pushCandidate(withKebabKey(joined));
    pushCandidate(joined);

    // Keep the legacy namespace-hyphen alias, but avoid probing an equivalent
    // candidate twice when it matches the kebab form of the joined key.
    const nsHyphen = withKebabKey(cleanNs);
    if (nsHyphen !== cleanNs) {
      pushCandidate(`${nsHyphen}-${key}`);
    }

    if (options?.strictNamespace) {
      return candidates;
    }
  }

  // Key as-is with kebab conversion and direct key, preserving first-seen order.
  pushCandidate(withKebabKey(key));
  pushCandidate(key);

  return candidates;
}

"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var utils_exports = {};
__export(utils_exports, {
  MAX_ACCEPT_LANGUAGE_LEN: () => MAX_ACCEPT_LANGUAGE_LEN,
  MAX_ACCEPT_LANGUAGE_RANGES: () => MAX_ACCEPT_LANGUAGE_RANGES,
  acceptedLanguageRanges: () => acceptedLanguageRanges,
  buildKeyCandidates: () => buildKeyCandidates,
  canonicalizeLocale: () => canonicalizeLocale,
  compileTrustedHosts: () => compileTrustedHosts,
  getLocaleDirection: () => getLocaleDirection,
  hasLocale: () => hasLocale,
  hostMatchesTrustedList: () => hostMatchesTrustedList,
  localeLookupCandidates: () => localeLookupCandidates,
  matchConfiguredLocale: () => matchConfiguredLocale,
  matchSupportedLocale: () => matchSupportedLocale,
  normalizeLocaleTag: () => normalizeLocaleTag,
  parseAcceptLanguage: () => parseAcceptLanguage,
  resolveAcceptLanguage: () => resolveAcceptLanguage,
  validateI18nConfig: () => validateI18nConfig,
  validateLocalePrefix: () => validateLocalePrefix,
  withKebabKey: () => withKebabKey
});
module.exports = __toCommonJS(utils_exports);
var import_path_safety = require("./path-safety.cjs");
const MAX_LOCALE_TAG_LENGTH = 64;
const MAX_ACCEPT_LANGUAGE_LEN = 4096;
const MAX_ACCEPT_LANGUAGE_RANGES = 64;
const HTTP_QVALUE = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/;
function localeDiagnosticValue(locale) {
  if (typeof locale !== "string") {
    const kind = locale === null ? "null" : typeof locale;
    return `<non-string locale: ${kind}>`;
  }
  if (locale.length > MAX_LOCALE_TAG_LENGTH) {
    return `<oversized locale: ${locale.length} code units>`;
  }
  return locale;
}
const CANONICAL_CACHE_MAX = 500;
const canonicalCache = /* @__PURE__ */ new Map();
function canonicalizeLocale(locale) {
  if (!locale || typeof locale !== "string") return void 0;
  if (locale.length > MAX_LOCALE_TAG_LENGTH) return void 0;
  if (canonicalCache.has(locale)) return canonicalCache.get(locale);
  const resolved = computeCanonicalLocale(locale);
  if (canonicalCache.size >= CANONICAL_CACHE_MAX) canonicalCache.clear();
  canonicalCache.set(locale, resolved);
  return resolved;
}
function computeCanonicalLocale(locale) {
  if (new TextEncoder().encode(locale).byteLength > MAX_LOCALE_TAG_LENGTH) return void 0;
  let raw = locale.trim();
  if (!raw) return void 0;
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    raw = raw.slice(1, -1).trim();
    if (!raw) return void 0;
  }
  const normalized = raw.replaceAll("_", "-");
  try {
    const canonical = Intl.getCanonicalLocales(normalized);
    const value = canonical[0];
    return value && value.length <= MAX_LOCALE_TAG_LENGTH ? value : void 0;
  } catch {
    return void 0;
  }
}
function normalizeLocaleTag(value) {
  return canonicalizeLocale(value);
}
const REGIONAL_PARENT_GROUPS = [
  ["en-001", "en-150 en-AG en-AI en-AU en-BB en-BM en-BS en-BW en-BZ en-CC en-CK en-CM en-CX en-CY en-DG en-DM en-ER en-FJ en-FK en-FM en-GB en-GD en-GG en-GH en-GI en-GM en-GS en-GY en-HK en-ID en-IE en-IL en-IM en-IN en-IO en-JE en-JM en-KE en-KI en-KN en-KY en-LC en-LR en-LS en-MG en-MO en-MS en-MT en-MU en-MV en-MW en-MY en-NA en-NF en-NG en-NR en-NU en-NZ en-PG en-PK en-PN en-PW en-RW en-SB en-SC en-SD en-SG en-SH en-SL en-SS en-SX en-SZ en-TC en-TK en-TO en-TT en-TV en-TZ en-UG en-VC en-VG en-VU en-WS en-ZA en-ZM en-ZW"],
  ["en-150", "en-AT en-BE en-CH en-CZ en-DE en-DK en-EE en-ES en-FI en-FR en-GE en-HU en-IT en-LT en-LV en-NL en-NO en-PL en-PT en-RO en-SE en-SI en-SK en-UA"],
  ["es-419", "es-AR es-BO es-BR es-BZ es-CL es-CO es-CR es-CU es-DO es-EC es-GT es-HN es-JP es-MX es-NI es-PA es-PE es-PR es-PY es-SV es-US es-UY es-VE"],
  ["pt-PT", "pt-AO pt-CH pt-CV pt-FR pt-GQ pt-GW pt-LU pt-MO pt-MZ pt-ST pt-TL"],
  ["zh-Hant-HK", "zh-Hant-MO"]
];
function regionalParent(tag) {
  for (const [parent, children] of REGIONAL_PARENT_GROUPS) {
    if (` ${children} `.includes(` ${tag} `)) return parent;
  }
  return void 0;
}
function likelyRegionalScript(language, region) {
  const maximized = new Intl.Locale(`${language}-${region}`).maximize();
  return maximized.language === language && maximized.region === region ? maximized.script : void 0;
}
function inferredRegionalScript(language, region) {
  const regional = likelyRegionalScript(language, region);
  return regional !== new Intl.Locale(language).maximize().script ? regional : void 0;
}
function pushRegionalParents(language, script, region, push) {
  const seen = /* @__PURE__ */ new Set();
  let currentRegion = region;
  let currentScript = script;
  while (true) {
    const ordinaryScript = likelyRegionalScript(language, currentRegion);
    const effectiveScript = currentScript ?? ordinaryScript;
    const bare = `${language}-${currentRegion}`;
    const full = effectiveScript ? `${language}-${effectiveScript}-${currentRegion}` : bare;
    if (seen.has(full)) return;
    seen.add(full);
    const parent = regionalParent(full) ?? (currentScript === void 0 || currentScript === ordinaryScript ? regionalParent(bare) : void 0);
    if (!parent) return;
    const locale = new Intl.Locale(parent);
    if (locale.language !== language || !locale.region || locale.region === currentRegion) return;
    const parentScript = locale.script ?? likelyRegionalScript(language, locale.region);
    if (effectiveScript && parentScript !== effectiveScript) return;
    if (!locale.script) {
      const inferred = inferredRegionalScript(language, locale.region);
      if (inferred) push(`${language}-${inferred}-${locale.region}`);
    }
    push(parent);
    if (!locale.script && parentScript) {
      push(`${language}-${parentScript}-${locale.region}`);
    } else if (locale.script === likelyRegionalScript(language, locale.region)) {
      push(`${language}-${locale.region}`);
    }
    currentRegion = locale.region;
    currentScript = locale.script;
  }
}
function localeVariantSuffix(locale) {
  const corePartCount = [locale.language, locale.script, locale.region].filter(Boolean).length;
  const variants = locale.baseName.split("-").slice(corePartCount);
  return variants.length > 0 ? `-${variants.join("-")}` : "";
}
function localeLookupCandidates(canonical) {
  const candidates = [];
  const pushCandidate = (candidate) => {
    if (candidate && candidate.length <= MAX_LOCALE_TAG_LENGTH && !candidates.some((item) => item.toLowerCase() === candidate.toLowerCase())) {
      candidates.push(candidate);
    }
  };
  pushCandidate(canonical);
  try {
    const locale = new Intl.Locale(canonical);
    pushCandidate(locale.baseName);
    if (!locale.language || locale.language === "und") return candidates;
    const script = locale.script === "Zzzz" ? void 0 : locale.script;
    const region = locale.region === "ZZ" ? void 0 : locale.region;
    const variantSuffix = localeVariantSuffix(locale);
    const sanitizedBase = [
      locale.language,
      script,
      region
    ].filter((part) => Boolean(part)).join("-") + variantSuffix;
    if (sanitizedBase !== locale.baseName) pushCandidate(sanitizedBase);
    const regionalScript = region ? likelyRegionalScript(locale.language, region) : void 0;
    const pushRegionalEquivalent = (suffix) => {
      if (!region || !regionalScript) return;
      if (!script) {
        pushCandidate(`${locale.language}-${regionalScript}-${region}${suffix}`);
      } else if (script === regionalScript) {
        pushCandidate(`${locale.language}-${region}${suffix}`);
      }
    };
    pushRegionalEquivalent(variantSuffix);
    const core = [locale.language, script, region].filter((part) => Boolean(part)).join("-");
    pushCandidate(core);
    pushRegionalEquivalent("");
    if (region) {
      const parentScript = script && script !== regionalScript ? script : void 0;
      pushRegionalParents(locale.language, parentScript, region, pushCandidate);
    }
    const scriptParent = script ?? regionalScript;
    if (scriptParent) pushCandidate(`${locale.language}-${scriptParent}`);
    if (script || region) pushCandidate(locale.language);
  } catch {
  }
  return candidates;
}
function matchConfiguredLocale(value, locales) {
  const canonical = canonicalizeLocale(value);
  if (!canonical) return void 0;
  return locales.find((locale) => canonicalizeLocale(locale) === canonical);
}
function matchSupportedLocale(value, locales) {
  if (!value) return void 0;
  const canonical = canonicalizeLocale(value);
  if (!canonical) return void 0;
  for (const candidate of localeLookupCandidates(canonical)) {
    const normalizedCandidate = candidate.toLowerCase();
    const matched = locales.find((loc) => {
      const locCanonical = canonicalizeLocale(loc);
      return locCanonical?.toLowerCase() === normalizedCandidate;
    });
    if (matched) return matched;
  }
  return void 0;
}
function boundedLanguageRanges(header) {
  if (typeof header !== "string" || !header || header.length > MAX_ACCEPT_LANGUAGE_LEN || new TextEncoder().encode(header).byteLength > MAX_ACCEPT_LANGUAGE_LEN) return [];
  const ranges = header.split(",");
  return ranges.length <= MAX_ACCEPT_LANGUAGE_RANGES ? ranges : [];
}
function parseQuality(value) {
  if (!HTTP_QVALUE.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return whole === "1" ? 1e3 : Number.parseInt(fraction.padEnd(3, "0"), 10);
}
function parseAcceptLanguageEntry(entry) {
  for (let index = 0; index < entry.length; index++) {
    const unit = entry.charCodeAt(index);
    if (unit > 126 || unit < 32 && unit !== 9) return null;
  }
  const segments = entry.split(";");
  const tag = segments[0].trim();
  if (!tag || tag.length > MAX_LOCALE_TAG_LENGTH) return null;
  let range = null;
  if (tag !== "*") {
    if (!/^[A-Za-z0-9_-]+$/.test(tag)) return null;
    const canonical = canonicalizeLocale(tag);
    if (!canonical || canonical.length > MAX_LOCALE_TAG_LENGTH) return null;
    range = canonical;
  }
  let qualityThousandths = 1e3;
  let qualitySeen = false;
  for (const parameter of segments.slice(1)) {
    const trimmed = parameter.trim();
    const eq = trimmed.indexOf("=");
    const name = (eq < 0 ? trimmed : trimmed.slice(0, eq)).trim();
    if (!VALID_HEADER_NAME.test(name)) return null;
    if (name.toLowerCase() !== "q") continue;
    if (eq < 0 || qualitySeen) return null;
    qualitySeen = true;
    const parsed = parseQuality(trimmed.slice(eq + 1).trim());
    if (parsed === null) return null;
    qualityThousandths = parsed;
  }
  return { range, qualityThousandths };
}
function parseAcceptLanguage(header) {
  const preferences = [];
  for (const raw of boundedLanguageRanges(header)) {
    const preference = parseAcceptLanguageEntry(raw);
    if (preference !== null) preferences.push(preference);
  }
  return preferences.sort((left, right) => right.qualityThousandths - left.qualityThousandths);
}
function acceptedLanguageRanges(header) {
  const ranges = [];
  for (const preference of parseAcceptLanguage(header)) {
    if (preference.qualityThousandths === 0 || preference.range === null) continue;
    if (!ranges.includes(preference.range)) ranges.push(preference.range);
  }
  return ranges;
}
function matchesRejectedLanguageRange(range, locale) {
  const canonicalLocale = canonicalizeLocale(locale);
  if (!canonicalLocale) return false;
  const normalizedRange = range.toLowerCase();
  const normalizedLocale = canonicalLocale.toLowerCase();
  return normalizedLocale === normalizedRange || normalizedLocale.startsWith(`${normalizedRange}-`);
}
function resolveAcceptLanguage(header, locales, preferred) {
  let bestLocale;
  let bestQuality = Number.NEGATIVE_INFINITY;
  let bestIsWildcard = false;
  let refused;
  for (const raw of boundedLanguageRanges(header)) {
    const candidate = parseAcceptLanguageEntry(raw);
    if (candidate && candidate.qualityThousandths === 0) {
      if (candidate.range !== null) {
        for (const locale of locales) {
          if (matchesRejectedLanguageRange(candidate.range, locale)) {
            (refused ??= /* @__PURE__ */ new Set()).add(locale);
          }
        }
      }
    } else if (candidate && candidate.qualityThousandths > bestQuality) {
      if (candidate.range === null) {
        bestIsWildcard = true;
        bestQuality = candidate.qualityThousandths;
        bestLocale = void 0;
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
function wildcardMatch(preferred, locales, refused) {
  const preferredMatch = preferred ? matchSupportedLocale(preferred, locales) : void 0;
  if (preferredMatch && !refused?.has(preferredMatch)) return preferredMatch;
  if (!refused) return preferredMatch ?? locales[0];
  for (const locale of locales) {
    if (!refused.has(locale)) return locale;
  }
  return void 0;
}
const LOCALE_PREFIX_MODES = ["always", "as-needed", "never"];
function isPlainRecord(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function isLocalePrefixMode(value) {
  return typeof value === "string" && LOCALE_PREFIX_MODES.some((mode) => mode === value);
}
function validateLocalePrefix(locales, localePrefix) {
  if (localePrefix === void 0) return;
  if (typeof localePrefix === "string") {
    if (!isLocalePrefixMode(localePrefix)) {
      throw new Error(
        '[next-fluent] "localePrefix" must be one of ' + LOCALE_PREFIX_MODES.map((mode2) => '"' + mode2 + '"').join(", ") + ' (received "' + String(localePrefix) + '").'
      );
    }
    return;
  }
  if (!isPlainRecord(localePrefix)) {
    throw new Error('[next-fluent] "localePrefix" must be a mode or a plain object.');
  }
  const mode = Object.hasOwn(localePrefix, "mode") ? localePrefix.mode : void 0;
  const prefixes = Object.hasOwn(localePrefix, "prefixes") ? localePrefix.prefixes : void 0;
  if (mode !== void 0 && !isLocalePrefixMode(mode)) {
    throw new Error(
      '[next-fluent] "localePrefix.mode" must be one of ' + LOCALE_PREFIX_MODES.map((item) => '"' + item + '"').join(", ") + ' (received "' + String(mode) + '").'
    );
  }
  if (prefixes === void 0) return;
  if (!isPlainRecord(prefixes)) {
    throw new Error('[next-fluent] "localePrefix.prefixes" must be a plain object.');
  }
  const effective = /* @__PURE__ */ new Map();
  for (const [locale, prefix] of Object.entries(prefixes)) {
    const supported = matchConfiguredLocale(locale, locales);
    if (!supported) {
      throw new Error(
        '[next-fluent] "localePrefix.prefixes" contains an unsupported locale: "' + locale + '".'
      );
    }
    if (typeof prefix !== "string" || !prefix.startsWith("/") || prefix.startsWith("//") || prefix.endsWith("/") || // eslint-disable-next-line no-control-regex -- reject control characters and URL delimiters in locale prefixes
    /[?#\\\u0000-\u001f\u007f]/.test(prefix) || prefix.split("/").slice(1).some((segment) => segment === "")) {
      throw new Error(
        '[next-fluent] "localePrefix.prefixes.' + locale + '" must be an absolute path without a trailing slash or repeated separators (received ' + JSON.stringify(prefix) + ")."
      );
    }
    if ((0, import_path_safety.hasUnsafePathSegment)(prefix)) {
      throw new Error(
        '[next-fluent] "localePrefix.prefixes.' + locale + '" must not contain traversal or encoded separator segments (received ' + JSON.stringify(prefix) + ")."
      );
    }
    if (!effective.has(supported)) effective.set(supported, prefix);
  }
  const seen = /* @__PURE__ */ new Set();
  for (const locale of locales) {
    const prefix = effective.get(locale) ?? "/" + locale;
    const identity = prefix.toLowerCase();
    if (seen.has(identity)) {
      throw new Error("[next-fluent] Duplicate locale prefix: " + prefix);
    }
    for (const other of seen) {
      if (other.startsWith(identity + "/") || identity.startsWith(other + "/")) {
        throw new Error("[next-fluent] Ambiguous locale prefixes: " + identity + " and " + other);
      }
    }
    seen.add(identity);
  }
}
const VALID_COOKIE_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const VALID_HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
function hasLocale(locales, locale) {
  return matchSupportedLocale(locale ?? void 0, locales) !== void 0;
}
const RTL_SCRIPTS = /* @__PURE__ */ new Set([
  "Adlm",
  "Arab",
  "Armi",
  "Avst",
  "Chrs",
  "Cprt",
  "Elym",
  "Gara",
  "Hatr",
  "Hebr",
  "Hung",
  "Khar",
  "Lydi",
  "Mand",
  "Mani",
  "Mend",
  "Merc",
  "Mero",
  "Narb",
  "Nbat",
  "Nkoo",
  "Orkh",
  "Ougr",
  "Palm",
  "Phli",
  "Phlp",
  "Phnx",
  "Prti",
  "Rohg",
  "Samr",
  "Sarb",
  "Sidt",
  "Sogd",
  "Sogo",
  "Syrc",
  "Thaa",
  "Yezi"
]);
function getLocaleDirection(locale) {
  const canonical = canonicalizeLocale(locale);
  if (!canonical) return "ltr";
  try {
    const tag = new Intl.Locale(canonical);
    const explicitScript = tag.script;
    if (explicitScript && explicitScript !== "Zzzz") {
      return RTL_SCRIPTS.has(explicitScript) ? "rtl" : "ltr";
    }
    if (!tag.language || tag.language === "und") return "ltr";
    const region = tag.region === "ZZ" ? void 0 : tag.region;
    const base = region ? `${tag.language}-${region}` : tag.language;
    const likely = new Intl.Locale(base).maximize().script;
    return likely && RTL_SCRIPTS.has(likely) ? "rtl" : "ltr";
  } catch {
    return "ltr";
  }
}
function isDenseArray(value) {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (!descriptor || !("value" in descriptor)) return false;
  }
  return true;
}
function validateI18nConfig(options) {
  if (!options || !Array.isArray(options.locales) || options.locales.length === 0) {
    throw new Error('[next-fluent] "locales" must be a non-empty array.');
  }
  if (!isDenseArray(options.locales)) {
    throw new Error('[next-fluent] "locales" must be a dense non-empty array.');
  }
  const canonicalLocales = /* @__PURE__ */ new Set();
  for (const loc of options.locales) {
    const canonical = canonicalizeLocale(typeof loc === "string" ? loc : void 0);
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
      `[next-fluent] "defaultLocale" ("${options.defaultLocale}") must be included in "locales" [${options.locales.join(", ")}].`
    );
  }
  validateLocalePrefix(options.locales, options.localePrefix);
  if (options.cookieName !== void 0 && (typeof options.cookieName !== "string" || !VALID_COOKIE_NAME.test(options.cookieName))) {
    throw new Error(
      `[next-fluent] "cookieName" must be a valid HTTP cookie name (received ${JSON.stringify(options.cookieName)}).`
    );
  }
  if (options.headerName !== void 0 && (typeof options.headerName !== "string" || !VALID_HEADER_NAME.test(options.headerName))) {
    throw new Error(
      `[next-fluent] "headerName" must be a valid HTTP header name (received ${JSON.stringify(options.headerName)}).`
    );
  }
}
function invalidTrustedHost() {
  throw new Error(
    '[next-fluent] Invalid "trustedHosts" entry. Use a hostname, an optional numeric port, or a *.example.com subdomain wildcard without a scheme or path.'
  );
}
function explicitHostPort(authority) {
  let portText;
  if (authority.startsWith("[")) {
    const closingBracket = authority.indexOf("]");
    if (closingBracket < 0) return invalidTrustedHost();
    const suffix = authority.slice(closingBracket + 1);
    if (!suffix) return void 0;
    if (!suffix.startsWith(":")) return invalidTrustedHost();
    portText = suffix.slice(1);
  } else {
    const colon = authority.lastIndexOf(":");
    if (colon < 0) return void 0;
    if (authority.indexOf(":") !== colon) return invalidTrustedHost();
    portText = authority.slice(colon + 1);
  }
  if (!portText || !/^\d{1,5}$/.test(portText)) return invalidTrustedHost();
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) return invalidTrustedHost();
  return port;
}
function parseHostAuthority(authority, protocol) {
  if (typeof authority !== "string" || authority.length === 0 || authority.length > 320 || authority.trim() !== authority || /[\s/?#@\\,]/.test(authority)) return invalidTrustedHost();
  const port = explicitHostPort(authority);
  let parsed;
  try {
    parsed = new URL(protocol + "//" + authority);
  } catch {
    return invalidTrustedHost();
  }
  if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    return invalidTrustedHost();
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname) return invalidTrustedHost();
  if (!(hostname.startsWith("[") && hostname.endsWith("]"))) {
    const labels = hostname.split(".");
    if (hostname.length > 253 || labels.some(
      (label) => label.length === 0 || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
    )) return invalidTrustedHost();
  }
  return { hostname, ...port === void 0 ? {} : { port } };
}
function compileTrustedHosts(value) {
  if (value === void 0) return void 0;
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('[next-fluent] "trustedHosts" must be a non-empty array of host names.');
  }
  const entries = value;
  const patterns = [];
  const seen = /* @__PURE__ */ new Set();
  for (let index = 0; index < entries.length; index++) {
    if (!Object.hasOwn(entries, index) || typeof entries[index] !== "string") {
      throw new Error('[next-fluent] "trustedHosts" must contain only non-empty host names.');
    }
    const raw = entries[index];
    const wildcard = raw.startsWith("*.");
    if (raw.includes("*") && !wildcard) return invalidTrustedHost();
    const authority = wildcard ? raw.slice(2) : raw;
    const parsed = parseHostAuthority(authority, "http:");
    const isIpv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(parsed.hostname);
    if (wildcard && (parsed.hostname.startsWith("[") || isIpv4 || !parsed.hostname.includes("."))) return invalidTrustedHost();
    const key = (wildcard ? "*." : "") + parsed.hostname + ":" + (parsed.port ?? "*");
    if (seen.has(key)) {
      throw new Error('[next-fluent] "trustedHosts" contains duplicate host entries after normalization.');
    }
    seen.add(key);
    patterns.push(Object.freeze({ ...parsed, wildcard }));
  }
  return Object.freeze(patterns);
}
function hostMatchesTrustedList(requestHost, protocol, patterns, portlessMatchesAny = true) {
  if (protocol !== "http:" && protocol !== "https:") return false;
  let candidate;
  try {
    candidate = parseHostAuthority(requestHost, protocol);
  } catch {
    return false;
  }
  const effectivePort = candidate.port ?? (protocol === "https:" ? 443 : 80);
  return patterns.some((pattern) => {
    if (pattern.port !== void 0 && pattern.port !== effectivePort) return false;
    if (pattern.port === void 0 && !portlessMatchesAny && candidate.port !== void 0) return false;
    if (!pattern.wildcard) return pattern.hostname === candidate.hostname;
    return candidate.hostname !== pattern.hostname && candidate.hostname.endsWith("." + pattern.hostname);
  });
}
function withKebabKey(key) {
  return key.replaceAll(".", "-");
}
function buildKeyCandidates(namespace, key, options) {
  const candidates = [];
  const pushCandidate = (candidate) => {
    if (!candidates.includes(candidate)) {
      candidates.push(candidate);
    }
  };
  const cleanNs = namespace?.trim();
  if (cleanNs) {
    const joined = `${cleanNs}.${key}`;
    pushCandidate(withKebabKey(joined));
    pushCandidate(joined);
    const nsHyphen = withKebabKey(cleanNs);
    if (nsHyphen !== cleanNs) {
      pushCandidate(`${nsHyphen}-${key}`);
    }
    if (options?.strictNamespace) {
      return candidates;
    }
  }
  pushCandidate(withKebabKey(key));
  pushCandidate(key);
  return candidates;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  MAX_ACCEPT_LANGUAGE_LEN,
  MAX_ACCEPT_LANGUAGE_RANGES,
  acceptedLanguageRanges,
  buildKeyCandidates,
  canonicalizeLocale,
  compileTrustedHosts,
  getLocaleDirection,
  hasLocale,
  hostMatchesTrustedList,
  localeLookupCandidates,
  matchConfiguredLocale,
  matchSupportedLocale,
  normalizeLocaleTag,
  parseAcceptLanguage,
  resolveAcceptLanguage,
  validateI18nConfig,
  validateLocalePrefix,
  withKebabKey
});

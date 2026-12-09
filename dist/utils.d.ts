import type { LocalePrefixConfig } from './types.js';
export declare const MAX_ACCEPT_LANGUAGE_LEN = 4096;
export declare const MAX_ACCEPT_LANGUAGE_RANGES = 64;
export declare function canonicalizeLocale(locale?: string | null): string | undefined;
export declare function normalizeLocaleTag(value?: string | null): string | undefined;
export declare function localeLookupCandidates(canonical: string): string[];
/** Exact configured locale identity, without language negotiation or parent fallback. */
export declare function matchConfiguredLocale(value: string | null | undefined, locales: readonly string[]): string | undefined;
export declare function matchSupportedLocale(value: string | null | undefined, locales: readonly string[]): string | undefined;
export interface AcceptLanguagePreference {
    /** Canonical complete locale, or null for the wildcard. */
    readonly range: string | null;
    /** Quality as exact integer thousandths. */
    readonly qualityThousandths: number;
}
/** Parses bounded preferences in descending quality, preserving source order for ties. */
export declare function parseAcceptLanguage(header: string | null | undefined): AcceptLanguagePreference[];
/** Returns distinct positive, non-wildcard canonical locales in quality order. */
export declare function acceptedLanguageRanges(header: string | null | undefined): string[];
export declare function resolveAcceptLanguage(header: string | null | undefined, locales: readonly string[], preferred?: string): string | undefined;
export interface BaseI18nConfig {
    locales: readonly string[];
    defaultLocale: string;
    localePrefix?: LocalePrefixConfig;
    cookieName?: string;
    headerName?: string;
    loadMessages?: unknown;
}
/** Throws on malformed `localePrefix` maps so misconfiguration fails at boot. */
export declare function validateLocalePrefix(locales: readonly string[], localePrefix?: LocalePrefixConfig): void;
/** Type guard for "is this value one of the configured locales". */
export declare function hasLocale(locales: readonly string[], locale: string | null | undefined): locale is string;
/** Writing direction a locale is rendered in. */
export type LocaleDirection = 'ltr' | 'rtl';
/**
 * Return the direction of the explicit script or, when absent, the likely
 * script supplied by Intl.Locale. Unknown and invalid locale tags are LTR.
 * This works without the optional Intl.Locale text information APIs and
 * respects alternate scripts, e.g. ar-Latn and az-Arab.
 */
export declare function getLocaleDirection(locale: string): LocaleDirection;
export declare function validateI18nConfig(options: BaseI18nConfig): void;
export interface TrustedHostPattern {
    readonly hostname: string;
    readonly port?: number;
    readonly wildcard: boolean;
}
/** Validates and compiles the Host allow-list once when middleware is created. */
export declare function compileTrustedHosts(value: unknown): readonly TrustedHostPattern[] | undefined;
/** Checks a parsed request Host against a previously validated allow-list. */
export declare function hostMatchesTrustedList(requestHost: string, protocol: string, patterns: readonly TrustedHostPattern[], portlessMatchesAny?: boolean): boolean;
export declare function withKebabKey(key: string): string;
export interface BuildKeyCandidatesOptions {
    strictNamespace?: boolean;
}
export declare function buildKeyCandidates(namespace: string | undefined, key: string, options?: BuildKeyCandidatesOptions): string[];

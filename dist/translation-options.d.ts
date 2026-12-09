import { type MessageSource } from './catalog.js';
import type { FluentFunction, RichTranslationValues } from './types.js';
interface TranslationOptions {
    messages?: MessageSource;
    fallbackMessages?: MessageSource;
    fallbackLocale?: string;
    fallbackLocales?: readonly string[];
    defaultTranslationValues?: RichTranslationValues;
    functions?: Record<string, FluentFunction>;
}
/** Validate a single fallback tag without changing its loader-facing spelling. */
export declare function validateFallbackLocale(value: unknown): string | undefined;
/** Validate own entries before copying: slice() can materialize inherited
 * entries or invoke a caller-supplied array species. */
export declare function snapshotFallbackLocales(value: unknown): readonly string[] | undefined;
/** Copy the caller's function map while keeping one stable private cache identity. */
export declare function snapshotFluentFunctions(functions: Record<string, FluentFunction> | undefined): Record<string, FluentFunction> | undefined;
/** Copy Date-valued defaults so neither the caller nor a sibling can mutate them. */
export declare function snapshotRichTranslationValues(values: RichTranslationValues | undefined): RichTranslationValues | undefined;
/**
 * Snapshot caller-owned translation data before any asynchronous locale or
 * request-config lookup. Strings are immutable; JSON catalogs are serialized
 * to FTL now; arrays and default values get independent copies, including Date
 * values nested in the defaults map.
 */
export declare function snapshotTranslationOptions<T extends TranslationOptions>(options: T): T;
export {};

import React from 'react';
import type { FluentBundle, FluentFunction } from '@fluent/bundle';
import type { FormattedMessageProps, Formatter, Formats, GetMessageFallbackFn, NamespaceArgs, NamespaceAttributeArgs, NamespaceKeys, OnErrorFn, RichTranslationValues, Translations } from './types.js';
import { type MessageSource } from './catalog.js';
import { createFormatter } from './formatter.js';
import type { LocalizedLinkConfig, NavigationHref } from './types.js';
export type { FormattedMessageProps };
export { createFormatter };
interface FluentContextValue {
    locale?: string;
    bundle: FluentBundle | null;
    messages?: MessageSource;
    fallbackLocale?: string;
    fallbackBundle: FluentBundle | null;
    fallbackBundles?: readonly FluentBundle[];
    timeZone?: string;
    now?: number;
    functions?: Record<string, FluentFunction>;
    defaultTranslationValues?: RichTranslationValues;
    debug?: boolean;
    strictNamespace?: boolean;
    formats?: Formats;
    onError?: OnErrorFn;
    getMessageFallback?: GetMessageFallbackFn;
}
export interface FluentProviderProps {
    locale: string;
    /** FTL text, an array of FTL sources, a JSON catalog, or a `FluentBundle`. */
    messages: MessageSource | FluentBundle;
    fallbackLocale?: string;
    fallbackMessages?: MessageSource | FluentBundle;
    /** Serializable additional fallback catalogs, in priority order. */
    fallbackCatalogs?: readonly {
        locale: string;
        messages: MessageSource;
    }[];
    fallbackBundles?: FluentBundle | readonly FluentBundle[];
    timeZone?: string;
    now?: Date;
    functions?: Record<string, FluentFunction>;
    defaultTranslationValues?: RichTranslationValues;
    debug?: boolean;
    /** Only resolve `namespace.key` candidates (mirrors the server option). */
    strictNamespace?: boolean;
    /** Named `Intl` presets used by `useFormatter()`. */
    formats?: Formats;
    /** Disable Fluent's bidi isolates so `t()` is safe in non-HTML sinks. */
    useIsolating?: boolean;
    /** Client-side error reporting (define inside a `'use client'` wrapper). */
    onError?: OnErrorFn;
    /** Client-side fallback rendering (define inside a `'use client'` wrapper). */
    getMessageFallback?: GetMessageFallbackFn;
    children: React.ReactNode;
}
export declare function FluentProvider({ locale, messages, fallbackLocale, fallbackMessages, fallbackCatalogs, fallbackBundles, timeZone, now, functions, defaultTranslationValues, debug, strictNamespace, formats, useIsolating, onError, getMessageFallback, children, }: FluentProviderProps): React.FunctionComponentElement<React.ProviderProps<FluentContextValue>>;
export declare function useLocale(defaultLocale?: string): string;
export declare function useTimeZone(): string;
/** Raw catalog (FTL text) provided to the current `FluentProvider`. */
export declare function useMessages(): MessageSource | undefined;
export declare function useFormatter(): Formatter;
export declare function useNow(options?: {
    updateInterval?: number;
}): Date;
export declare function useTranslations<Namespace extends string>(namespace: Namespace): Translations<NamespaceKeys<Namespace>, NamespaceArgs<Namespace>, NamespaceAttributeArgs<Namespace>>;
export declare function useTranslations(): Translations;
export declare function FormattedMessage({ id, args, values, fallback, className, as: Component, }: FormattedMessageProps): React.ReactNode;
export declare const LocalizedLink: React.ForwardRefExoticComponent<Omit<Omit<Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, keyof import("next/link.js").LinkProps<any>> & import("next/link.js").LinkProps<any> & {
    children?: React.ReactNode | undefined;
} & React.RefAttributes<HTMLAnchorElement>, "ref">, "href" | "locale"> & {
    navConfig: LocalizedLinkConfig;
    href: NavigationHref;
    locale?: string;
    forcePrefix?: boolean;
} & React.RefAttributes<HTMLAnchorElement>>;

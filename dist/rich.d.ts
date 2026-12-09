import React from 'react';
import type { RichTranslationValues } from './types.js';
export declare const REACT_ELEMENT_TOKEN_PREFIX = "\uE000NF_EL_";
export declare const REACT_ELEMENT_TOKEN_SUFFIX = "_\uE001";
export declare function createReactElementToken(key: string): string;
/**
 * Per-format provenance: only complete tags from catalog text and actual
 * React element arguments become markers. Formatted user strings (including
 * strings returned by functions) are never interpreted as raw markup.
 */
export declare function createRichMarkupContext(): {
    tags: string[];
    elements: React.ReactElement<unknown, string | React.JSXElementConstructor<any>>[];
    pattern: () => RegExp;
    markCatalogText(text: string): string;
    markElement(element: React.ReactElement): string;
    restore(text: string): string;
    plain(text: string): string;
};
export type RichMarkupContext = ReturnType<typeof createRichMarkupContext>;
/**
 * Removes rich-text markers (React element tokens and `<tag>` markup) from a
 * formatted message, leaving readable plain text. Bidi isolation marks are
 * removed too: the result is meant for attributes, not for HTML text nodes.
 */
export declare function stripRichText(text: string): string;
/**
 * Parses a formatted string containing markup tags (e.g. `<link>text</link>`, `<br/>`, `<br>`)
 * and embedded React element tokens, mapping them to React elements or tag render functions in `values`.
 */
export declare function parseRichText(text: string, values?: RichTranslationValues, markup?: RichMarkupContext): React.ReactNode;

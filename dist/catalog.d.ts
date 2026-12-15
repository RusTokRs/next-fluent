/**
 * JSON catalog support.
 *
 * Fluent catalogs are `.ftl` text, but a lot of tooling (translation vendors,
 * CMS exports, existing i18n setups) speaks JSON. Accepting a plain object
 * wherever FTL text is accepted makes migration a copy-paste instead of a
 * rewrite: next-intl users can hand over their `en.json` unchanged.
 *
 * Mapping rules:
 * - Nested objects become namespaced ids joined with `-`
 *   (`{ nav: { home } }` → `nav-home`, addressable as `t('nav.home')`).
 * - `{$count}` / `{count}` placeholders become Fluent variables (`{ $count }`).
 * - A `""` key holds the message value; its siblings become attributes, so
 *   JSON can express `.label` / `.aria-label`.
 */
/** Anything accepted where a catalog is expected. */
export type MessageSource = string | readonly string[] | JsonCatalog;
export type JsonCatalog = Record<string, unknown>;
/** Type guard distinguishing a JSON catalog from a `FluentBundle` instance. */
export declare function isJsonCatalog(value: unknown): value is JsonCatalog;
export declare function isFluentSourceArray(value: unknown): value is readonly string[];
/**
 * Removes a leading UTF-8 byte-order mark from catalog text.
 *
 * Neither Fluent parser treats U+FEFF as whitespace, so a catalog saved by a
 * Windows editor (or produced by a tool that emits a BOM) silently loses its
 * *first* message: the parser skips the line and only the remaining entries show
 * up. JSON.parse strips the mark, `fs.readFileSync(path, 'utf8')` does not, so
 * the robust place to remove it is here — in the shared funnel every catalog
 * source passes through.
 */
export declare function stripCatalogBom(source: string): string;
/** Renders a value as an inline pattern or an indented block pattern. */
export declare function renderFluentPattern(text: string): string;
/** Guards against a stack overflow turning into an opaque crash. */
export declare const MAX_JSON_DEPTH = 32;
/** Read only enumerable own data properties; a JSON catalog is data, not code. */
export declare function jsonCatalogEntries(value: JsonCatalog): [string, unknown][];
/** Converts a JSON catalog object into FTL source. */
export declare function jsonToFluent(catalog: unknown): string;
/**
 * Normalizes any accepted catalog shape to what a `FluentBundle` can consume.
 * JSON objects are converted; FTL arrays become independent data snapshots.
 */
export declare function toFluentSource(messages: MessageSource): string | readonly string[];

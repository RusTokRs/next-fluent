/*! Adapted from Project Fluent, @fluent/bundle 0.19.1 (resolver.ts, scope.ts).
 * Copyright Project Fluent contributors; Apache-2.0.
 * Upstream: https://github.com/projectfluent/fluent.js/tree/%40fluent/bundle%400.19.1/fluent-bundle/src
 * See src/FLUENT-UPSTREAM-LICENSE.txt and src/FLUENT-UPSTREAM-NOTICE.txt.
 * Local modifications: restore nested term frames in finally; share the
 * installed parser/types/memoizer; avoid entering failed term calls;
 * bound work, expression depth, placeables and UTF-8 buffers.
 */
/**
 * The role of the Fluent resolver is to format a `Pattern` to an instance of
 * `FluentValue`. For performance reasons, primitive strings are considered
 * such instances, too.
 *
 * Translations can contain references to other messages or variables,
 * conditional logic in form of select expressions, traits which describe their
 * grammatical features, and can use Fluent builtins which make use of the
 * `Intl` formatters to format numbers and dates into the bundle's languages.
 * See the documentation of the Fluent syntax for more information.
 *
 * In case of errors the resolver will try to salvage as much of the
 * translation as possible. In rare situations where the resolver didn't know
 * how to recover from an error it will return an instance of `FluentNone`.
 *
 * All expressions resolve to an instance of `FluentValue`. The caller should
 * use the `toString` method to convert the instance to a native value.
 *
 * Functions in this file pass around an instance of the `Scope` class, which
 * stores the data required for successful resolution and error recovery.
 */
import { FluentBundle, type FluentVariable, type FluentResource } from '@fluent/bundle';
type Pattern = NonNullable<FluentResource['body'][number]['value']>;
export declare const SELECT_GUARD = "#next-fluent-numeric-selector";
export declare const VALUE_GUARD = "#next-fluent-required-value";
/** Only library-created bundles use this pinned resolver patch. */
export declare class ScopedFluentBundle extends FluentBundle {
    private sharedCatalog;
    /** @internal Published source-aware snapshots must not be modified. */
    sealSharedCatalog(): void;
    addResource(...args: Parameters<FluentBundle['addResource']>): ReturnType<FluentBundle['addResource']>;
    formatPattern(pattern: Pattern, args?: Record<string, FluentVariable> | null, errors?: Error[] | null): string;
}
export {};

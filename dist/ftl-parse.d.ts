import { Resource, Visitor, type Message, type MessageReference, type TermReference, type VariableReference } from '@fluent/syntax';
import { FluentError } from './errors.js';
/**
 * Parses FTL, turning the parser's stack overflow into an actionable error.
 *
 * `@fluent/syntax` recurses once per nesting level, so a message with a few
 * thousand nested placeables exhausts the stack. Without this the CLI reports a
 * bare "Maximum call stack size exceeded" with no hint about the cause or the
 * catalog it came from.
 *
 * Node-only: it pulls in the full FTL parser and must never reach a browser
 * entry point.
 */
export declare function parseFtl(source: string, context: string): Resource;
/**
 * Each runtime FluentResource is parsed independently. Concatenating source
 * strings first would let a continuation line cross resource boundaries and
 * would leave BOMs on subsequent resources.
 */
export declare function parseFtlSources(source: string | readonly string[], context: string): Resource;
/** Runtime addResource({allowOverrides:true}) replaces the entire message. */
export declare function effectiveMessages(resource: Resource): Map<string, Message>;
/** A `Junk` entry: text the parser could not read as a message or term. */
export interface JunkEntry {
    /**
     * The message or term id the junk text starts with (`foo = broken {` or
     * `-brand = broken {`), when it looks like a declaration at all.
     */
    id?: string;
    /** First line of the unreadable text, trimmed, for the error message. */
    snippet: string;
}
/**
 * Collects the parser's `Junk` entries.
 *
 * `parse()` does not throw on unreadable input — it drops the text into a
 * `Junk` node and returns a resource missing that message. Tools that turn a
 * catalog into something else (type declarations, pruned payloads, pseudo
 * locales) would then silently emit an incomplete artifact, so they need a way
 * to notice.
 */
export declare function junkEntries(resource: Resource): JunkEntry[];
/** Error describing unreadable catalog entries, with their first lines. */
export declare function unparsableCatalogError(entries: readonly JunkEntry[], context: string): FluentError;
export declare class PatternReferences extends Visitor {
    readonly references: Set<string>;
    readonly variables: Set<string>;
    visitMessageReference(node: MessageReference): void;
    visitTermReference(node: TermReference): void;
    visitVariableReference(node: VariableReference): void;
}
export declare function buildReferenceGraph(resource: Resource): Map<string, PatternReferences>;
/**
 * Compute the caller schema once per strongly connected component (SCC).
 * Terms have their own local scope, so only public message edges propagate
 * variables. Missing targets and cycles remain separate checker diagnostics.
 */
export declare function resolveCallerSchemas(graph: ReadonlyMap<string, PatternReferences>, locale?: string): Map<string, ReadonlySet<string>>;
export interface PatternAdmissionIssue {
    kind: 'invalid-number' | 'duplicate-variant' | 'invalid-call';
    key: string;
    message: string;
}
/** Check authored syntax before the lightweight runtime parser loses spelling. */
export declare function collectPatternAdmissionIssues(resource: Resource): PatternAdmissionIssue[];

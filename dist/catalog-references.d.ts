import { type Message, type Resource, type Term } from '@fluent/syntax';
import { FluentError } from './errors';
export interface FluentReference {
    kind: 'message' | 'term';
    id: string;
    attribute?: string;
}
export interface CatalogReferenceProblem {
    /** Message or term whose pattern contains the unresolved reference. */
    sourceId: string;
    /** Human-readable, actionable description. */
    message: string;
}
/** Collects message and term references from a single effective entry. */
export declare function collectFluentReferences(entry: Message | Term): FluentReference[];
/** Runtime resource overrides are last-definition-wins for terms too. */
export declare function effectiveTerms(resource: Resource): Map<string, Term>;
/**
 * Finds unresolved references in effective catalog entries.
 *
 * Resource arrays are parsed independently and then merged by the runtime.
 * This validator follows the same last-definition-wins view, so an obsolete
 * reference in an overridden message does not create a false positive.
 * References to declarations already represented by a parser Junk node are
 * suppressed here: the parse diagnostic is the root cause and should not be
 * accompanied by a misleading missing-reference cascade.
 */
export declare function findCatalogReferenceProblems(resource: Resource, entries?: readonly (Message | Term)[], options?: {
    includeTerms?: boolean;
}): CatalogReferenceProblem[];
/** Turns unresolved references into a structured error for fail-closed loaders. */
export declare function unresolvedCatalogReferencesError(problems: readonly CatalogReferenceProblem[], context: string): FluentError;

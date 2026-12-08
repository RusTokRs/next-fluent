import { type Message, type Resource, type Term } from '@fluent/syntax';
import { FluentError } from './errors';
export interface FluentReference {
    kind: 'message' | 'term';
    id: string;
    attribute?: string;
}
export interface CatalogReferenceProblem {
    kind: 'missing-reference' | 'cyclic-reference';
    /** Message or term whose pattern contains the invalid reference. */
    sourceId: string;
    /** Human-readable, actionable description. */
    message: string;
}
/** Collects message and term references from a single effective entry. */
export declare function collectFluentReferences(entry: Message | Term): FluentReference[];
/** Runtime resource overrides are last-definition-wins for terms too. */
export declare function effectiveTerms(resource: Resource): Map<string, Term>;
/**
 * Finds missing references and cycles in effective catalog entries.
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
/** Turns invalid Fluent references and cycles into a structured loader error. */
export declare function invalidCatalogReferencesError(problems: readonly CatalogReferenceProblem[], context: string): FluentError;

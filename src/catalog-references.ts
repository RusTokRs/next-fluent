import {
  Visitor,
  type Message,
  type MessageReference,
  type Resource,
  type Term,
  type TermReference,
} from '@fluent/syntax';
import { FluentError, FluentErrorCode } from './errors';
import { effectiveMessages, junkEntries } from './ftl-parse';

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

type ProblemKind =
  | 'message'
  | 'message-attribute'
  | 'message-value'
  | 'term'
  | 'term-attribute'
  | 'term-value';

class ReferenceCollector extends Visitor {
  readonly references: FluentReference[] = [];

  visitMessageReference(node: MessageReference): void {
    if (node.id?.name) {
      this.references.push({
        kind: 'message',
        id: node.id.name,
        attribute: node.attribute?.name ?? undefined,
      });
    }
    this.genericVisit(node);
  }

  visitTermReference(node: TermReference): void {
    if (node.id?.name) {
      this.references.push({
        kind: 'term',
        id: node.id.name,
        attribute: node.attribute?.name ?? undefined,
      });
    }
    this.genericVisit(node);
  }
}

/** Collects message and term references from a single effective entry. */
export function collectFluentReferences(entry: Message | Term): FluentReference[] {
  const collector = new ReferenceCollector();
  collector.visit(entry);
  return collector.references;
}

/** Runtime resource overrides are last-definition-wins for terms too. */
export function effectiveTerms(resource: Resource): Map<string, Term> {
  const terms = new Map<string, Term>();
  for (const entry of resource.body) {
    if (entry.type === 'Term') terms.set(entry.id.name, entry);
  }
  return terms;
}

function effectiveTerms(resource: Resource): Map<string, Term> {
  const terms = new Map<string, Term>();
  for (const entry of resource.body) {
    if (entry.type === 'Term') terms.set(entry.id.name, entry);
  }
  return terms;
}

function sourceId(entry: Message | Term): string {
  return entry.type === 'Term' ? '-' + entry.id.name : entry.id.name;
}

function describeProblem(
  source: string,
  kind: ProblemKind,
  target: string,
  attribute?: string
): string {
  switch (kind) {
    case 'message':
      return '"' + source + '" references missing message "' + target + '".';
    case 'message-attribute':
      return '"' + source + '" references missing attribute ".' + attribute + '" on message "' + target + '".';
    case 'message-value':
      return '"' + source + '" references message "' + target + '" which has no value.';
    case 'term':
      return '"' + source + '" references missing term "' + target + '".';
    case 'term-attribute':
      return '"' + source + '" references missing attribute ".' + attribute + '" on term "' + target + '".';
    case 'term-value':
      return '"' + source + '" references term "' + target + '" which has no value.';
  }
}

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
export function findCatalogReferenceProblems(
  resource: Resource,
  entries?: readonly (Message | Term)[],
  options: { includeTerms?: boolean } = {}
): CatalogReferenceProblem[] {
  const messages = effectiveMessages(resource);
  const terms = effectiveTerms(resource);
  const unreadableIds = new Set(
    junkEntries(resource)
      .map((entry) => entry.id)
      .filter((id): id is string => id !== undefined)
  );
  const candidates = entries ?? [...messages.values(), ...terms.values()];
  const problems: CatalogReferenceProblem[] = [];
  const seen = new Set<string>();

  for (const entry of candidates) {
    const source = sourceId(entry);
    for (const reference of collectFluentReferences(entry)) {
      if (reference.kind === 'term' && options.includeTerms === false) continue;

      const targetId = reference.kind === 'term' ? '-' + reference.id : reference.id;
      const target = reference.kind === 'term'
        ? terms.get(reference.id)
        : messages.get(reference.id);
      let kind: ProblemKind | undefined;

      if (!target) {
        if (unreadableIds.has(targetId)) continue;
        kind = reference.kind;
      } else if (reference.attribute) {
        const hasAttribute = target.attributes.some(
          (attribute) => attribute.id.name === reference.attribute
        );
        if (!hasAttribute) {
          kind = reference.kind === 'message' ? 'message-attribute' : 'term-attribute';
        }
      } else if (!target.value) {
        kind = reference.kind === 'message' ? 'message-value' : 'term-value';
      }

      if (!kind) continue;
      const message = describeProblem(source, kind, targetId, reference.attribute);
      const signature = source + '\0' + message;
      if (seen.has(signature)) continue;
      seen.add(signature);
      problems.push({ kind: 'missing-reference', sourceId: source, message });
    }
  }

  // Fluent detects recursion only when the affected placeable is formatted.
  // Build a graph for the entries being checked so catalogs can fail earlier.
  const entriesByKey = new Map<string, Message | Term>();
  for (const entry of candidates) {
    const key = entry.type === 'Term' ? 'term:' + entry.id.name : 'message:' + entry.id.name;
    entriesByKey.set(key, entry);
  }
  const edges = new Map<string, string[]>();
  for (const [key, entry] of entriesByKey) {
    const targets: string[] = [];
    for (const reference of collectFluentReferences(entry)) {
      if (reference.kind === 'term' && options.includeTerms === false) continue;
      const target = reference.kind === 'term'
        ? terms.get(reference.id)
        : messages.get(reference.id);
      const hasTargetPattern = target && (
        reference.attribute
          ? target.attributes.some((attribute) => attribute.id.name === reference.attribute)
          : Boolean(target.value)
      );
      const targetKey = reference.kind + ':' + reference.id;
      if (hasTargetPattern && entriesByKey.has(targetKey)) targets.push(targetKey);
    }
    edges.set(key, targets);
  }

  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const seenCycles = new Set<string>();
  const labelForKey = (key: string) => {
    const separator = key.indexOf(':');
    return key.startsWith('term:') ? '-' + key.slice(separator + 1) : key.slice(separator + 1);
  };
  const visit = (key: string) => {
    const current = state.get(key) ?? 0;
    if (current === 2) return;
    if (current === 1) {
      const start = stack.indexOf(key);
      const cycle = stack.slice(start);
      const rotations = cycle.map((_, index) =>
        cycle.slice(index).concat(cycle.slice(0, index)).join('|')
      );
      const signature = rotations.sort()[0];
      if (!seenCycles.has(signature)) {
        seenCycles.add(signature);
        const labels = cycle.concat(key).map(labelForKey);
        const source = labels[0];
        problems.push({
          kind: 'cyclic-reference',
          sourceId: source,
          message: 'Cyclic Fluent reference: ' + labels.map((label) => '"' + label + '"').join(' -> ') + '.',
        });
      }
      return;
    }

    state.set(key, 1);
    stack.push(key);
    for (const target of edges.get(key) ?? []) visit(target);
    stack.pop();
    state.set(key, 2);
  };

  for (const key of entriesByKey.keys()) visit(key);
  return problems;
}

/** Turns invalid Fluent references and cycles into a structured loader error. */
export function invalidCatalogReferencesError(
  problems: readonly CatalogReferenceProblem[],
  context: string
): FluentError {
  const count = problems.length;
  const verb = count === 1 ? 'contains' : 'contain';
  return new FluentError({
    code: FluentErrorCode.INVALID_ARGUMENT,
    key: problems[0]?.sourceId ?? '<catalog>',
    message:
      '[next-fluent] ' + context + ' ' + verb + ' ' +
      count + ' invalid Fluent reference issue' + (count === 1 ? '' : 's') + ': ' +
      problems.map((problem) => problem.message).join('; '),
  });
}

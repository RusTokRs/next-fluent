import { parse, Resource, Visitor, type Message, type MessageReference, type TermReference, type VariableReference, type Pattern } from '@fluent/syntax';
import { FluentError, FluentErrorCode } from './errors';
import { stripCatalogBom } from './catalog';
import { checkFtlDepth, checkSourceEnvelope } from './catalog-limits';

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
export function parseFtl(source: string, context: string): Resource {
  const normalized = stripCatalogBom(source);
  checkSourceEnvelope(normalized);
  try {
    checkFtlDepth(normalized);
    return parse(normalized, { withSpans: false });
  } catch (error) {
    if (error instanceof RangeError) {
      throw new FluentError({
        code: FluentErrorCode.INVALID_ARGUMENT,
        key: '<catalog>',
        message:
          `[next-fluent] ${context} is nested too deeply for the FTL parser. ` +
          'Flatten the message or split it into several.',
        cause: error,
      });
    }
    throw error;
  }
}

/**
 * Each runtime FluentResource is parsed independently. Concatenating source
 * strings first would let a continuation line cross resource boundaries and
 * would leave BOMs on subsequent resources.
 */
export function parseFtlSources(source: string | readonly string[], context: string): Resource {
  if (typeof source === 'string') return parseFtl(source, context);
  checkSourceEnvelope(source);
  return new Resource(source.flatMap((part) => parseFtl(part, context).body));
}

/** Runtime addResource({allowOverrides:true}) replaces the entire message. */
export function effectiveMessages(resource: Resource): Map<string, Message> {
  const messages = new Map<string, Message>();
  for (const entry of resource.body) {
    if (entry.type === 'Message') messages.set(entry.id.name, entry);
  }
  return messages;
}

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
export function junkEntries(resource: Resource): JunkEntry[] {
  const entries: JunkEntry[] = [];
  for (const entry of resource.body) {
    if (entry.type !== 'Junk') continue;
    const firstLine = entry.content.split('\n')[0] ?? '';
    const match = /^\s*(-?[A-Za-z][A-Za-z0-9_-]*)\s*=/.exec(firstLine);
    entries.push({ id: match?.[1], snippet: firstLine.trim().slice(0, 120) });
  }
  return entries;
}

/** Error describing unreadable catalog entries, with their first lines. */
export function unparsableCatalogError(entries: readonly JunkEntry[], context: string): FluentError {
  const details = entries.map((entry) => `"${entry.snippet}"`).join('; ');
  return new FluentError({
    code: FluentErrorCode.INVALID_ARGUMENT,
    key: entries.length === 1 ? entries[0].id ?? '<catalog>' : '<catalog>',
    message:
      `[next-fluent] ${context} contains ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} ` +
      `the Fluent parser cannot read: ${details}`,
  });
}

export class PatternReferences extends Visitor {
  readonly references = new Set<string>();
  readonly variables = new Set<string>();

  visitMessageReference(node: MessageReference): void {
    this.references.add(node.id.name + (node.attribute ? '.' + node.attribute.name : ''));
    this.genericVisit(node);
  }

  visitTermReference(node: TermReference): void {
    this.references.add('-' + node.id.name + (node.attribute ? '.' + node.attribute.name : ''));
    this.genericVisit(node);
  }

  visitVariableReference(node: VariableReference): void {
    this.variables.add(node.id.name);
    this.genericVisit(node);
  }
}

export function buildReferenceGraph(resource: Resource): Map<string, PatternReferences> {
  const graph = new Map<string, PatternReferences>();
  const add = (key: string, pattern: Pattern) => {
    const refs = new PatternReferences();
    refs.visit(pattern);
    graph.set(key, refs);
  };
  const terms = new Map<string, Extract<Resource['body'][number], { type: 'Term' }>>();
  for (const entry of resource.body) {
    if (entry.type === 'Term') terms.set(entry.id.name, entry);
  }
  for (const entry of effectiveMessages(resource).values()) {
    if (entry.value) add(entry.id.name, entry.value);
    for (const attr of entry.attributes) add(entry.id.name + '.' + attr.id.name, attr.value);
  }
  for (const [id, term] of terms) {
    add('-' + id, term.value);
    for (const attr of term.attributes) add('-' + id + '.' + attr.id.name, attr.value);
  }
  return graph;
}

// Match Rust's per-resource expansion accounting. A combined effective
// graph is one analysis unit, even when references cross resource boundaries.
const MAX_SCHEMA_EXPANSION_UNITS = 16 * 1024 * 1024;

/**
 * Compute the caller schema once per strongly connected component (SCC).
 * Terms have their own local scope, so only public message edges propagate
 * variables. Missing targets and cycles remain separate checker diagnostics.
 */
export function resolveCallerSchemas(
  graph: ReadonlyMap<string, PatternReferences>,
  locale?: string
): Map<string, ReadonlySet<string>> {
  const edges = new Map<string, string[]>();
  const reverse = new Map<string, string[]>();
  for (const key of graph.keys()) {
    if (!key.startsWith('-')) reverse.set(key, []);
  }
  for (const key of reverse.keys()) {
    const targets = [...graph.get(key)!.references].filter(target => reverse.has(target));
    edges.set(key, targets);
    for (const target of targets) reverse.get(target)!.push(key);
  }

  // Iterative Kosaraju: finish order on forward edges, then components on
  // reversed edges. No native recursion, even for long reference chains.
  const seen = new Set<string>();
  const finished: string[] = [];
  for (const key of edges.keys()) {
    if (seen.has(key)) continue;
    seen.add(key);
    const stack = [{ key, cursor: 0 }];
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const targets = edges.get(frame.key)!;
      if (frame.cursor === targets.length) {
        finished.push(frame.key);
        stack.pop();
        continue;
      }
      const target = targets[frame.cursor++];
      if (seen.has(target)) continue;
      seen.add(target);
      stack.push({ key: target, cursor: 0 });
    }
  }
  const componentOf = new Map<string, number>();
  const components: string[][] = [];
  for (let i = finished.length - 1; i >= 0; i--) {
    const key = finished[i];
    if (componentOf.has(key)) continue;
    const id = components.length;
    const members = [key];
    componentOf.set(key, id);
    for (let cursor = 0; cursor < members.length; cursor++) {
      for (const parent of reverse.get(members[cursor])!) {
        if (componentOf.has(parent)) continue;
        componentOf.set(parent, id);
        members.push(parent);
      }
    }
    components.push(members);
  }

  let remaining = MAX_SCHEMA_EXPANSION_UNITS;
  const charge = (variable: string) => {
    // Fluent variable names are ASCII identifiers.
    remaining -= 64 + variable.length;
    if (remaining < 0) {
      throw new FluentError({
        code: FluentErrorCode.INVALID_ARGUMENT,
        key: '<catalog>',
        locale,
        message: '[next-fluent] Fluent schema expansion exceeds the 16777216-unit budget.',
      });
    }
  };
  const result = new Map<string, ReadonlySet<string>>();
  const resolved = new Map<number, Set<string>>();
  // Kosaraju discovers components in source-first topological order.
  // Reverse that order so every external dependency has its final schema.
  for (let id = components.length - 1; id >= 0; id--) {
    const members = components[id];
    const variables = new Set<string>();
    const dependencies = new Set<number>();
    for (const key of members) {
      for (const variable of graph.get(key)!.variables) {
        charge(variable);
        variables.add(variable);
      }
      for (const target of edges.get(key)!) {
        const dependency = componentOf.get(target)!;
        if (dependency !== id) dependencies.add(dependency);
      }
    }
    for (const dependency of dependencies) {
      for (const variable of resolved.get(dependency)!) {
        charge(variable);
        variables.add(variable);
      }
    }
    // Typegen and checker expose schemas per public pattern, even when
    // multiple members share one component. Bound that logical expansion too.
    for (const key of members) {
      for (const variable of variables) charge(variable);
      result.set(key, variables);
    }
    resolved.set(id, variables);
  }
  return result;
}

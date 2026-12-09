import { Resource, Visitor, type MessageReference, type Pattern, type VariableReference } from '@fluent/syntax';
import { effectiveMessages, junkEntries, parseFtlSources, unparsableCatalogError } from './ftl-parse';
import { isFluentSourceArray, isJsonCatalog, toFluentSource, type MessageSource } from './catalog';
import { withKebabKey } from './utils';

/**
 * FTL AST Key & Variable Extractor for TypeScript declaration generation.
 */

export interface ExtractedMessage {
  id: string;
  dotId: string;
  hasValue: boolean;
  attributes: string[];
  variables: string[];
  valueVariables: string[];
  attributeVariables: Record<string, string[]>;
}

class VariableExtractor extends Visitor {
  public variables = new Set<string>();
  public references: MessageReference[] = [];

  visitMessageReference(node: MessageReference): void {
    this.references.push(node);
    this.genericVisit(node);
  }

  visitVariableReference(node: VariableReference): void {
    if (node.id?.name) {
      this.variables.add(node.id.name);
    }
    this.genericVisit(node);
  }
}

function parseTypegenCatalog(ftlContent: MessageSource): Resource {
  const source = toFluentSource(ftlContent);
  const resource = parseFtlSources(source, 'The catalog');
  // Skipping the parser's `Junk` entries would emit declarations that are
  // silently missing the unreadable message, and the call sites would then fail
  // with "not a known key" instead of pointing at the broken catalog.
  const broken = junkEntries(resource);
  if (broken.length > 0) {
    throw unparsableCatalogError(broken, 'The catalog');
  }
  return resource;
}

/**
 * Message references inherit the caller's Fluent arguments. Follow exact
 * value/attribute targets across the effective catalog, not whole messages:
 * variables used only by an unrelated attribute must not become required.
 * Term bodies have their own named-argument scope, so their local variables
 * are not caller requirements. The visitor still walks call-site arguments.
 */
function extractResourceMessages(resource: Resource): ExtractedMessage[] {
  const effective = effectiveMessages(resource);
  const direct = new Map<Pattern, VariableExtractor>();
  const resolved = new Map<Pattern, string[]>();

  function variablesFor(root: Pattern): string[] {
    const cached = resolved.get(root);
    if (cached) return cached;
    const variables = new Set<string>();
    const visited = new Set<Pattern>();
    const queue = [root];
    // An iterative walk also terminates for cyclic references and does not
    // exhaust the JS call stack on a long chain of otherwise shallow messages.
    for (let index = 0; index < queue.length; index++) {
      const pattern = queue[index];
      if (visited.has(pattern)) continue;
      visited.add(pattern);
      let extractor = direct.get(pattern);
      if (!extractor) {
        extractor = new VariableExtractor();
        extractor.visit(pattern);
        direct.set(pattern, extractor);
      }
      for (const name of extractor.variables) variables.add(name);
      for (const reference of extractor.references) {
        const message = effective.get(reference.id.name);
        const target = reference.attribute
          ? message?.attributes.find((attr) => attr.id.name === reference.attribute?.name)?.value
          : message?.value;
        // Missing references may be supplied by another runtime catalog.
        // Typegen cannot invent their arguments; leave diagnostics to runtime.
        if (target && !visited.has(target)) queue.push(target);
      }
    }
    const result = [...variables].sort();
    resolved.set(root, result);
    return result;
  }

  const messages: ExtractedMessage[] = [];
  for (const entry of resource.body) {
    if (entry.type === 'Message') {
      const msg = entry;
      const id = msg.id.name;
      const dotId = id.replace(/-/g, '.');

      const valueVariables = msg.value ? variablesFor(msg.value) : [];
      const allVariables = new Set(valueVariables);

      const attributes: string[] = [];
      const attributeVariables: Record<string, string[]> = {};
      if (msg.attributes) {
        for (const attr of msg.attributes) {
          attributes.push(attr.id.name);
          const variables = variablesFor(attr.value);
          attributeVariables[attr.id.name] = [...variables];
          for (const name of variables) allVariables.add(name);
        }
      }

      messages.push({
        id,
        dotId,
        hasValue: Boolean(msg.value),
        attributes,
        variables: [...allVariables].sort(),
        valueVariables: [...valueVariables],
        attributeVariables,
      });
    }
  }

  return messages;
}

export function extractMessagesFromFtl(ftlContent: MessageSource): ExtractedMessage[] {
  return extractResourceMessages(parseTypegenCatalog(ftlContent));
}

function isMessageSourceArray(value: unknown): value is readonly MessageSource[] {
  if (!Array.isArray(value)) return false;
  const items: readonly unknown[] = value;
  for (let index = 0; index < items.length; index++) {
    if (!Object.hasOwn(items, index)) return false;
    const item = items[index];
    if (typeof item === 'string' || isFluentSourceArray(item) || isJsonCatalog(item)) continue;
    return false;
  }
  return true;
}

export function generateTypeDeclarations(
  ftlContents: MessageSource | readonly MessageSource[]
): string {
  const contents = isMessageSourceArray(ftlContents) ? ftlContents : [ftlContents];
  const messagesById = new Map<string, ExtractedMessage>();
  // Parse each source independently, then resolve references against the
  // combined effective definitions. A later resource can override a message
  // referenced by an earlier resource, just as it can in a FluentBundle.
  const resource = new Resource(contents.flatMap((content) => parseTypegenCatalog(content).body));
  for (const msg of extractResourceMessages(resource)) {
    // Last definition wins, matching runtime allowOverrides semantics.
    messagesById.set(msg.id, msg);
  }

  const allMessages = [...messagesById.values()];
  allMessages.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  /** Message ids that `t(id)` can format, mapped to their value's variables. */
  const valueById = new Map<string, string[]>();
  /** Message ids mapped to their attributes, for the `id.attr` key space. */
  const attributesById = new Map<string, Map<string, string[]>>();

  for (const m of allMessages) {
    if (m.hasValue) valueById.set(m.id, m.valueVariables);
    const attributes = new Map<string, string[]>();
    for (const attr of m.attributes) attributes.set(attr, m.attributeVariables[attr] ?? []);
    attributesById.set(m.id, attributes);
  }

  /**
   * Mirrors the runtime's key resolution for a bare (namespace-less) key:
   * candidates are the kebab spelling and the key itself, and each candidate is
   * tried first as a message id, then as an `id.attr` path. `typegen` has to
   * declare the winner's arguments: emitting the arguments of the entry the key
   * is *spelled* after sends callers down a path the runtime does not take.
   *
   * The case that matters is `greeting` (attribute `.formal`) next to a message
   * named `greeting-formal`: `t('greeting.formal')` formats the message, so the
   * key must carry that message's variables.
   */
  const resolveKey = (key: string): { variables: string[]; winner: string } | undefined => {
    const candidates = withKebabKey(key) === key ? [key] : [withKebabKey(key), key];
    for (const candidate of candidates) {
      const value = valueById.get(candidate);
      if (value) return { variables: value, winner: candidate };

      const lastDot = candidate.lastIndexOf('.');
      if (lastDot === -1) continue;
      const owner = candidate.slice(0, lastDot);
      const attribute = candidate.slice(lastDot + 1);
      const attributes =
        attributesById.get(owner) ?? attributesById.get(withKebabKey(owner));
      const variables = attributes?.get(attribute) ?? attributes?.get(withKebabKey(attribute));
      if (variables) return { variables, winner: candidate };
    }
    return undefined;
  };

  const allKeyEntries: { key: string; variables: string[] }[] = [];
  const seenKeys = new Set<string>();
  /** Attributes a message of another id shadows, reported as a comment below. */
  const shadowedAttributes: { key: string; messageId: string; owner: string; attribute: string }[] = [];

  const addKeyEntry = (key: string, declaredVariables: string[]) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const resolved = resolveKey(key);
    allKeyEntries.push({ key, variables: resolved?.variables ?? declaredVariables });
  };

  for (const m of allMessages) {
    // Only messages with a value are addressable by their bare id at runtime;
    // attribute-only messages expose `id.attr` keys exclusively.
    if (m.hasValue) {
      addKeyEntry(m.id, m.valueVariables);
      if (m.dotId !== m.id) {
        addKeyEntry(m.dotId, m.valueVariables);
      }
    }
    if (m.attributes) {
      for (const attr of m.attributes) {
        const variables = m.attributeVariables[attr] ?? [];
        for (const spelling of m.dotId === m.id ? [m.id] : [m.id, m.dotId]) {
          const key = `${spelling}.${attr}`;
          addKeyEntry(key, variables);
          // A message whose id equals the kebab spelling takes the key over.
          const shadowing = valueById.has(withKebabKey(key));
          if (shadowing) {
            shadowedAttributes.push({ key, messageId: withKebabKey(key), owner: m.id, attribute: attr });
          }
        }
      }
    }
  }

  // Aggregate attribute lookup addresses the owner even when it has no value.
  // Its arguments are the union of attribute requirements, not value variables.
  const attributeEntries = allMessages.flatMap((message) => {
    if (message.attributes.length === 0) return [];
    const variables = [...new Set(Object.values(message.attributeVariables).flat())].sort();
    const spellings = message.id === message.dotId ? [message.id] : [message.id, message.dotId];
    return spellings.map((key) => ({ key, variables }));
  });
  const attributeBlock = attributeEntries.length === 0 ? '' :
    '\nexport interface AppMessageAttributes {\n' +
    attributeEntries.map(({ key, variables }) => {
      const args = variables.length === 0 ? 'Record<string, never>' :
        '{ ' + variables.map((name) => "'" + name + "': string | number | Date").join('; ') + ' }';
      return "  '" + key + "': " + args + ';';
    }).join('\n') + '\n}\n';
  const attributeMerge = attributeEntries.length === 0 ? '' :
    '\n  // eslint-disable-next-line @typescript-eslint/no-empty-object-type\n' +
    '  interface FluentMessageAttributes extends AppMessageAttributes {}';

  const keyUnion = allKeyEntries.map((e) => `  | '${e.key}'`).join('\n');

  const argsEntries = allKeyEntries.map((e) => {
    if (e.variables.length === 0) {
      return `  '${e.key}'?: Record<string, never>;`;
    }
    const varsType = e.variables
      .map((v) => `'${v}': string | number | Date`)
      .join('; ');
    return `  '${e.key}': { ${varsType} };`;
  });

  // Unique per attribute: both spellings of an attribute produce one note.
  const seenShadowNotes = new Set<string>();
  const shadowNotes = shadowedAttributes
    .filter((entry) => {
      const id = `${entry.owner}.${entry.attribute}`;
      if (seenShadowNotes.has(id)) return false;
      seenShadowNotes.add(id);
      return true;
    })
    .map(
      (entry) =>
        `//   '${entry.key}' resolves to the message "${entry.messageId}" — Fluent resolves the\n` +
        `//   dashed id first. The attribute is reachable only via t.attrs('${entry.owner}').${entry.attribute}.`
    );

  const shadowBlock =
    shadowNotes.length > 0
      ? `// Shadowed attributes (the runtime formats the message, not the attribute):\n` +
        `${shadowNotes.join('\n')}\n\n`
      : '';

  return `// Auto-generated by next-fluent typegen. DO NOT EDIT DIRECTLY.
/* eslint-disable */

${shadowBlock}export type AppMessageKey =
${keyUnion || '  | string'};

export interface AppMessageArgs {
${argsEntries.join('\n')}
}

export interface AppMessages {
${allKeyEntries
  .map((e) => {
    const varsType =
      e.variables.length === 0
        ? 'Record<string, never>'
        : `{ ${e.variables.map((v) => `'${v}': string | number | Date`).join('; ')} }`;
    return `  '${e.key}': ${varsType};`;
  })
  .join('\n')}
}
${attributeBlock}
declare global {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface FluentMessages extends AppMessages {}${attributeMerge}
}
`;
}

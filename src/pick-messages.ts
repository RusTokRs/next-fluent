import { FluentSerializer, Resource, Visitor, type Message, type MessageReference, type Term, type TermReference } from '@fluent/syntax';
import { effectiveMessages, junkEntries, parseFtlSources, unparsableCatalogError } from './ftl-parse';
import { findCatalogReferenceProblems, invalidCatalogReferencesError } from './catalog-references';
import { stripCatalogBom, toFluentSource, type MessageSource } from './catalog';
import { withKebabKey } from './utils';
import type { NamespaceSelection } from './types';
import { namespaceSelectionToArray } from './namespace-selection';

/**
 * Catalog pruning for client payloads.
 *
 * A Client Component only needs the messages it renders, yet `FluentProvider`
 * receives whatever the server passes down. `pickMessages` reduces a catalog to
 * one or more namespaces (and the shared terms and messages they reference) so the serialized payload
 * stays proportional to the page, not to the app.
 *
 * ```tsx
 * <FluentProvider
 *   locale={locale}
 *   messages={pickMessages(await loadCatalog(locale), 'checkout')}
 * />
 * ```
 */

class ReferenceCollector extends Visitor {
  terms = new Set<string>();
  messages = new Set<string>();

  visitTermReference(node: TermReference): void {
    if (node.id?.name) this.terms.add(node.id.name);
    this.genericVisit(node);
  }

  /**
   * Message references (`{ other-message }`) are part of the message's meaning,
   * exactly like term references. Dropping the referenced message leaves a
   * placeable that cannot be resolved, so the pruned catalog renders the key
   * instead of the text.
   */
  visitMessageReference(node: MessageReference): void {
    if (node.id?.name) this.messages.add(node.id.name);
    this.genericVisit(node);
  }
}

function referencedEntries(entry: Message | Term): { terms: Set<string>; messages: Set<string> } {
  const collector = new ReferenceCollector();
  collector.visit(entry);
  return { terms: collector.terms, messages: collector.messages };
}

function matchesNamespace(id: string, namespace: string): boolean {
  // Match the same dot-to-hyphen namespace spelling used by buildKeyCandidates().
  const prefix = withKebabKey(namespace.trim());
  return id === prefix || id.startsWith(`${prefix}-`);
}

function matchesAnyNamespace(id: string, namespaces: readonly string[]): boolean {
  return namespaces.some((namespace) => matchesNamespace(id, namespace));
}

export interface PickMessagesOptions {
  /**
   * Keep the shared terms (`-brand`) the namespace references. Defaults to
   * `true`; message references (`{ other-message }`) are always kept, because a
   * message without them cannot be formatted at all.
   */
  keepTerms?: boolean;
}

/**
 * Returns the FTL source for the selected namespace(s) only. Without a namespace the source
 * is returned unchanged (arrays are joined), so call sites can pass it
 * unconditionally.
 */
export function pickMessages(
  messages: MessageSource,
  namespace?: NamespaceSelection,
  options: PickMessagesOptions = {}
): string {
  const source = toFluentSource(messages);
  const namespaces = namespaceSelectionToArray(namespace);
  if (!namespaces) return typeof source === 'string' ? source : source.map(stripCatalogBom).join('\n');

  const resource = parseFtlSources(source, 'The catalog');

  // Unreadable entries in a selected namespace or in its transitive
  // dependencies would disappear from the pruned payload without a trace.
  // Unrelated entries in other namespaces are pruned by design.
  const junk = junkEntries(resource);
  const messagesById = new Map<string, Message>();
  const termsById = new Map<string, Term>();
  for (const entry of resource.body) {
    if (entry.type === 'Message') messagesById.set(entry.id.name, entry);
    else if (entry.type === 'Term') termsById.set(entry.id.name, entry);
  }

  // Junk is not a complete declaration. If a valid definition with the same
  // id exists, Fluent keeps that definition and pruning must use it too.
  const broken = junk.filter((entry) => {
    if (entry.id === undefined || !matchesAnyNamespace(entry.id, namespaces)) return false;
    const hasCompleteDefinition = entry.id.startsWith('-')
      ? termsById.has(entry.id.slice(1))
      : messagesById.has(entry.id);
    return !hasCompleteDefinition;
  });
  if (broken.length > 0) {
    const label = namespaces.length === 1
      ? `The "${namespaces[0]}" namespace`
      : `The namespaces ${namespaces.map((item) => `"${item}"`).join(', ')}`;
    throw unparsableCatalogError(broken, label);
  }

  // Keep the rejected declarations indexed too: a valid selected message can
  // reference a malformed entry in another namespace. Such an entry is not
  // unrelated pruning — it is a dependency that would otherwise disappear.
  const junkById = new Map<string, typeof junk>();
  for (const entry of junk) {
    if (entry.id === undefined) continue;
    const entries = junkById.get(entry.id);
    if (entries) entries.push(entry);
    else junkById.set(entry.id, [entry]);
  }
  const brokenDependencies = new Set<(typeof junk)[number]>();
  const collectBrokenDependency = (id: string) => {
    for (const entry of junkById.get(id) ?? []) brokenDependencies.add(entry);
  };

  const keptMessageIds = new Set<string>();
  const keptTermIds = new Set<string>();
  const queue: (Message | Term)[] = [];
  for (const entry of messagesById.values()) {
    if (matchesAnyNamespace(entry.id.name, namespaces)) {
      keptMessageIds.add(entry.id.name);
      queue.push(entry);
    }
  }

  // Follow references transitively. A kept message may rely on another message
  // or on a shared term (`-brand`), and those may reference further entries —
  // dropping any of them leaves a placeable that cannot be resolved, so the
  // pruned catalog renders keys instead of text.
  for (let index = 0; index < queue.length; index++) {
    const { terms, messages: referencedMessages } = referencedEntries(queue[index]);
    if (options.keepTerms !== false) {
      for (const name of terms) {
        const term = termsById.get(name);
        if (term && !keptTermIds.has(name)) {
          keptTermIds.add(name);
          queue.push(term);
        } else if (!term) {
          collectBrokenDependency(`-${name}`);
        }
      }
    }
    for (const name of referencedMessages) {
      const referenced = messagesById.get(name);
      // A self-reference (`msg = { msg }`) must not queue the same entry twice.
      if (referenced && !keptMessageIds.has(name)) {
        keptMessageIds.add(name);
        queue.push(referenced);
      } else if (!referenced) {
        collectBrokenDependency(name);
      }
    }
  }

  if (brokenDependencies.size > 0) {
    const label = namespaces.length === 1
      ? `A message or term referenced by the "${namespaces[0]}" namespace`
      : 'A message or term referenced by the selected namespaces';
    throw unparsableCatalogError([...brokenDependencies], label);
  }

  const referenceProblems = findCatalogReferenceProblems(resource, queue, {
    includeTerms: options.keepTerms !== false,
  });
  if (referenceProblems.length > 0) {
    const label = namespaces.length === 1
      ? `The "${namespaces[0]}" namespace`
      : 'The selected namespaces';
    throw invalidCatalogReferencesError(referenceProblems, label);
  }

  // Source order is preserved for both kinds, so the output stays diffable
  // against the catalog it was pruned from.
  const output: (Message | Term)[] = [];
  for (const entry of resource.body) {
    if (entry.type === 'Message' && keptMessageIds.has(entry.id.name) &&
        messagesById.get(entry.id.name) === entry) output.push(entry);
    else if (entry.type === 'Term' && keptTermIds.has(entry.id.name) &&
        termsById.get(entry.id.name) === entry) output.push(entry);
  }

  return new FluentSerializer().serialize(new Resource(output));
}

/** Message ids present in a catalog — useful for tests and the `check` CLI. */
export function listMessageKeys(messages: MessageSource): string[] {
  const source = toFluentSource(messages);
  const resource = parseFtlSources(source, 'The catalog');
  const keys: string[] = [];
  for (const entry of effectiveMessages(resource).values()) {
    if (entry.value) keys.push(entry.id.name);
    for (const attr of entry.attributes) keys.push(`${entry.id.name}.${attr.id.name}`);
  }
  return keys;
}

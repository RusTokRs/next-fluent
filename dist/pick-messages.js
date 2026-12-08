import { FluentSerializer, Resource, Visitor } from "@fluent/syntax";
import { effectiveMessages, junkEntries, parseFtlSources, unparsableCatalogError } from "./ftl-parse.js";
import { stripCatalogBom, toFluentSource } from "./catalog.js";
import { withKebabKey } from "./utils.js";
import { namespaceSelectionToArray } from "./namespace-selection.js";
class ReferenceCollector extends Visitor {
  terms = /* @__PURE__ */ new Set();
  messages = /* @__PURE__ */ new Set();
  visitTermReference(node) {
    if (node.id?.name) this.terms.add(node.id.name);
    this.genericVisit(node);
  }
  /**
   * Message references (`{ other-message }`) are part of the message's meaning,
   * exactly like term references. Dropping the referenced message leaves a
   * placeable that cannot be resolved, so the pruned catalog renders the key
   * instead of the text.
   */
  visitMessageReference(node) {
    if (node.id?.name) this.messages.add(node.id.name);
    this.genericVisit(node);
  }
}
function referencedEntries(entry) {
  const collector = new ReferenceCollector();
  collector.visit(entry);
  return { terms: collector.terms, messages: collector.messages };
}
function matchesNamespace(id, namespace) {
  const prefix = withKebabKey(namespace.trim());
  return id === prefix || id.startsWith(`${prefix}-`);
}
function matchesAnyNamespace(id, namespaces) {
  return namespaces.some((namespace) => matchesNamespace(id, namespace));
}
function pickMessages(messages, namespace, options = {}) {
  const source = toFluentSource(messages);
  const namespaces = namespaceSelectionToArray(namespace);
  if (!namespaces) return typeof source === "string" ? source : source.map(stripCatalogBom).join("\n");
  const resource = parseFtlSources(source, "The catalog");
  const junk = junkEntries(resource);
  const messagesById = /* @__PURE__ */ new Map();
  const termsById = /* @__PURE__ */ new Map();
  for (const entry of resource.body) {
    if (entry.type === "Message") messagesById.set(entry.id.name, entry);
    else if (entry.type === "Term") termsById.set(entry.id.name, entry);
  }
  const broken = junk.filter((entry) => {
    if (entry.id === void 0 || !matchesAnyNamespace(entry.id, namespaces)) return false;
    const hasCompleteDefinition = entry.id.startsWith("-") ? termsById.has(entry.id.slice(1)) : messagesById.has(entry.id);
    return !hasCompleteDefinition;
  });
  if (broken.length > 0) {
    const label = namespaces.length === 1 ? `The "${namespaces[0]}" namespace` : `The namespaces ${namespaces.map((item) => `"${item}"`).join(", ")}`;
    throw unparsableCatalogError(broken, label);
  }
  const junkById = /* @__PURE__ */ new Map();
  for (const entry of junk) {
    if (entry.id === void 0) continue;
    const entries = junkById.get(entry.id);
    if (entries) entries.push(entry);
    else junkById.set(entry.id, [entry]);
  }
  const brokenDependencies = /* @__PURE__ */ new Set();
  const collectBrokenDependency = (id) => {
    for (const entry of junkById.get(id) ?? []) brokenDependencies.add(entry);
  };
  const keptMessageIds = /* @__PURE__ */ new Set();
  const keptTermIds = /* @__PURE__ */ new Set();
  const queue = [];
  for (const entry of messagesById.values()) {
    if (matchesAnyNamespace(entry.id.name, namespaces)) {
      keptMessageIds.add(entry.id.name);
      queue.push(entry);
    }
  }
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
      if (referenced && !keptMessageIds.has(name)) {
        keptMessageIds.add(name);
        queue.push(referenced);
      } else if (!referenced) {
        collectBrokenDependency(name);
      }
    }
  }
  if (brokenDependencies.size > 0) {
    const label = namespaces.length === 1 ? `A message or term referenced by the "${namespaces[0]}" namespace` : "A message or term referenced by the selected namespaces";
    throw unparsableCatalogError([...brokenDependencies], label);
  }
  const output = [];
  for (const entry of resource.body) {
    if (entry.type === "Message" && keptMessageIds.has(entry.id.name) && messagesById.get(entry.id.name) === entry) output.push(entry);
    else if (entry.type === "Term" && keptTermIds.has(entry.id.name) && termsById.get(entry.id.name) === entry) output.push(entry);
  }
  return new FluentSerializer().serialize(new Resource(output));
}
function listMessageKeys(messages) {
  const source = toFluentSource(messages);
  const resource = parseFtlSources(source, "The catalog");
  const keys = [];
  for (const entry of effectiveMessages(resource).values()) {
    if (entry.value) keys.push(entry.id.name);
    for (const attr of entry.attributes) keys.push(`${entry.id.name}.${attr.id.name}`);
  }
  return keys;
}
export {
  listMessageKeys,
  pickMessages
};

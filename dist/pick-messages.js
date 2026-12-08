import { FluentSerializer, Resource } from "@fluent/syntax";
import {
  collectFluentReferences,
  effectiveTerms,
  findCatalogReferenceProblems,
  unresolvedCatalogReferencesError
} from "./catalog-references.js";
import { effectiveMessages, junkEntries, parseFtlSources, unparsableCatalogError } from "./ftl-parse.js";
import { stripCatalogBom, toFluentSource } from "./catalog.js";
import { namespaceSelectionToArray } from "./namespace-selection.js";
import { withKebabKey } from "./utils.js";
function matchesNamespace(id, namespace) {
  const prefix = withKebabKey(namespace.trim());
  return id === prefix || id.startsWith(`${prefix}.`) || id.startsWith(`${prefix}-`);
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
  const broken = junk.filter(
    (entry) => entry.id !== void 0 && matchesAnyNamespace(entry.id, namespaces)
  );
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
  const messagesById = effectiveMessages(resource);
  const termsById = effectiveTerms(resource);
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
    for (const reference of collectFluentReferences(queue[index])) {
      if (reference.kind === "term") {
        if (options.keepTerms === false) continue;
        const term = termsById.get(reference.id);
        if (term && !keptTermIds.has(reference.id)) {
          keptTermIds.add(reference.id);
          queue.push(term);
        } else if (!term) {
          collectBrokenDependency("-" + reference.id);
        }
        continue;
      }
      const referenced = messagesById.get(reference.id);
      if (referenced && !keptMessageIds.has(reference.id)) {
        keptMessageIds.add(reference.id);
        queue.push(referenced);
      } else if (!referenced) {
        collectBrokenDependency(reference.id);
      }
    }
  }
  if (brokenDependencies.size > 0) {
    const label = namespaces.length === 1 ? `A message or term referenced by the "${namespaces[0]}" namespace` : "A message or term referenced by the selected namespaces";
    throw unparsableCatalogError([...brokenDependencies], label);
  }
  const referenceProblems = findCatalogReferenceProblems(resource, queue, {
    includeTerms: options.keepTerms !== false
  });
  if (referenceProblems.length > 0) {
    const label = namespaces.length === 1 ? 'The "' + namespaces[0] + '" namespace' : "The selected namespaces";
    throw unresolvedCatalogReferencesError(referenceProblems, label);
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

import {
  Visitor
} from "@fluent/syntax";
import { FluentError, FluentErrorCode } from "./errors.js";
import { effectiveMessages, junkEntries } from "./ftl-parse.js";
class ReferenceCollector extends Visitor {
  references = [];
  visitMessageReference(node) {
    if (node.id?.name) {
      this.references.push({
        kind: "message",
        id: node.id.name,
        attribute: node.attribute?.name ?? void 0
      });
    }
    this.genericVisit(node);
  }
  visitTermReference(node) {
    if (node.id?.name) {
      this.references.push({
        kind: "term",
        id: node.id.name,
        attribute: node.attribute?.name ?? void 0
      });
    }
    this.genericVisit(node);
  }
}
function collectFluentReferences(entry) {
  const collector = new ReferenceCollector();
  collector.visit(entry);
  return collector.references;
}
function effectiveTerms(resource) {
  const terms = /* @__PURE__ */ new Map();
  for (const entry of resource.body) {
    if (entry.type === "Term") terms.set(entry.id.name, entry);
  }
  return terms;
}
function sourceId(entry) {
  return entry.type === "Term" ? "-" + entry.id.name : entry.id.name;
}
function describeProblem(source, kind, target, attribute) {
  switch (kind) {
    case "message":
      return '"' + source + '" references missing message "' + target + '".';
    case "message-attribute":
      return '"' + source + '" references missing attribute ".' + attribute + '" on message "' + target + '".';
    case "message-value":
      return '"' + source + '" references message "' + target + '" which has no value.';
    case "term":
      return '"' + source + '" references missing term "' + target + '".';
    case "term-attribute":
      return '"' + source + '" references missing attribute ".' + attribute + '" on term "' + target + '".';
    case "term-value":
      return '"' + source + '" references term "' + target + '" which has no value.';
  }
}
function findCatalogReferenceProblems(resource, entries, options = {}) {
  const messages = effectiveMessages(resource);
  const terms = effectiveTerms(resource);
  const unreadableIds = new Set(
    junkEntries(resource).map((entry) => entry.id).filter((id) => id !== void 0)
  );
  const candidates = entries ?? [...messages.values(), ...terms.values()];
  const problems = [];
  const seen = /* @__PURE__ */ new Set();
  for (const entry of candidates) {
    const source = sourceId(entry);
    for (const reference of collectFluentReferences(entry)) {
      if (reference.kind === "term" && options.includeTerms === false) continue;
      const targetId = reference.kind === "term" ? "-" + reference.id : reference.id;
      const target = reference.kind === "term" ? terms.get(reference.id) : messages.get(reference.id);
      let kind;
      if (!target) {
        if (unreadableIds.has(targetId)) continue;
        kind = reference.kind;
      } else if (reference.attribute) {
        const hasAttribute = target.attributes.some(
          (attribute) => attribute.id.name === reference.attribute
        );
        if (!hasAttribute) {
          kind = reference.kind === "message" ? "message-attribute" : "term-attribute";
        }
      } else if (!target.value) {
        kind = reference.kind === "message" ? "message-value" : "term-value";
      }
      if (!kind) continue;
      const message = describeProblem(source, kind, targetId, reference.attribute);
      const signature = source + "\0" + message;
      if (seen.has(signature)) continue;
      seen.add(signature);
      problems.push({ kind: "missing-reference", sourceId: source, message });
    }
  }
  const entriesByKey = /* @__PURE__ */ new Map();
  for (const entry of candidates) {
    const key = entry.type === "Term" ? "term:" + entry.id.name : "message:" + entry.id.name;
    entriesByKey.set(key, entry);
  }
  const edges = /* @__PURE__ */ new Map();
  for (const [key, entry] of entriesByKey) {
    const targets = [];
    for (const reference of collectFluentReferences(entry)) {
      if (reference.kind === "term" && options.includeTerms === false) continue;
      const target = reference.kind === "term" ? terms.get(reference.id) : messages.get(reference.id);
      const hasTargetPattern = target && (reference.attribute ? target.attributes.some((attribute) => attribute.id.name === reference.attribute) : Boolean(target.value));
      const targetKey = reference.kind + ":" + reference.id;
      if (hasTargetPattern && entriesByKey.has(targetKey)) targets.push(targetKey);
    }
    edges.set(key, targets);
  }
  const state = /* @__PURE__ */ new Map();
  const stack = [];
  const seenCycles = /* @__PURE__ */ new Set();
  const labelForKey = (key) => {
    const separator = key.indexOf(":");
    return key.startsWith("term:") ? "-" + key.slice(separator + 1) : key.slice(separator + 1);
  };
  const visit = (key) => {
    const current = state.get(key) ?? 0;
    if (current === 2) return;
    if (current === 1) {
      const start = stack.indexOf(key);
      const cycle = stack.slice(start);
      const rotations = cycle.map(
        (_, index) => cycle.slice(index).concat(cycle.slice(0, index)).join("|")
      );
      const signature = rotations.sort()[0];
      if (!seenCycles.has(signature)) {
        seenCycles.add(signature);
        const labels = cycle.concat(key).map(labelForKey);
        const source = labels[0];
        problems.push({
          kind: "cyclic-reference",
          sourceId: source,
          message: "Cyclic Fluent reference: " + labels.map((label) => '"' + label + '"').join(" -> ") + "."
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
function invalidCatalogReferencesError(problems, context) {
  const count = problems.length;
  const verb = count === 1 ? "contains" : "contain";
  return new FluentError({
    code: FluentErrorCode.INVALID_ARGUMENT,
    key: problems[0]?.sourceId ?? "<catalog>",
    message: "[next-fluent] " + context + " " + verb + " " + count + " invalid Fluent reference issue" + (count === 1 ? "" : "s") + ": " + problems.map((problem) => problem.message).join("; ")
  });
}
export {
  collectFluentReferences,
  effectiveTerms,
  findCatalogReferenceProblems,
  invalidCatalogReferencesError
};

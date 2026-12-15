"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var ftl_parse_exports = {};
__export(ftl_parse_exports, {
  PatternReferences: () => PatternReferences,
  buildReferenceGraph: () => buildReferenceGraph,
  collectPatternAdmissionIssues: () => collectPatternAdmissionIssues,
  effectiveMessages: () => effectiveMessages,
  junkEntries: () => junkEntries,
  parseFtl: () => parseFtl,
  parseFtlSources: () => parseFtlSources,
  resolveCallerSchemas: () => resolveCallerSchemas,
  unparsableCatalogError: () => unparsableCatalogError
});
module.exports = __toCommonJS(ftl_parse_exports);
var import_syntax = require("@fluent/syntax");
var import_errors = require("./errors.cjs");
var import_catalog = require("./catalog.cjs");
var import_catalog_limits = require("./catalog-limits.cjs");
function parseFtl(source, context) {
  const normalized = (0, import_catalog.stripCatalogBom)(source);
  (0, import_catalog_limits.checkSourceEnvelope)(normalized);
  try {
    (0, import_catalog_limits.checkFtlDepth)(normalized);
    return (0, import_syntax.parse)(normalized, { withSpans: false });
  } catch (error) {
    if (error instanceof RangeError) {
      throw new import_errors.FluentError({
        code: import_errors.FluentErrorCode.INVALID_ARGUMENT,
        key: "<catalog>",
        message: `[next-fluent] ${context} is nested too deeply for the FTL parser. Flatten the message or split it into several.`,
        cause: error
      });
    }
    throw error;
  }
}
function parseFtlSources(source, context) {
  if (typeof source === "string") return parseFtl(source, context);
  (0, import_catalog_limits.checkSourceEnvelope)(source);
  return new import_syntax.Resource(source.flatMap((part) => parseFtl(part, context).body));
}
function effectiveMessages(resource) {
  const messages = /* @__PURE__ */ new Map();
  for (const entry of resource.body) {
    if (entry.type === "Message") messages.set(entry.id.name, entry);
  }
  return messages;
}
function junkEntries(resource) {
  const entries = [];
  for (const entry of resource.body) {
    if (entry.type !== "Junk") continue;
    const firstLine = entry.content.split("\n")[0] ?? "";
    const match = /^\s*(-?[A-Za-z][A-Za-z0-9_-]*)\s*=/.exec(firstLine);
    entries.push({ id: match?.[1], snippet: firstLine.trim().slice(0, 120) });
  }
  return entries;
}
function unparsableCatalogError(entries, context) {
  const details = entries.map((entry) => `"${entry.snippet}"`).join("; ");
  return new import_errors.FluentError({
    code: import_errors.FluentErrorCode.INVALID_ARGUMENT,
    key: entries.length === 1 ? entries[0].id ?? "<catalog>" : "<catalog>",
    message: `[next-fluent] ${context} contains ${entries.length} entr${entries.length === 1 ? "y" : "ies"} the Fluent parser cannot read: ${details}`
  });
}
class PatternReferences extends import_syntax.Visitor {
  references = /* @__PURE__ */ new Set();
  variables = /* @__PURE__ */ new Set();
  visitMessageReference(node) {
    this.references.add(node.id.name + (node.attribute ? "." + node.attribute.name : ""));
    this.genericVisit(node);
  }
  visitTermReference(node) {
    this.references.add("-" + node.id.name + (node.attribute ? "." + node.attribute.name : ""));
    this.genericVisit(node);
  }
  visitVariableReference(node) {
    this.variables.add(node.id.name);
    this.genericVisit(node);
  }
}
function buildReferenceGraph(resource) {
  const graph = /* @__PURE__ */ new Map();
  const add = (key, pattern) => {
    const refs = new PatternReferences();
    refs.visit(pattern);
    graph.set(key, refs);
  };
  const terms = /* @__PURE__ */ new Map();
  for (const entry of resource.body) {
    if (entry.type === "Term") terms.set(entry.id.name, entry);
  }
  for (const entry of effectiveMessages(resource).values()) {
    if (entry.value) add(entry.id.name, entry.value);
    for (const attr of entry.attributes) add(entry.id.name + "." + attr.id.name, attr.value);
  }
  for (const [id, term] of terms) {
    add("-" + id, term.value);
    for (const attr of term.attributes) add("-" + id + "." + attr.id.name, attr.value);
  }
  return graph;
}
const MAX_SCHEMA_EXPANSION_UNITS = 16 * 1024 * 1024;
function resolveCallerSchemas(graph, locale) {
  const edges = /* @__PURE__ */ new Map();
  const reverse = /* @__PURE__ */ new Map();
  for (const key of graph.keys()) {
    if (!key.startsWith("-")) reverse.set(key, []);
  }
  for (const key of reverse.keys()) {
    const targets = [...graph.get(key).references].filter((target) => reverse.has(target));
    edges.set(key, targets);
    for (const target of targets) reverse.get(target).push(key);
  }
  const seen = /* @__PURE__ */ new Set();
  const finished = [];
  for (const key of edges.keys()) {
    if (seen.has(key)) continue;
    seen.add(key);
    const stack = [{ key, cursor: 0 }];
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const targets = edges.get(frame.key);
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
  const componentOf = /* @__PURE__ */ new Map();
  const components = [];
  for (let i = finished.length - 1; i >= 0; i--) {
    const key = finished[i];
    if (componentOf.has(key)) continue;
    const id = components.length;
    const members = [key];
    componentOf.set(key, id);
    for (let cursor = 0; cursor < members.length; cursor++) {
      for (const parent of reverse.get(members[cursor])) {
        if (componentOf.has(parent)) continue;
        componentOf.set(parent, id);
        members.push(parent);
      }
    }
    components.push(members);
  }
  let remaining = MAX_SCHEMA_EXPANSION_UNITS;
  const charge = (variable) => {
    remaining -= 64 + variable.length;
    if (remaining < 0) {
      throw new import_errors.FluentError({
        code: import_errors.FluentErrorCode.INVALID_ARGUMENT,
        key: "<catalog>",
        locale,
        message: "[next-fluent] Fluent schema expansion exceeds the 16777216-unit budget."
      });
    }
  };
  const result = /* @__PURE__ */ new Map();
  const resolved = /* @__PURE__ */ new Map();
  for (let id = components.length - 1; id >= 0; id--) {
    const members = components[id];
    const variables = /* @__PURE__ */ new Set();
    const dependencies = /* @__PURE__ */ new Set();
    for (const key of members) {
      for (const variable of graph.get(key).variables) {
        charge(variable);
        variables.add(variable);
      }
      for (const target of edges.get(key)) {
        const dependency = componentOf.get(target);
        if (dependency !== id) dependencies.add(dependency);
      }
    }
    for (const dependency of dependencies) {
      for (const variable of resolved.get(dependency)) {
        charge(variable);
        variables.add(variable);
      }
    }
    for (const key of members) {
      for (const variable of variables) charge(variable);
      result.set(key, variables);
    }
    resolved.set(id, variables);
  }
  return result;
}
function decimalIdentity(raw) {
  const negative = raw.startsWith("-");
  const unsigned = negative ? raw.slice(1) : raw;
  const [mantissa, exponent = "0"] = unsigned.toLowerCase().split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  const integral = point <= 0 ? "0" : digits.slice(0, point).padEnd(point, "0");
  const fractional = point <= 0 ? "0".repeat(-point) + digits : digits.slice(point);
  const i = integral.replace(/^0+/, "");
  const f = fractional.replace(/0+$/, "");
  return (negative && (i || f) ? "-" : "") + (i || "0") + "." + f;
}
class PatternAdmission extends import_syntax.Visitor {
  constructor(key, issues) {
    super();
    this.key = key;
    this.issues = issues;
  }
  key;
  issues;
  visitCallArguments(node) {
    const names = /* @__PURE__ */ new Set();
    if (node.positional.length + node.named.length > 64) {
      this.issues.push({
        kind: "invalid-call",
        key: this.key,
        message: '"' + this.key + '" exceeds the 64-argument Fluent call limit.'
      });
    }
    for (const arg of node.named) {
      if (names.has(arg.name.name)) {
        this.issues.push({
          kind: "invalid-call",
          key: this.key,
          message: '"' + this.key + '" contains a duplicate named argument.'
        });
      }
      names.add(arg.name.name);
    }
    this.genericVisit(node);
  }
  visitNumberLiteral(node) {
    const raw = node.value;
    const number = Number(raw);
    if (raw.length > 256 || !Number.isFinite(number) || Number.isInteger(number) && !Number.isSafeInteger(number) || (raw.split(".")[1]?.length ?? 0) > 19 || decimalIdentity(raw) !== decimalIdentity(String(number))) {
      this.issues.push({
        kind: "invalid-number",
        key: this.key,
        message: '"' + this.key + '" contains a numeric literal outside the exact Fluent numeric domain.'
      });
    }
  }
  visitSelectExpression(node) {
    const keys = /* @__PURE__ */ new Set();
    for (const variant of node.variants) {
      const identity = variant.key.type === "NumberLiteral" ? "number:" + String(Number(variant.key.value)) : "identifier:" + variant.key.name;
      if (keys.has(identity)) {
        this.issues.push({
          kind: "duplicate-variant",
          key: this.key,
          message: '"' + this.key + '" contains duplicate select variant keys.'
        });
      }
      keys.add(identity);
    }
    this.genericVisit(node);
  }
}
function collectPatternAdmissionIssues(resource) {
  const issues = [];
  for (const entry of resource.body) {
    if (entry.type !== "Message" && entry.type !== "Term") continue;
    const key = (entry.type === "Term" ? "-" : "") + entry.id.name;
    if (entry.value) new PatternAdmission(key, issues).visit(entry.value);
    for (const attr of entry.attributes) {
      new PatternAdmission(key + "." + attr.id.name, issues).visit(attr.value);
    }
  }
  return issues;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PatternReferences,
  buildReferenceGraph,
  collectPatternAdmissionIssues,
  effectiveMessages,
  junkEntries,
  parseFtl,
  parseFtlSources,
  resolveCallerSchemas,
  unparsableCatalogError
});

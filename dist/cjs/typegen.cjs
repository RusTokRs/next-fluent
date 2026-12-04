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
var typegen_exports = {};
__export(typegen_exports, {
  extractMessagesFromFtl: () => extractMessagesFromFtl,
  generateTypeDeclarations: () => generateTypeDeclarations
});
module.exports = __toCommonJS(typegen_exports);
var import_syntax = require("@fluent/syntax");
var import_ftl_parse = require("./ftl-parse.cjs");
var import_catalog = require("./catalog.cjs");
var import_utils = require("./utils.cjs");
class VariableExtractor extends import_syntax.Visitor {
  variables = /* @__PURE__ */ new Set();
  visitVariableReference(node) {
    if (node.id?.name) {
      this.variables.add(node.id.name);
    }
    this.genericVisit(node);
  }
}
function extractMessagesFromFtl(ftlContent) {
  const source = (0, import_catalog.toFluentSource)(ftlContent);
  const resource = (0, import_ftl_parse.parseFtl)(typeof source === "string" ? source : source.join("\n"), "The catalog");
  const broken = (0, import_ftl_parse.junkEntries)(resource);
  if (broken.length > 0) {
    throw (0, import_ftl_parse.unparsableCatalogError)(broken, "The catalog");
  }
  const messages = [];
  for (const entry of resource.body) {
    if (entry.type === "Message") {
      const msg = entry;
      const id = msg.id.name;
      const dotId = id.replace(/-/g, ".");
      const extractor = new VariableExtractor();
      extractor.visit(msg);
      const valueExtractor = new VariableExtractor();
      if (msg.value) valueExtractor.visit(msg.value);
      const attributes = [];
      const attributeVariables = {};
      if (msg.attributes) {
        for (const attr of msg.attributes) {
          attributes.push(attr.id.name);
          const attrExtractor = new VariableExtractor();
          attrExtractor.visit(attr.value);
          attributeVariables[attr.id.name] = Array.from(attrExtractor.variables).sort();
        }
      }
      messages.push({
        id,
        dotId,
        hasValue: Boolean(msg.value),
        attributes,
        variables: Array.from(extractor.variables).sort(),
        valueVariables: Array.from(valueExtractor.variables).sort(),
        attributeVariables
      });
    }
  }
  return messages;
}
function isMessageSourceArray(value) {
  if (!Array.isArray(value)) return false;
  const items = value;
  for (let index = 0; index < items.length; index++) {
    if (!Object.hasOwn(items, index)) return false;
    const item = items[index];
    if (typeof item === "string" || (0, import_catalog.isFluentSourceArray)(item) || (0, import_catalog.isJsonCatalog)(item)) continue;
    return false;
  }
  return true;
}
function generateTypeDeclarations(ftlContents) {
  const contents = isMessageSourceArray(ftlContents) ? ftlContents : [ftlContents];
  const allMessages = [];
  const seenIds = /* @__PURE__ */ new Set();
  for (const content of contents) {
    const extracted = extractMessagesFromFtl(content);
    for (const msg of extracted) {
      if (seenIds.has(msg.id)) {
        const idx = allMessages.findIndex((m) => m.id === msg.id);
        if (idx !== -1) {
          allMessages[idx] = msg;
        }
      } else {
        seenIds.add(msg.id);
        allMessages.push(msg);
      }
    }
  }
  allMessages.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const valueById = /* @__PURE__ */ new Map();
  const attributesById = /* @__PURE__ */ new Map();
  for (const m of allMessages) {
    if (m.hasValue) valueById.set(m.id, m.valueVariables);
    const attributes = /* @__PURE__ */ new Map();
    for (const attr of m.attributes) attributes.set(attr, m.attributeVariables[attr] ?? []);
    attributesById.set(m.id, attributes);
  }
  const resolveKey = (key) => {
    const candidates = (0, import_utils.withKebabKey)(key) === key ? [key] : [(0, import_utils.withKebabKey)(key), key];
    for (const candidate of candidates) {
      const value = valueById.get(candidate);
      if (value) return { variables: value, winner: candidate };
      const lastDot = candidate.lastIndexOf(".");
      if (lastDot === -1) continue;
      const owner = candidate.slice(0, lastDot);
      const attribute = candidate.slice(lastDot + 1);
      const attributes = attributesById.get(owner) ?? attributesById.get((0, import_utils.withKebabKey)(owner));
      const variables = attributes?.get(attribute) ?? attributes?.get((0, import_utils.withKebabKey)(attribute));
      if (variables) return { variables, winner: candidate };
    }
    return void 0;
  };
  const allKeyEntries = [];
  const seenKeys = /* @__PURE__ */ new Set();
  const shadowedAttributes = [];
  const addKeyEntry = (key, declaredVariables) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const resolved = resolveKey(key);
    allKeyEntries.push({ key, variables: resolved?.variables ?? declaredVariables });
  };
  for (const m of allMessages) {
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
          const shadowing = valueById.has((0, import_utils.withKebabKey)(key));
          if (shadowing) {
            shadowedAttributes.push({ key, messageId: (0, import_utils.withKebabKey)(key), owner: m.id, attribute: attr });
          }
        }
      }
    }
  }
  const keyUnion = allKeyEntries.map((e) => `  | '${e.key}'`).join("\n");
  const argsEntries = allKeyEntries.map((e) => {
    if (e.variables.length === 0) {
      return `  '${e.key}'?: Record<string, never>;`;
    }
    const varsType = e.variables.map((v) => `'${v}': string | number | Date`).join("; ");
    return `  '${e.key}': { ${varsType} };`;
  });
  const seenShadowNotes = /* @__PURE__ */ new Set();
  const shadowNotes = shadowedAttributes.filter((entry) => {
    const id = `${entry.owner}.${entry.attribute}`;
    if (seenShadowNotes.has(id)) return false;
    seenShadowNotes.add(id);
    return true;
  }).map(
    (entry) => `//   '${entry.key}' resolves to the message "${entry.messageId}" \u2014 Fluent resolves the
//   dashed id first. The attribute is reachable only via t.attrs('${entry.owner}').${entry.attribute}.`
  );
  const shadowBlock = shadowNotes.length > 0 ? `// Shadowed attributes (the runtime formats the message, not the attribute):
${shadowNotes.join("\n")}

` : "";
  return `// Auto-generated by next-fluent typegen. DO NOT EDIT DIRECTLY.
/* eslint-disable */

${shadowBlock}export type AppMessageKey =
${keyUnion || "  | string"};

export interface AppMessageArgs {
${argsEntries.join("\n")}
}

export interface AppMessages {
${allKeyEntries.map((e) => {
    const varsType = e.variables.length === 0 ? "Record<string, never>" : `{ ${e.variables.map((v) => `'${v}': string | number | Date`).join("; ")} }`;
    return `  '${e.key}': ${varsType};`;
  }).join("\n")}
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface FluentMessages extends AppMessages {}
}
`;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  extractMessagesFromFtl,
  generateTypeDeclarations
});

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
  references = [];
  visitMessageReference(node) {
    this.references.push(node);
    this.genericVisit(node);
  }
  visitVariableReference(node) {
    if (node.id?.name) {
      this.variables.add(node.id.name);
    }
    this.genericVisit(node);
  }
}
function parseTypegenCatalog(ftlContent) {
  const source = (0, import_catalog.toFluentSource)(ftlContent);
  const resource = (0, import_ftl_parse.parseFtlSources)(source, "The catalog");
  const broken = (0, import_ftl_parse.junkEntries)(resource);
  if (broken.length > 0) {
    throw (0, import_ftl_parse.unparsableCatalogError)(broken, "The catalog");
  }
  return resource;
}
function extractResourceMessages(resource) {
  const effective = (0, import_ftl_parse.effectiveMessages)(resource);
  const direct = /* @__PURE__ */ new Map();
  const resolved = /* @__PURE__ */ new Map();
  function variablesFor(root) {
    const cached = resolved.get(root);
    if (cached) return cached;
    const variables = /* @__PURE__ */ new Set();
    const visited = /* @__PURE__ */ new Set();
    const queue = [root];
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
        const target = reference.attribute ? message?.attributes.find((attr) => attr.id.name === reference.attribute?.name)?.value : message?.value;
        if (target && !visited.has(target)) queue.push(target);
      }
    }
    const result = [...variables].sort();
    resolved.set(root, result);
    return result;
  }
  const messages = [];
  for (const entry of resource.body) {
    if (entry.type === "Message") {
      const msg = entry;
      const id = msg.id.name;
      const dotId = id.replace(/-/g, ".");
      const valueVariables = msg.value ? variablesFor(msg.value) : [];
      const allVariables = new Set(valueVariables);
      const attributes = [];
      const attributeVariables = {};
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
        attributeVariables
      });
    }
  }
  return messages;
}
function extractMessagesFromFtl(ftlContent) {
  return extractResourceMessages(parseTypegenCatalog(ftlContent));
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
  const messagesById = /* @__PURE__ */ new Map();
  const resource = new import_syntax.Resource(contents.flatMap((content) => parseTypegenCatalog(content).body));
  for (const msg of extractResourceMessages(resource)) {
    messagesById.set(msg.id, msg);
  }
  const allMessages = [...messagesById.values()];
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
  const attributeEntries = allMessages.flatMap((message) => {
    if (message.attributes.length === 0) return [];
    const variables = [...new Set(Object.values(message.attributeVariables).flat())].sort();
    const spellings = message.id === message.dotId ? [message.id] : [message.id, message.dotId];
    return spellings.map((key) => ({ key, variables }));
  });
  const attributeBlock = attributeEntries.length === 0 ? "" : "\nexport interface AppMessageAttributes {\n" + attributeEntries.map(({ key, variables }) => {
    const args = variables.length === 0 ? "Record<string, never>" : "{ " + variables.map((name) => "'" + name + "': string | number | Date").join("; ") + " }";
    return "  '" + key + "': " + args + ";";
  }).join("\n") + "\n}\n";
  const attributeMerge = attributeEntries.length === 0 ? "" : "\n  // eslint-disable-next-line @typescript-eslint/no-empty-object-type\n  interface FluentMessageAttributes extends AppMessageAttributes {}";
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
${attributeBlock}
declare global {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface FluentMessages extends AppMessages {}${attributeMerge}
}
`;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  extractMessagesFromFtl,
  generateTypeDeclarations
});

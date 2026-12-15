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
var catalog_exports = {};
__export(catalog_exports, {
  MAX_JSON_DEPTH: () => MAX_JSON_DEPTH,
  isFluentSourceArray: () => isFluentSourceArray,
  isJsonCatalog: () => isJsonCatalog,
  jsonCatalogEntries: () => jsonCatalogEntries,
  jsonToFluent: () => jsonToFluent,
  renderFluentPattern: () => renderFluentPattern,
  stripCatalogBom: () => stripCatalogBom,
  toFluentSource: () => toFluentSource
});
module.exports = __toCommonJS(catalog_exports);
var import_errors = require("./errors.cjs");
const VALID_ID = /^[a-zA-Z][a-zA-Z0-9_-]*$/;
const VARIABLE = /\\[{}]|\{\$?([a-zA-Z][a-zA-Z0-9_]*)\}/g;
function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function isJsonCatalog(value) {
  return isPlainObject(value);
}
function readFluentSourceArray(value, snapshot) {
  if (!Array.isArray(value)) return false;
  const length = Object.getOwnPropertyDescriptor(value, "length")?.value;
  if (typeof length !== "number") return false;
  for (let index = 0; index < length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    const entry = descriptor && "value" in descriptor ? descriptor.value : void 0;
    if (typeof entry !== "string") return false;
    snapshot?.push(entry);
  }
  return true;
}
function isFluentSourceArray(value) {
  return readFluentSourceArray(value);
}
function invalid(message, key = "<catalog>") {
  return new import_errors.FluentError({
    code: import_errors.FluentErrorCode.INVALID_ARGUMENT,
    key,
    message: `[next-fluent] ${message}`
  });
}
function stripCatalogBom(source) {
  return source.charCodeAt(0) === 65279 ? source.slice(1) : source;
}
function escapeLiteral(text) {
  return text.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
function needsQuoting(text) {
  return text === "" || text !== text.trim() || /[{}"\\]/.test(text) || /^[.#*[]/.test(text);
}
function quoteLiteral(text) {
  return '{ "' + escapeLiteral(text) + '" }';
}
function renderLiteralRun(text) {
  if (!/<\/?[a-zA-Z][a-zA-Z0-9_-]*\s*\/?>/.test(text)) return quoteLiteral(text);
  let out = "";
  for (const part of text.split(/([{}])/)) {
    if (!part) continue;
    if (!/<\/?[a-zA-Z][a-zA-Z0-9_-]*\s*\/?>/.test(part)) {
      out += quoteLiteral(part);
      continue;
    }
    const body = part.trim();
    const start = part.indexOf(body);
    if (start > 0) out += quoteLiteral(part.slice(0, start));
    if (/^[.#*[]/.test(body)) {
      out += quoteLiteral(body[0]) + body.slice(1);
    } else {
      out += body;
    }
    const end = start + body.length;
    if (end < part.length) out += quoteLiteral(part.slice(end));
  }
  return out;
}
function renderInline(text) {
  if (!needsQuoting(text)) return text;
  let out = "";
  let last = 0;
  let match;
  VARIABLE.lastIndex = 0;
  while ((match = VARIABLE.exec(text)) !== null) {
    const literal = text.slice(last, match.index);
    if (literal !== "") out += renderLiteralRun(literal);
    out += match[1] === void 0 ? `{ "${match[0][1]}" }` : `{ $${match[1]} }`;
    last = match.index + match[0].length;
  }
  const tail = text.slice(last);
  if (tail !== "") out += renderLiteralRun(tail);
  return out === "" ? '{ "" }' : out;
}
function renderFluentPattern(text) {
  const normalized = text.replace(/\r\n?/g, "\n");
  if (normalized === "") return '{ "" }';
  if (normalized.includes("\n")) {
    return `
${normalized.split("\n").map((line) => `    ${renderInline(line)}`).join("\n")}`;
  }
  return renderInline(normalized);
}
function normalizeId(segment, path) {
  const id = segment.replaceAll(".", "-");
  if (!VALID_ID.test(id)) {
    throw invalid(
      `JSON catalog key "${path}" is not a valid Fluent message id. Ids must start with a letter and contain only letters, digits, "-" and "_".`,
      path
    );
  }
  return id;
}
const MAX_JSON_DEPTH = 32;
function jsonCatalogEntries(value) {
  return Object.keys(value).map((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor)) {
      throw invalid("JSON catalog properties must be own data properties, not accessors.", key);
    }
    const entry = descriptor.value;
    return [key, entry];
  });
}
function declareId(seen, id, path) {
  const existing = seen.get(id);
  if (existing !== void 0) {
    throw invalid(
      `JSON catalog keys "${existing}" and "${path}" both map to the Fluent message id "${id}". Rename one of them: a catalog cannot define the same message twice.` + (existing === path ? " A literal dotted key and a nested key can have the same displayed path." : ""),
      path
    );
  }
  seen.set(id, path);
}
function walk(value, id, path, out, depth = 0, seen = /* @__PURE__ */ new Map()) {
  if (depth > MAX_JSON_DEPTH) {
    throw invalid(
      `JSON catalog value at "${path}" is nested more than ${MAX_JSON_DEPTH} levels deep.`,
      path
    );
  }
  if (value === null || value === void 0) {
    throw invalid(
      `JSON catalog value at "${path}" is ${value === null ? "null" : "undefined"}. Every message must be a string, a number, a boolean or a nested object.`,
      path
    );
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    declareId(seen, id, path);
    out.push(`${id} = ${renderFluentPattern(String(value))}`);
    return;
  }
  if (Array.isArray(value)) {
    throw invalid(
      `JSON catalog value at "${path}" is an array. Fluent expresses alternatives with selectors, e.g. \`items = { $count -> [one] one item *[other] { $count } items }\`.`,
      path
    );
  }
  if (!isPlainObject(value)) {
    throw invalid(
      `JSON catalog value at "${path}" has an unsupported type: ${typeof value}.`,
      path
    );
  }
  const entries = jsonCatalogEntries(value);
  if (entries.length === 0) {
    throw invalid(
      `JSON catalog value at "${path}" is an empty object. Every message needs a value (\`""\`), at least one attribute, or nested messages.`,
      path
    );
  }
  const hasValue = entries.some(([key]) => key === "");
  if (hasValue) {
    const own = entries.find(([key]) => key === "")?.[1];
    if (own === null || own === void 0) {
      throw invalid(
        `JSON catalog value at "${path}" must be a string, number or boolean (received ${own === null ? "null" : "undefined"}).`,
        path
      );
    }
    if (typeof own === "object") {
      throw invalid(
        `JSON catalog value at "${path}" cannot mix a "" value with nested objects.`,
        path
      );
    }
    if (typeof own !== "string" && typeof own !== "number" && typeof own !== "boolean") {
      throw invalid(
        `JSON catalog value at "${path}" must be a string, number or boolean.`,
        path
      );
    }
    declareId(seen, id, path);
    const ownText = String(own);
    out.push(`${id} = ${renderFluentPattern(ownText)}`);
    const declaredAttributes = /* @__PURE__ */ new Map();
    for (const [key, attr] of entries) {
      if (key === "") continue;
      if (attr === null || attr === void 0 || typeof attr !== "string" && typeof attr !== "number" && typeof attr !== "boolean") {
        throw invalid(
          `JSON catalog attribute "${path}.${key}" must be a string, number or boolean.`,
          `${path}.${key}`
        );
      }
      const attributeName = key.startsWith(".") ? key.slice(1) : key;
      const attributePath = `${path}.${key}`;
      const attributeId = normalizeId(attributeName, attributePath);
      const existing = declaredAttributes.get(attributeId);
      if (existing !== void 0) {
        throw invalid(
          `JSON catalog keys "${existing}" and "${attributePath}" both map to the attribute ".${attributeId}" of the message "${id}". Rename one of them: a message cannot define the same attribute twice.`,
          attributePath
        );
      }
      declaredAttributes.set(attributeId, attributePath);
      out.push(`    .${attributeId} = ${renderFluentPattern(String(attr))}`);
    }
    return;
  }
  for (const [key, nested] of entries) {
    walk(
      nested,
      `${id}-${normalizeId(key, `${path}.${key}`)}`,
      `${path}.${key}`,
      out,
      depth + 1,
      seen
    );
  }
}
function jsonToFluent(catalog) {
  if (!isPlainObject(catalog)) {
    throw invalid("JSON catalogs must be plain objects.");
  }
  const out = [];
  const seen = /* @__PURE__ */ new Map();
  for (const [key, value] of jsonCatalogEntries(catalog)) {
    walk(value, normalizeId(key, key), key, out, 0, seen);
  }
  return out.length > 0 ? `${out.join("\n")}
` : "";
}
function toFluentSource(messages) {
  if (typeof messages === "string") return messages;
  if (Array.isArray(messages)) {
    const snapshot = [];
    if (!readFluentSourceArray(messages, snapshot)) {
      throw invalid("Catalog arrays must contain only own FTL source strings.");
    }
    return snapshot;
  }
  if (isPlainObject(messages)) return jsonToFluent(messages);
  throw invalid(
    `Catalogs must be FTL text, an array of FTL sources or a JSON object (received ${typeof messages}).`
  );
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  MAX_JSON_DEPTH,
  isFluentSourceArray,
  isJsonCatalog,
  jsonCatalogEntries,
  jsonToFluent,
  renderFluentPattern,
  stripCatalogBom,
  toFluentSource
});

import {
  serialize,
  Visitor,
  TextElement
} from "@fluent/syntax";
import { junkEntries, parseFtl, unparsableCatalogError } from "./ftl-parse.js";
const CHAR_MAP = {
  a: "\xE5",
  b: "\u0180",
  c: "\xE7",
  d: "\xF0",
  e: "\xE9",
  f: "\u0192",
  g: "\u011D",
  h: "\u0125",
  i: "\xEE",
  j: "\u0135",
  k: "\u045C",
  l: "\u013C",
  m: "\u0271",
  n: "\xF1",
  o: "\xF6",
  p: "\xFE",
  q: "q",
  r: "\u0155",
  s: "\u0161",
  t: "\u0163",
  u: "\xFB",
  v: "\u1E7D",
  w: "\u0175",
  x: "\u04B3",
  y: "\xFD",
  z: "\u017E",
  A: "\xC5",
  B: "\u0181",
  C: "\xC7",
  D: "\xD0",
  E: "\xC9",
  F: "\u0191",
  G: "\u011C",
  H: "\u0124",
  I: "\xCE",
  J: "\u0134",
  K: "\u040C",
  L: "\u013B",
  M: "\u1E40",
  N: "\xD1",
  O: "\xD6",
  P: "\xDE",
  Q: "Q",
  R: "\u0154",
  S: "\u0160",
  T: "\u0162",
  U: "\xDB",
  V: "\u1E7C",
  W: "\u0174",
  X: "\u04B2",
  Y: "\xDD",
  Z: "\u017D"
};
function pseudoLocalizeText(text, options = {}) {
  if (!text) return "";
  const prefix = options.prefix ?? "[";
  const suffix = options.suffix ?? "]";
  const elongate = options.elongate ?? true;
  const transformedParts = splitPreservedTokens(text).map((part) => {
    if (part.kind !== "text") {
      return part.value;
    }
    let res = "";
    for (const ch of part.value) {
      const mapped = CHAR_MAP[ch] || ch;
      res += mapped;
      if (elongate && "aeiouAEIOU".includes(ch)) {
        res += mapped;
      }
    }
    return res;
  });
  return `${prefix}${transformedParts.join("")}${suffix}`;
}
function htmlTagEnd(text, start) {
  let index = start + 1;
  if (text[index] === "/") index++;
  if (!/[a-zA-Z]/.test(text[index] ?? "")) return -1;
  while (index < text.length && /[a-zA-Z0-9_-]/.test(text[index])) index++;
  const boundary = text[index];
  if (boundary !== ">" && boundary !== "/" && !/\s/.test(boundary ?? "")) return -1;
  let quote;
  for (; index < text.length; index++) {
    const current = text[index];
    if (quote) {
      if (current === quote) quote = void 0;
      continue;
    }
    if (current === '"' || current === "'") {
      quote = current;
      continue;
    }
    if (current === "<") return -1;
    if (current === ">") return index + 1;
  }
  return -1;
}
function splitPreservedTokens(text) {
  const tokens = [];
  let buffer = "";
  let index = 0;
  const flush = () => {
    if (buffer !== "") {
      tokens.push({ kind: "text", value: buffer });
      buffer = "";
    }
  };
  while (index < text.length) {
    const ch = text[index];
    if (ch === "{") {
      let depth = 0;
      let cursor = index;
      let inString = false;
      while (cursor < text.length) {
        const current = text[cursor];
        if (inString) {
          if (current === "\\") cursor++;
          else if (current === '"') inString = false;
        } else if (current === '"') {
          inString = true;
        } else if (current === "{") {
          depth++;
        } else if (current === "}") {
          depth--;
          if (depth === 0) {
            cursor++;
            break;
          }
        }
        cursor++;
      }
      if (depth !== 0) {
        buffer += ch;
        index++;
        continue;
      }
      flush();
      tokens.push({ kind: "expr", value: text.slice(index, cursor) });
      index = cursor;
      continue;
    }
    if (ch === "<") {
      const end = htmlTagEnd(text, index);
      if (end !== -1) {
        flush();
        tokens.push({ kind: "tag", value: text.slice(index, end) });
        index = end;
        continue;
      }
    }
    buffer += ch;
    index++;
  }
  flush();
  return tokens;
}
function wrapPatternEdges(pattern, options) {
  const prefix = options.prefix ?? "[";
  const suffix = options.suffix ?? "]";
  const hasText = pattern.elements.some(
    (el) => el.type === "TextElement" && el.value.trim()
  );
  if (!hasText) return;
  const first = pattern.elements[0];
  if (first && first.type === "TextElement") {
    first.value = prefix + first.value;
  } else {
    pattern.elements.unshift(new TextElement(prefix));
  }
  const last = pattern.elements[pattern.elements.length - 1];
  if (last && last.type === "TextElement") {
    last.value = last.value + suffix;
  } else {
    pattern.elements.push(new TextElement(suffix));
  }
}
function assertSafePseudoDelimiters(options) {
  for (const [name, value] of [["prefix", options.prefix], ["suffix", options.suffix]]) {
    if (value === void 0) continue;
    if (typeof value !== "string" || /[{}\r\n]/.test(value)) {
      throw new TypeError(
        `[next-fluent] pseudoLocalizeFtl ${name} must be a string without braces or line breaks.`
      );
    }
  }
}
function pseudoLocalizeFtl(ftlContent, options = {}) {
  assertSafePseudoDelimiters(options);
  const resource = parseFtl(ftlContent, "The catalog");
  const broken = junkEntries(resource);
  if (broken.length > 0) {
    throw unparsableCatalogError(broken, "The catalog");
  }
  const textOptions = { ...options, prefix: "", suffix: "" };
  class PseudoVisitor extends Visitor {
    visitTextElement(node) {
      if (node.value.trim()) node.value = pseudoLocalizeText(node.value, textOptions);
    }
    visitPattern(node) {
      this.genericVisit(node);
      wrapPatternEdges(node, options);
    }
  }
  new PseudoVisitor().visit(resource);
  return serialize(resource, {});
}
export {
  pseudoLocalizeFtl,
  pseudoLocalizeText,
  splitPreservedTokens
};

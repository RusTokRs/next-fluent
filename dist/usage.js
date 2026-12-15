import { effectiveMessages, parseFtlSources } from "./ftl-parse.js";
import { buildKeyCandidates, withKebabKey } from "./utils.js";
import { Visitor } from "@fluent/syntax";
import { toFluentSource } from "./catalog.js";
const CALL_METHODS = ["raw", "rich", "attrs", "plain", "has"];
const FACTORIES = ["useTranslations", "getTranslations", "createTranslator"];
const IGNORE_MARKER = "next-fluent-ignore";
function readArgumentList(code, openParen, lexicalMask) {
  const args = [];
  let start = openParen + 1;
  let depth = 1;
  for (let index = openParen + 1; index < lexicalMask.length; index++) {
    const ch = lexicalMask[index];
    if (ch === "(" || ch === "{" || ch === "[") {
      depth++;
      continue;
    }
    if (ch === ")" || ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) {
        args.push(stripComments(code.slice(start, index)).trim());
        return args;
      }
      continue;
    }
    if (ch === "," && depth === 1) {
      args.push(stripComments(code.slice(start, index)).trim());
      start = index + 1;
    }
  }
  return void 0;
}
function scanStringLiteral(text, start) {
  const quote = text[start];
  if (quote !== '"' && quote !== "'" && quote !== "`") return -1;
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === quote) return i + 1;
    if (quote === "`" && ch === "$" && text[i + 1] === "{") return -1;
  }
  return -1;
}
function decodeStringLiteral(literal) {
  const templateQuote = String.fromCharCode(96);
  const quote = literal[0];
  if (quote !== '"' && quote !== "'" && quote !== templateQuote) return void 0;
  const raw = literal.slice(1, -1);
  let value = "";
  for (let index = 0; index < raw.length; index++) {
    const current = raw[index];
    if (current !== "\\") {
      if (quote !== templateQuote && (current === "\n" || current === "\r")) return void 0;
      if (quote === templateQuote && current === "\r") {
        if (raw[index + 1] === "\n") index++;
        value += "\n";
      } else {
        value += current;
      }
      continue;
    }
    const escaped = raw[++index];
    if (escaped === void 0) return void 0;
    switch (escaped) {
      case "b":
        value += "\b";
        break;
      case "f":
        value += "\f";
        break;
      case "n":
        value += "\n";
        break;
      case "r":
        value += "\r";
        break;
      case "t":
        value += "	";
        break;
      case "v":
        value += "\v";
        break;
      case "0":
        if (/[0-9]/.test(raw[index + 1] ?? "")) return void 0;
        value += "\0";
        break;
      case "\n":
        break;
      case "\r":
        if (raw[index + 1] === "\n") index++;
        break;
      case "x": {
        const digits = raw.slice(index + 1, index + 3);
        if (!/^[\da-fA-F]{2}$/.test(digits)) return void 0;
        value += String.fromCharCode(parseInt(digits, 16));
        index += 2;
        break;
      }
      case "u": {
        if (raw[index + 1] === "{") {
          const close = raw.indexOf("}", index + 2);
          if (close === -1) return void 0;
          const digits = raw.slice(index + 2, close);
          if (!/^[\da-fA-F]{1,6}$/.test(digits)) return void 0;
          const codePoint = parseInt(digits, 16);
          if (codePoint > 1114111) return void 0;
          value += String.fromCodePoint(codePoint);
          index = close;
        } else {
          const digits = raw.slice(index + 1, index + 5);
          if (!/^[\da-fA-F]{4}$/.test(digits)) return void 0;
          value += String.fromCharCode(parseInt(digits, 16));
          index += 4;
        }
        break;
      }
      case "\\":
      case "'":
      case '"':
      case "/":
      case "$":
        value += escaped;
        break;
      default:
        if (escaped === templateQuote) {
          value += escaped;
          break;
        }
        return void 0;
    }
  }
  return value;
}
const SIMPLE_TYPE_REFERENCE = String.raw`[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*`;
const TYPE_ONLY_SUFFIX = new RegExp(
  `^(?:as\\s+(?:const(?:\\s+satisfies\\s+${SIMPLE_TYPE_REFERENCE})?|${SIMPLE_TYPE_REFERENCE})|satisfies\\s+${SIMPLE_TYPE_REFERENCE})$`
);
function staticString(argument) {
  const text = argument.trim();
  const end = scanStringLiteral(text, 0);
  if (end === -1) return void 0;
  const rest = text.slice(end).trim();
  if (rest !== "" && rest !== "!" && !TYPE_ONLY_SUFFIX.test(rest)) return void 0;
  return decodeStringLiteral(text.slice(0, end));
}
const NAMESPACE_ARGUMENT = {
  useTranslations: 0,
  getTranslations: 0,
  // `createTranslator(bundle, namespaceOrFallbackOrOpts?, maybeNamespace?)`: the
  // bundle always comes first, and the namespace may be the second argument, a
  // `namespace` property in it, or — when that argument is a fallback bundle —
  // the third one.
  createTranslator: 1
};
const OBJECT_LITERAL = /^\{[\s\S]*\}$/;
function stripComments(source) {
  let result = "";
  for (let index = 0; index < source.length; ) {
    const ch = source[index];
    if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) {
      const end = scanStringLiteral(source, index);
      if (end === -1) return source;
      result += source.slice(index, end);
      index = end;
      continue;
    }
    if (ch === "/" && source[index + 1] === "/") {
      index += 2;
      while (index < source.length && source[index] !== "\n" && source[index] !== "\r") index++;
      result += " ";
      continue;
    }
    if (ch === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      if (end === -1) return source;
      result += " ";
      index = end + 2;
      continue;
    }
    result += ch;
    index++;
  }
  return result;
}
function containsTemplateLiteral(source) {
  const templateQuote = String.fromCharCode(96);
  for (let index = 0; index < source.length; index++) {
    const ch = source[index];
    if (ch === "'" || ch === '"') {
      const end = scanStringLiteral(source, index);
      if (end === -1) return true;
      index = end - 1;
    } else if (ch === templateQuote) {
      return true;
    }
  }
  return false;
}
function readObjectNamespace(text) {
  const uncommented = stripComments(text);
  if (containsTemplateLiteral(uncommented)) return { found: false, unreadable: true, hasLocales: false };
  const masked = maskNonCode(uncommented);
  let hasLocales = false;
  const properties = [];
  const stack = [];
  let start = 1;
  for (let index = 1; index < uncommented.length - 1; index++) {
    const ch = masked[index];
    if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if (ch === "(") stack.push(")");
    else if (ch === "}" || ch === "]" || ch === ")") {
      if (stack.pop() !== ch) return { found: false, unreadable: true, hasLocales };
    } else if (ch === "," && stack.length === 0) {
      properties.push([start, index]);
      start = index + 1;
    }
  }
  if (stack.length !== 0) return { found: false, unreadable: true, hasLocales };
  properties.push([start, uncommented.length - 1]);
  let namespace;
  let found = false;
  let unreadable = false;
  for (const [from, to] of properties) {
    const raw = uncommented.slice(from, to).trim();
    if (!raw) continue;
    if (/^\s*\.\.\./.test(masked.slice(from, to))) {
      unreadable = true;
      continue;
    }
    const nested = [];
    let colon = -1;
    for (let index = from; index < to; index++) {
      const ch = masked[index];
      if (ch === "{") nested.push("}");
      else if (ch === "[") nested.push("]");
      else if (ch === "(") nested.push(")");
      else if (ch === "}" || ch === "]" || ch === ")") {
        if (nested.pop() !== ch) {
          unreadable = true;
          break;
        }
      } else if (ch === ":" && nested.length === 0) {
        colon = index;
        break;
      }
    }
    if (unreadable) break;
    if (colon === -1) {
      if (raw === "locales" || /^locales\s*\(/.test(raw) || /^(?:get|set)\s+locales\b/.test(raw)) hasLocales = true;
      if (raw === "namespace" || /^namespace\s*\(/.test(raw) || /^(?:get|set)\s+namespace\b/.test(raw) || raw.startsWith("[")) unreadable = true;
      continue;
    }
    const keyText = uncommented.slice(from, colon).trim();
    const valueText = uncommented.slice(colon + 1, to).trim();
    let key;
    if (keyText === "namespace") key = "namespace";
    else if (keyText === "locales") key = "locales";
    else if (keyText.startsWith("[") && keyText.endsWith("]")) {
      key = staticString(keyText.slice(1, -1).trim());
      if (key === void 0) {
        unreadable = true;
        continue;
      }
    } else key = staticString(keyText);
    if (key === "locales") hasLocales = true;
    if (key === "namespace") {
      const value = staticString(valueText);
      if (value === void 0) unreadable = true;
      else {
        found = true;
        namespace = value || void 0;
      }
    }
  }
  return unreadable ? { found: false, unreadable: true, hasLocales } : { namespace, found, unreadable: false, hasLocales };
}
function factoryNamespace(name, args) {
  const readNamespaceArgument = (argument) => {
    const text = argument?.trim() ?? "";
    if (text === "" || text === "null" || text === "undefined") return { known: true };
    const value = staticString(text);
    return value === void 0 ? { known: false } : { namespace: value || void 0, known: true };
  };
  if (name === "createTranslator") {
    const second = args[1]?.trim() ?? "";
    const maybeNamespace = args[2];
    if (second === "" || second === "null" || second === "undefined") {
      return readNamespaceArgument(maybeNamespace);
    }
    const secondValue = staticString(second);
    if (secondValue !== void 0) {
      return { namespace: secondValue || void 0, known: true };
    }
    if (OBJECT_LITERAL.test(second)) {
      const parsed = readObjectNamespace(second);
      if (parsed.hasLocales) return readNamespaceArgument(maybeNamespace);
      if (parsed.unreadable) return { known: false };
      if (parsed.found) return { namespace: parsed.namespace, known: true };
      return readNamespaceArgument(maybeNamespace);
    }
    return { known: false };
  }
  let namespace;
  let literal = false;
  let unreadable = false;
  for (const arg of args.slice(NAMESPACE_ARGUMENT[name] ?? 0)) {
    const text = arg.trim();
    if (text === "" || text === "null" || text === "undefined") continue;
    const value = staticString(text);
    if (value !== void 0) {
      literal = true;
      namespace = value || void 0;
      continue;
    }
    if (OBJECT_LITERAL.test(text)) {
      const parsed = readObjectNamespace(text);
      if (parsed.unreadable) unreadable = true;
      else if (parsed.found) {
        literal = true;
        namespace = parsed.namespace;
      }
      continue;
    }
    unreadable = true;
  }
  return literal || !unreadable ? { namespace, known: true } : { namespace: void 0, known: false };
}
function ignoredLines(content) {
  const ignored = /* @__PURE__ */ new Set();
  const lines = maskNonCode(content, { commentsOnly: true }).split("\n");
  lines.forEach((line, index) => {
    if (!line.includes(IGNORE_MARKER)) return;
    ignored.add(index + 1);
    ignored.add(index + 2);
  });
  return ignored;
}
function skipLiteral(source, start) {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (quote === "`" && ch === "$" && source[i + 1] === "{") {
      let depth = 1;
      i += 2;
      while (i < source.length && depth > 0) {
        const inner = source[i];
        if (inner === "{") depth++;
        else if (inner === "}") depth--;
        else if (inner === '"' || inner === "'" || inner === "`") {
          i = skipLiteral(source, i);
          continue;
        }
        i++;
      }
      continue;
    }
    if (ch === quote) return i + 1;
    i++;
  }
  return source.length;
}
function skipRegex(source, start) {
  let i = start + 1;
  let inClass = false;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "\n") return start;
    if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    else if (ch === "/" && !inClass) {
      i++;
      while (i < source.length && /[a-z]/.test(source[i])) i++;
      return i;
    }
    i++;
  }
  return start;
}
const REGEX_PRECEDING_KEYWORDS = /* @__PURE__ */ new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "case",
  "do",
  "else",
  "yield",
  "await",
  "throw"
]);
const CONTROL_PAREN_KEYWORDS = /* @__PURE__ */ new Set(["if", "while", "for", "with"]);
function isControlParenOpening(source, index) {
  let cursor = index;
  while (cursor > 0 && /\s/.test(source[cursor - 1])) cursor--;
  while (cursor >= 2 && source.slice(cursor - 2, cursor) === "*/") {
    const commentStart = source.lastIndexOf("/*", cursor - 2);
    if (commentStart === -1) return false;
    cursor = commentStart;
    while (cursor > 0 && /\s/.test(source[cursor - 1])) cursor--;
  }
  const end = cursor;
  while (cursor > 0 && /[A-Za-z0-9_$]/.test(source[cursor - 1])) cursor--;
  const keyword = source.slice(cursor, end);
  if (!CONTROL_PAREN_KEYWORDS.has(keyword)) return false;
  return source[cursor - 1] !== "." && source[cursor - 1] !== "#";
}
function regexAllowed(source, index, lastSignificant, lastClosedParenWasControl) {
  if (lastSignificant === "") return true;
  if (lastSignificant === ")") return lastClosedParenWasControl;
  if (lastSignificant === "+" || lastSignificant === "-") {
    let end = index;
    while (end > 0 && /\s/.test(source[end - 1])) end--;
    if (source[end - 1] === lastSignificant && source[end - 2] === lastSignificant) return false;
  }
  if (/[A-Za-z0-9_$\])]/.test(lastSignificant)) {
    let end = index;
    while (end > 0 && /\s/.test(source[end - 1])) end--;
    let wordEnd = end;
    while (wordEnd > 0 && /[A-Za-z_$]/.test(source[wordEnd - 1])) wordEnd--;
    const word = source.slice(wordEnd, end);
    return word !== "" && REGEX_PRECEDING_KEYWORDS.has(word);
  }
  return true;
}
function maskNonCode(source, options = {}) {
  const commentsOnly = options.commentsOnly ?? false;
  const preserveTemplateDelimiters = options.preserveTemplateDelimiters ?? false;
  const out = source.split("");
  const blank = (from, to) => {
    for (let i2 = from; i2 < to && i2 < out.length; i2++) {
      if (out[i2] !== "\n") out[i2] = " ";
    }
  };
  const stack = [];
  const parenStack = [];
  let i = 0;
  let lastSignificant = "";
  let lastClosedParenWasControl = false;
  while (i < source.length) {
    const ch = source[i];
    const top = stack[stack.length - 1];
    if (top === "template") {
      if (ch === "\\") {
        out[i] = " ";
        if (source[i + 1] !== "\n") out[i + 1] = " ";
        i += 2;
        continue;
      }
      if (ch === "`") {
        out[i] = " ";
        stack.pop();
        lastSignificant = ")";
        lastClosedParenWasControl = false;
        i++;
        continue;
      }
      if (ch === "$" && source[i + 1] === "{") {
        if (!preserveTemplateDelimiters) {
          out[i] = " ";
          out[i + 1] = " ";
        }
        stack.push(1);
        lastSignificant = "{";
        lastClosedParenWasControl = false;
        i += 2;
        continue;
      }
      if (ch !== "\n") out[i] = " ";
      i++;
      continue;
    }
    if (typeof top === "number") {
      if (ch === "{") {
        stack[stack.length - 1] = top + 1;
        lastSignificant = ch;
        i++;
        continue;
      }
      if (ch === "}") {
        if (top === 1) {
          stack.pop();
          if (!preserveTemplateDelimiters) out[i] = " ";
          lastSignificant = "}";
          lastClosedParenWasControl = false;
          i++;
          continue;
        }
        stack[stack.length - 1] = top - 1;
        lastSignificant = ch;
        i++;
        continue;
      }
    }
    if (ch === "/" && source[i + 1] === "/") {
      const end = source.indexOf("\n", i);
      if (!commentsOnly) blank(i, end === -1 ? source.length : end);
      i = end === -1 ? source.length : end;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      const end = close === -1 ? source.length : close + 2;
      if (!commentsOnly) blank(i, end);
      i = end;
      continue;
    }
    if (ch === "`") {
      out[i] = " ";
      stack.push("template");
      lastClosedParenWasControl = false;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = skipLiteral(source, i);
      blank(i, end);
      i = end;
      lastSignificant = ")";
      lastClosedParenWasControl = false;
      continue;
    }
    if (ch === "/" && regexAllowed(source, i, lastSignificant, lastClosedParenWasControl)) {
      const end = skipRegex(source, i);
      if (end > i) {
        blank(i, end);
        i = end;
        lastSignificant = ")";
        lastClosedParenWasControl = false;
        continue;
      }
    }
    if (ch === "(") {
      parenStack.push(isControlParenOpening(source, i));
      lastClosedParenWasControl = false;
      if (commentsOnly) blank(i, i + 1);
      lastSignificant = ch;
      i++;
      continue;
    }
    if (ch === ")") {
      lastClosedParenWasControl = parenStack.pop() ?? false;
      if (commentsOnly) blank(i, i + 1);
      lastSignificant = ch;
      i++;
      continue;
    }
    if (commentsOnly) blank(i, i + 1);
    if (!/\s/.test(ch)) lastSignificant = ch;
    i++;
  }
  return out.join("");
}
function createLineCounter(masked) {
  let scanned = 0;
  let line = 1;
  return (index) => {
    for (let i = scanned; i < index; i++) {
      if (masked[i] === "\n") line++;
    }
    scanned = Math.max(scanned, index);
    return line;
  };
}
const JSX_COMPONENT = /<FormattedMessage(?![A-Za-z0-9_$])/g;
const JSX_ORIGIN = "<FormattedMessage>";
function jsxIdArgument(content, masked, tagStart) {
  let argument;
  let depth = 0;
  const attribute = /id\s*=/y;
  const spread = /\{\s*\.\.\./y;
  for (let i = tagStart + "<FormattedMessage".length; i < masked.length; i++) {
    const ch = masked[i];
    if (depth === 0 && ch === ">") return argument;
    if (ch === "{") {
      spread.lastIndex = i;
      if (depth === 0 && spread.test(masked)) {
        if (argument !== void 0) argument = "...props";
      }
      depth++;
      continue;
    }
    if (ch === "}") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth !== 0 || !/\s/.test(masked[i - 1])) continue;
    attribute.lastIndex = i;
    if (!attribute.exec(masked)) continue;
    let valueStart = attribute.lastIndex;
    while (valueStart < content.length && /\s/.test(content[valueStart])) valueStart++;
    const first = content[valueStart];
    if (first === "{") {
      let braces = 1;
      let end = valueStart + 1;
      for (; end < masked.length; end++) {
        if (masked[end] === "{") braces++;
        else if (masked[end] === "}" && --braces === 0) break;
      }
      if (braces !== 0) return void 0;
      argument = stripComments(content.slice(valueStart + 1, end)).trim();
      i = end;
    } else if (first === '"' || first === "'") {
      const end = content.indexOf(first, valueStart + 1);
      if (end === -1) return void 0;
      const raw = content.slice(valueStart + 1, end);
      argument = /&(?:#\d+|#x[\da-f]+|[a-z][\w]*);/i.test(raw) ? "JSX entity expression" : JSON.stringify(raw);
      i = end;
    } else {
      argument = /^[^\s/>]+/.exec(content.slice(valueStart))?.[0];
      i = valueStart + (argument?.length ?? 0) - 1;
    }
  }
  return void 0;
}
function indexUsageScopes(masked) {
  const scopes = [{ bindings: /* @__PURE__ */ new Map() }];
  const ids = new Int32Array(masked.length + 1);
  let current = 0;
  const parents = [];
  for (let index = 0; index < masked.length; index++) {
    ids[index] = current;
    if (masked[index] === "{") {
      parents.push(current);
      scopes.push({ parent: scopes[current], bindings: /* @__PURE__ */ new Map() });
      current = scopes.length - 1;
    } else if (masked[index] === "}") {
      current = parents.pop() ?? 0;
    }
  }
  ids[masked.length] = current;
  return (index) => scopes[ids[index]];
}
function addUsageBinding(scope, name, binding) {
  const entries = scope.bindings.get(name) ?? [];
  entries.push(binding);
  scope.bindings.set(name, entries);
  return entries;
}
function visibleUsageBinding(scope, name, index) {
  for (let current = scope; current; current = current.parent) {
    const entries = current.bindings.get(name);
    if (!entries) continue;
    let low = 0;
    let high = entries.length;
    while (low < high) {
      const middle = low + high >>> 1;
      if (entries[middle].index < index) low = middle + 1;
      else high = middle;
    }
    if (low > 0) return { binding: entries[low - 1], beforeDeclaration: false, scope: current };
    return {
      binding: entries[0],
      beforeDeclaration: entries.length !== 1 || !entries[0].translator,
      scope: current
    };
  }
  return { beforeDeclaration: false };
}
function isAliasEnd(content, masked, end) {
  let next = end;
  while (next < masked.length && /\s/.test(masked[next])) next++;
  if (next === masked.length || masked[next] === ";" || masked[next] === "}") return true;
  return /[\r\n]/.test(content.slice(end, next)) && !/[([.\x60?+\-*/%&|^<>=!,:]/.test(masked[next]);
}
function importModuleName(content, afterFrom) {
  let start = afterFrom;
  while (start < content.length) {
    if (/\s/.test(content[start])) {
      start++;
      continue;
    }
    if (content.startsWith("//", start)) {
      const end2 = content.indexOf("\n", start + 2);
      start = end2 === -1 ? content.length : end2 + 1;
      continue;
    }
    if (content.startsWith("/*", start)) {
      const end2 = content.indexOf("*/", start + 2);
      start = end2 === -1 ? content.length : end2 + 2;
      continue;
    }
    break;
  }
  const end = scanStringLiteral(content, start);
  if (end === -1 || content[start] !== "'" && content[start] !== '"') return void 0;
  return staticString(content.slice(start, end));
}
function importedFactories(content, masked) {
  const aliases = new Map(FACTORIES.map((name) => [name, name]));
  const isAllowed = (moduleName, imported) => moduleName === "@rustokrs/next-fluent" || moduleName === "@rustokrs/next-fluent/client" && imported === "useTranslations" || moduleName === "@rustokrs/next-fluent/server" && imported === "getTranslations" || moduleName === "@rustokrs/next-fluent/factory" && imported === "createTranslator";
  const imports = /\bimport\s*\{([^{}]*)\}\s*from\b/g;
  for (const match of masked.matchAll(imports)) {
    const moduleName = importModuleName(content, match.index + match[0].length);
    for (const specifier of match[1].split(",")) {
      const named = /^\s*([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*$/.exec(specifier);
      if (!named) continue;
      const imported = named[1];
      const local = named[2] ?? imported;
      if (FACTORIES.includes(imported) && isAllowed(moduleName, imported)) aliases.set(local, imported);
      else aliases.delete(local);
    }
  }
  const namespaces = /\bimport\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s*from\b/g;
  for (const match of masked.matchAll(namespaces)) {
    const moduleName = importModuleName(content, match.index + match[0].length);
    for (const factory of FACTORIES) {
      if (isAllowed(moduleName, factory)) aliases.set(match[1] + "." + factory, factory);
    }
  }
  return aliases;
}
function matchingDelimiter(source, openIndex) {
  const opening = source[openIndex];
  const pairs = { "(": ")", "{": "}", "[": "]" };
  const first = pairs[opening];
  if (!first) return -1;
  const stack = [first];
  for (let index = openIndex + 1; index < source.length; index++) {
    const ch = source[index];
    if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return index;
    }
  }
  return -1;
}
function splitTopLevel(source) {
  const parts = [];
  const closers = [];
  let start = 0;
  for (let index = 0; index < source.length; index++) {
    const ch = source[index];
    if (ch === "(") closers.push(")");
    else if (ch === "{") closers.push("}");
    else if (ch === "[") closers.push("]");
    else if ((ch === ")" || ch === "}" || ch === "]") && closers[closers.length - 1] === ch) closers.pop();
    else if (ch === "," && closers.length === 0) {
      parts.push(source.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(source.slice(start));
  return parts;
}
function topLevelIndex(source, delimiter) {
  const closers = [];
  for (let index = 0; index < source.length; index++) {
    const ch = source[index];
    if (ch === "(") closers.push(")");
    else if (ch === "{") closers.push("}");
    else if (ch === "[") closers.push("]");
    else if ((ch === ")" || ch === "}" || ch === "]") && closers[closers.length - 1] === ch) closers.pop();
    else if (ch === delimiter && closers.length === 0) return index;
  }
  return -1;
}
function bindingPatternNames(pattern) {
  let value = pattern.trim();
  const defaultAt = topLevelIndex(value, "=");
  if (defaultAt !== -1) value = value.slice(0, defaultAt).trim();
  const typeAt = topLevelIndex(value, ":");
  if (typeAt !== -1) value = value.slice(0, typeAt).trim();
  value = value.replace(/^\.\.\./, "").trim();
  const identifier = /^([A-Za-z_$][\w$]*)\??$/.exec(value);
  if (identifier) return [identifier[1]];
  if (value.startsWith("{") && value.endsWith("}")) {
    return splitTopLevel(value.slice(1, -1)).flatMap((entry) => {
      const item = entry.trim();
      if (!item) return [];
      if (item.startsWith("...")) return bindingPatternNames(item.slice(3));
      const colon = topLevelIndex(item, ":");
      if (colon !== -1) return bindingPatternNames(item.slice(colon + 1));
      if (item.startsWith("[")) return [];
      return bindingPatternNames(item);
    });
  }
  if (value.startsWith("[") && value.endsWith("]")) {
    return splitTopLevel(value.slice(1, -1)).flatMap(bindingPatternNames);
  }
  return [];
}
function parameterBindingNames(parameters) {
  return splitTopLevel(parameters).flatMap(bindingPatternNames);
}
function collectCallSites(file) {
  const { content } = file;
  const masked = maskNonCode(content);
  const argumentMask = maskNonCode(content, { preserveTemplateDelimiters: true });
  const lineAt = createLineCounter(masked);
  const bindings = /* @__PURE__ */ new Map();
  const sites = [];
  const suppressed = ignoredLines(content);
  const found = [];
  const scopeAt = indexUsageScopes(masked);
  const declarations = [];
  const declarationNameIndexes = /* @__PURE__ */ new Set();
  const assignmentExclusionRanges = [];
  const declarationPattern = /(?<![\w$])(const|let|var)\s+([A-Za-z_$][\w$]*)(?=\s*[=:;])/g;
  const factories = importedFactories(content, masked);
  const annotation = /\s*:\s*[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*(?:\s*<[^<>{};=()\r\n]*>)?/y;
  const factoryInitializer = /\s*=\s*(?:await\s+)?([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*\(/y;
  const factoryCall = /\s*(?:await\s+)?([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*\(/y;
  const aliasInitializer = /\s*=\s*([A-Za-z_$][\w$]*)/y;
  const assignmentAlias = /\s*([A-Za-z_$][\w$]*)/y;
  const touched = /* @__PURE__ */ new Set();
  for (const match of masked.matchAll(declarationPattern)) {
    const index = match.index;
    const name = match[2];
    const nameIndex = index + match[0].lastIndexOf(name);
    declarationNameIndexes.add(nameIndex);
    const binding = {
      index,
      known: false,
      translator: false,
      immutable: match[1] === "const"
    };
    touched.add(addUsageBinding(scopeAt(index), name, binding));
    declarations.push({ index, end: index + match[0].length, name, nameIndex, binding });
  }
  const destructuringDeclarations = /(?<![\w$])(?:const|let|var)\s+([\x7B\x5B])/g;
  for (const match of masked.matchAll(destructuringDeclarations)) {
    const declarationIndex = match.index;
    const openIndex = declarationIndex + match[0].length - 1;
    const closeIndex = matchingDelimiter(masked, openIndex);
    if (closeIndex === -1) continue;
    let assignmentIndex = closeIndex + 1;
    while (assignmentIndex < masked.length && /\s/.test(masked[assignmentIndex])) assignmentIndex++;
    if (masked[assignmentIndex] === ":") {
      const typeStart = assignmentIndex + 1;
      const equals = topLevelIndex(masked.slice(typeStart), "=");
      if (equals === -1) continue;
      assignmentIndex = typeStart + equals;
      while (assignmentIndex < masked.length && /\s/.test(masked[assignmentIndex])) assignmentIndex++;
    }
    if (masked[assignmentIndex] !== "=") continue;
    const immutable = /^\s*const\b/.test(masked.slice(declarationIndex, openIndex));
    const names = bindingPatternNames(masked.slice(openIndex, closeIndex + 1));
    for (const name of names) {
      touched.add(addUsageBinding(scopeAt(declarationIndex), name, {
        index: declarationIndex,
        known: false,
        translator: false,
        immutable
      }));
    }
    assignmentExclusionRanges.push({
      start: openIndex,
      end: assignmentIndex + 1,
      names: new Set(names)
    });
  }
  const parameterPatterns = [
    /\bfunction\s*\*?\s*(?:[A-Za-z_$][\w$]*\s*)?\(([^)]*)\)\s*\{/g,
    /\(([^()]*)\)\s*=>\s*\{/g,
    /(?<![\w$])([A-Za-z_$][\w$]*)(?:\?\s*)?(?:\s*:\s*[^=\n,]+)?\s*=>\s*\{/g
  ];
  const parameterRanges = assignmentExclusionRanges;
  for (const pattern of parameterPatterns) {
    for (const match of masked.matchAll(pattern)) {
      const index = match.index + match[0].length - 1;
      const parameterStart = match.index + match[0].indexOf(match[1]);
      const names = parameterBindingNames(match[1]);
      if (match[1].length > 0) {
        parameterRanges.push({
          start: parameterStart,
          end: parameterStart + match[1].length,
          names: new Set(names)
        });
      }
      const scope = scopeAt(index + 1);
      for (const name of names) {
        touched.add(addUsageBinding(scope, name, {
          index,
          known: false,
          translator: false,
          immutable: false,
          parameter: true
        }));
      }
    }
  }
  parameterRanges.sort((a, b) => a.start - b.start);
  const rangePrefixMaxEnd = [];
  let maximumRangeEnd = 0;
  for (const range of parameterRanges) {
    maximumRangeEnd = Math.max(maximumRangeEnd, range.end);
    rangePrefixMaxEnd.push(maximumRangeEnd);
  }
  for (const entries of touched) entries.sort((a, b) => a.index - b.index);
  for (const { index, end, name, binding } of declarations) {
    annotation.lastIndex = end;
    const initializerStart = annotation.exec(masked) ? annotation.lastIndex : end;
    factoryInitializer.lastIndex = initializerStart;
    const factory = factoryInitializer.exec(masked);
    const factoryToken = factory?.[1].replace(/\s*\.\s*/g, ".");
    const factoryName = factoryToken && factories.get(factoryToken);
    const factoryRoot = factoryToken?.split(".")[0];
    if (factory && factoryName && factoryRoot && !visibleUsageBinding(scopeAt(index), factoryRoot, index).binding) {
      const args = readArgumentList(content, factoryInitializer.lastIndex - 1, argumentMask);
      if (args === void 0) continue;
      const { namespace, known } = factoryNamespace(factoryName, args);
      binding.namespace = namespace;
      binding.known = known;
      binding.translator = true;
    } else if (factory && factoryName && factoryRoot) {
      binding.invalidated = true;
    } else if (binding.immutable) {
      aliasInitializer.lastIndex = initializerStart;
      const alias = aliasInitializer.exec(masked);
      if (!alias || !isAliasEnd(content, masked, aliasInitializer.lastIndex)) continue;
      const target = visibleUsageBinding(scopeAt(index), alias[1], index);
      if (!target.binding?.translator || !target.binding.immutable || target.beforeDeclaration) continue;
      binding.namespace = target.binding.namespace;
      binding.known = target.binding.known;
      binding.translator = true;
    }
    if (binding.translator) bindings.set(name, binding.namespace);
  }
  const assignmentPattern = /(?<![\w$])([A-Za-z_$][\w$]*)\s*(\?\?=|&&=|\|\|=|\+=|-=|\*=|\/=|%=|=|\+\+|--)/g;
  for (const match of masked.matchAll(assignmentPattern)) {
    const name = match[1];
    const nameIndex = match.index;
    if (match[2] === "=" && (masked[nameIndex + match[0].length] === "=" || masked[nameIndex + match[0].length] === ">")) continue;
    if (declarationNameIndexes.has(nameIndex)) continue;
    let rangeLow = 0;
    let rangeHigh = parameterRanges.length;
    while (rangeLow < rangeHigh) {
      const middle = rangeLow + rangeHigh >>> 1;
      if (parameterRanges[middle].start <= nameIndex) rangeLow = middle + 1;
      else rangeHigh = middle;
    }
    let isParameterBindingWrite = false;
    for (let rangeIndex = rangeLow - 1; rangeIndex >= 0 && rangePrefixMaxEnd[rangeIndex] > nameIndex; rangeIndex--) {
      const range = parameterRanges[rangeIndex];
      if (range.end > nameIndex && range.names.has(name)) {
        isParameterBindingWrite = true;
        break;
      }
    }
    if (isParameterBindingWrite) continue;
    let before = nameIndex - 1;
    while (before >= 0 && /\s/.test(masked[before])) before--;
    if (masked[before] === "." || masked[before] === "#") continue;
    const visible = visibleUsageBinding(scopeAt(nameIndex), name, nameIndex);
    if (!visible.binding || !visible.scope || visible.binding.immutable) continue;
    const next = {
      index: nameIndex,
      known: false,
      translator: false,
      immutable: false,
      invalidated: true
    };
    if (match[2] === "=") {
      const rhsStart = nameIndex + match[0].length;
      factoryCall.lastIndex = rhsStart;
      const factory = factoryCall.exec(masked);
      const factoryToken = factory?.[1].replace(/\s*\.\s*/g, ".");
      const factoryName = factoryToken && factories.get(factoryToken);
      const factoryRoot = factoryToken?.split(".")[0];
      if (factory && factoryName && factoryRoot && !visibleUsageBinding(scopeAt(nameIndex), factoryRoot, nameIndex).binding) {
        const args = readArgumentList(content, factoryCall.lastIndex - 1, argumentMask);
        if (args !== void 0) {
          const resolved = factoryNamespace(factoryName, args);
          next.namespace = resolved.namespace;
          next.known = resolved.known;
          next.translator = true;
          next.invalidated = false;
        }
      } else {
        assignmentAlias.lastIndex = rhsStart;
        const alias = assignmentAlias.exec(masked);
        if (alias && isAliasEnd(content, masked, assignmentAlias.lastIndex)) {
          const target = visibleUsageBinding(scopeAt(nameIndex), alias[1], nameIndex);
          if (target.binding?.translator && !target.beforeDeclaration) {
            next.namespace = target.binding.namespace;
            next.known = target.binding.known;
            next.translator = true;
            next.invalidated = false;
          }
        }
      }
    }
    const entries = addUsageBinding(visible.scope, name, next);
    touched.add(entries);
    if (next.translator) bindings.set(name, next.namespace);
  }
  for (const entries of touched) entries.sort((a, b) => a.index - b.index);
  const bareNames = /* @__PURE__ */ new Set(["t", "translate"]);
  const methodAlternatives = CALL_METHODS.join("|");
  const callPattern = new RegExp(
    "(?<![\\w$])([A-Za-z_$][\\w$]*)(?:(?:\\s*\\?\\.|\\s*\\.)\\s*(" + methodAlternatives + "))?\\s*(?:\\?\\.)?\\s*\\(",
    "g"
  );
  for (const match of masked.matchAll(callPattern)) {
    const name = match[1];
    if (!bindings.has(name) && (!bareNames.has(name) || factories.has(name))) continue;
    let before = match.index - 1;
    while (before >= 0 && /\s/.test(masked[before])) before--;
    if (masked[before] === "#" || masked[before] === "." && masked.slice(before - 2, before + 1) !== "...") continue;
    const visible = visibleUsageBinding(scopeAt(match.index), name, match.index);
    const binding = visible.binding;
    const recognized = binding?.translator === true;
    if (!recognized && binding !== void 0 && !binding.parameter && (binding.invalidated || !bareNames.has(name))) continue;
    if (!recognized && !bareNames.has(name)) continue;
    const known = binding?.translator === true && binding.known && !visible.beforeDeclaration;
    const ambiguous = visible.beforeDeclaration || binding === void 0 && bindings.has(name);
    const args = readArgumentList(content, match.index + match[0].length - 1, argumentMask);
    if (args === void 0) continue;
    const argument = args[0] ?? "";
    const possiblyPassedTranslator = (binding === void 0 || binding.parameter === true) && bindings.has(name);
    if (!recognized && !possiblyPassedTranslator && staticString(argument) === void 0) continue;
    found.push({
      index: match.index,
      site: {
        method: match[2],
        argument,
        namespace: known ? binding?.namespace : void 0,
        namespaceKnown: known,
        ambiguous,
        namespaceNote: recognized && !known && !ambiguous ? '"' + name + '" is created with a namespace argument that is not a string literal, so the key cannot be verified against one namespace.' : void 0
      }
    });
  }
  JSX_COMPONENT.lastIndex = 0;
  for (let match = JSX_COMPONENT.exec(masked); match; match = JSX_COMPONENT.exec(masked)) {
    const argument = jsxIdArgument(content, masked, match.index);
    if (argument === void 0 || argument === "") continue;
    found.push({
      index: match.index,
      site: {
        method: void 0,
        argument,
        namespaceKnown: false,
        ambiguous: false,
        origin: JSX_ORIGIN
      }
    });
  }
  found.sort((a, b) => a.index - b.index);
  for (const { index, site } of found) {
    const line = lineAt(index);
    sites.push({ ...site, line, ignored: suppressed.has(line) });
  }
  return { bindings, sites };
}
class UsageReferences extends Visitor {
  keys = /* @__PURE__ */ new Set();
  visitMessageReference(node) {
    this.keys.add(node.id.name + (node.attribute ? "." + node.attribute.name : ""));
    this.genericVisit(node);
  }
  visitTermReference(node) {
    this.keys.add("-" + node.id.name + (node.attribute ? "." + node.attribute.name : ""));
    this.genericVisit(node);
  }
}
function indexCatalog(source) {
  const resource = parseFtlSources(toFluentSource(source), "The catalog");
  const keys = /* @__PURE__ */ new Set();
  const withAttributes = /* @__PURE__ */ new Set();
  const withValue = /* @__PURE__ */ new Set();
  const attributeOnly = /* @__PURE__ */ new Set();
  const dependencies = /* @__PURE__ */ new Map();
  const addDependencies = (key, pattern) => {
    const collector = new UsageReferences();
    collector.visit(pattern);
    dependencies.set(key, collector.keys);
  };
  for (const entry of effectiveMessages(resource).values()) {
    if (entry.value) {
      keys.add(entry.id.name);
      withValue.add(entry.id.name);
      addDependencies(entry.id.name, entry.value);
    } else if (entry.attributes.length > 0) {
      attributeOnly.add(entry.id.name);
    }
    for (const attr of entry.attributes) {
      keys.add(`${entry.id.name}.${attr.id.name}`);
      withAttributes.add(entry.id.name);
      addDependencies(entry.id.name + "." + attr.id.name, attr.value);
    }
  }
  const terms = /* @__PURE__ */ new Map();
  for (const entry of resource.body) {
    if (entry.type === "Term") terms.set(entry.id.name, entry);
  }
  for (const entry of terms.values()) {
    addDependencies("-" + entry.id.name, entry.value);
    for (const attr of entry.attributes) {
      addDependencies("-" + entry.id.name + "." + attr.id.name, attr.value);
    }
  }
  return { keys, withAttributes, withValue, attributeOnly, dependencies };
}
function findInAnyNamespace(index, key, accept) {
  const matches = [];
  const kebab = withKebabKey(key);
  const matchesSuffix = (candidate, suffix) => candidate === suffix || candidate.endsWith("-" + suffix);
  const consider = (candidate) => {
    if (!accept(candidate)) return;
    const dot = candidate.lastIndexOf(".");
    if (dot === -1) {
      if (matchesSuffix(candidate, kebab)) matches.push(candidate);
      return;
    }
    const keyDot = key.lastIndexOf(".");
    if (keyDot === -1 ? candidate.slice(dot + 1) === key : candidate.slice(dot + 1) === key.slice(keyDot + 1) && matchesSuffix(candidate.slice(0, dot), withKebabKey(key.slice(0, keyDot)))) {
      matches.push(candidate);
    }
  };
  for (const candidate of index.keys) consider(candidate);
  for (const candidate of index.attributeOnly) consider(candidate);
  return matches;
}
function isIgnored(key, ignore) {
  return ignore.some((prefix) => key === prefix || key.startsWith(`${prefix}.`) || key.startsWith(`${prefix}-`));
}
function analyzeUsage(catalogs, sources, options = {}) {
  const locales = Object.keys(catalogs);
  const referenceLocale = options.referenceLocale ?? locales[0] ?? "";
  if (referenceLocale && !Object.prototype.hasOwnProperty.call(catalogs, referenceLocale)) {
    throw new Error(
      `[next-fluent] Reference locale "${referenceLocale}" is not part of the analyzed catalogs (${locales.join(", ")}).`
    );
  }
  const index = referenceLocale ? indexCatalog(catalogs[referenceLocale]) : {
    keys: /* @__PURE__ */ new Set(),
    withAttributes: /* @__PURE__ */ new Set(),
    withValue: /* @__PURE__ */ new Set(),
    attributeOnly: /* @__PURE__ */ new Set(),
    dependencies: /* @__PURE__ */ new Map()
  };
  const ignore = options.ignore ?? [];
  const usedKeys = /* @__PURE__ */ new Set();
  const issues = [];
  let dynamicSites = 0;
  for (const file of sources) {
    const { sites } = collectCallSites(file);
    for (const site of sites) {
      const key = staticString(site.argument);
      if (key === void 0) {
        if (site.argument.trim() !== "" && !site.ignored) {
          dynamicSites++;
          issues.push({
            kind: "dynamic",
            file: file.path,
            line: site.line,
            message: `Key is not a string literal and cannot be checked statically${site.origin ? ` (${site.origin})` : ""}.`
          });
        }
        continue;
      }
      if (site.ambiguous && !site.ignored) {
        dynamicSites++;
        issues.push({
          kind: "dynamic",
          key,
          file: file.path,
          line: site.line,
          message: "No unambiguous translator declaration is visible at this call site, so the namespace cannot be determined statically."
        });
        continue;
      }
      const readsAttributes = site.method === "attrs" || site.method === "raw" || site.method === "has";
      const accept = (candidate) => index.keys.has(candidate) || readsAttributes && index.attributeOnly.has(candidate);
      const candidates = buildKeyCandidates(site.namespace, key);
      const resolveCandidate = (candidate) => {
        if (accept(candidate)) return candidate;
        const dot = candidate.lastIndexOf(".");
        if (dot === -1) return void 0;
        const owner = candidate.slice(0, dot);
        const actualOwner = index.withValue.has(owner) || index.attributeOnly.has(owner) ? owner : withKebabKey(owner);
        const attribute = actualOwner + candidate.slice(dot);
        return index.keys.has(attribute) ? attribute : void 0;
      };
      if (site.method === "attrs" && site.namespaceKnown) {
        const owners = [...new Set(candidates.filter((candidate) => index.withAttributes.has(candidate)))];
        if (owners.length > 0) {
          const seen = /* @__PURE__ */ new Set();
          for (const owner of owners) {
            if (index.withValue.has(owner)) usedKeys.add(owner);
            for (const candidate of index.keys) {
              if (!candidate.startsWith(owner + ".")) continue;
              const attr = candidate.slice(owner.length + 1);
              if (seen.has(attr)) continue;
              seen.add(attr);
              usedKeys.add(candidate);
            }
          }
          continue;
        }
      }
      if (!site.namespaceKnown) {
        const matches = findInAnyNamespace(
          index,
          key,
          site.method === "attrs" ? (candidate) => index.withAttributes.has(candidate) : accept
        );
        if (matches.length > 0) {
          for (const resolved2 of matches) {
            if (index.keys.has(resolved2)) usedKeys.add(resolved2);
            if (site.method === "attrs" || site.method === "raw" && index.attributeOnly.has(resolved2)) {
              for (const candidate of index.keys) {
                if (candidate.startsWith(resolved2 + ".")) usedKeys.add(candidate);
              }
            }
          }
          continue;
        }
      }
      const resolved = site.namespaceKnown ? candidates.map(resolveCandidate).find((candidate) => candidate !== void 0) : findInAnyNamespace(index, key, accept)[0];
      if (resolved) {
        if (index.keys.has(resolved)) usedKeys.add(resolved);
        if (site.method === "attrs" || site.method === "raw" && !index.withValue.has(resolved)) {
          for (const candidate of index.keys) {
            if (candidate.startsWith(`${resolved}.`)) usedKeys.add(candidate);
          }
        }
        if (site.method === "attrs" && !site.ignored && !index.withAttributes.has(resolved)) {
          issues.push({
            kind: "missing-attributes",
            key: resolved,
            file: file.path,
            line: site.line,
            message: `t.attrs("${key}") was called, but "${resolved}" defines no attributes.`
          });
        }
        continue;
      }
      if (site.ignored) continue;
      const attributeOnlyHit = site.namespaceKnown ? buildKeyCandidates(site.namespace, key).find((candidate) => index.attributeOnly.has(candidate)) : findInAnyNamespace(index, key, (candidate) => index.attributeOnly.has(candidate))[0];
      if (attributeOnlyHit !== void 0) {
        issues.push({
          kind: "missing-attributes",
          key: attributeOnlyHit,
          file: file.path,
          line: site.line,
          message: `${site.method ? `t.${site.method}` : "t"}("${key}") resolves to "${attributeOnlyHit}", which defines only attributes and no value, so it cannot be rendered as text.`
        });
        continue;
      }
      if (!site.namespaceKnown) {
        dynamicSites++;
        issues.push({
          kind: "dynamic",
          file: file.path,
          line: site.line,
          message: site.namespaceNote ? `"${key}" is used where the namespace cannot be read: ${site.namespaceNote}` : site.origin ? `"${key}" is rendered by ${site.origin} and matches no catalog key (every namespace was searched), so it cannot be verified.` : `"${key}" is used through a translator this file does not create, so its namespace cannot be verified.`
        });
        continue;
      }
      issues.push({
        kind: "missing",
        key: buildKeyCandidates(site.namespace, key)[0],
        file: file.path,
        line: site.line,
        message: `"${key}" is used in ${file.path} but is missing from ${referenceLocale || "the catalog"}.`
      });
    }
  }
  const visited = new Set(usedKeys);
  const queue = [...usedKeys];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    for (const dependency of index.dependencies.get(queue[cursor]) ?? []) {
      if (visited.has(dependency)) continue;
      visited.add(dependency);
      queue.push(dependency);
      if (index.keys.has(dependency)) usedKeys.add(dependency);
    }
  }
  if (options.reportUnused !== false) {
    for (const key of [...index.keys].sort()) {
      if (usedKeys.has(key) || isIgnored(key, ignore)) continue;
      issues.push({
        kind: "unused",
        key,
        message: `"${key}" is defined in ${referenceLocale || "the catalog"} but never referenced in the scanned sources.`
      });
    }
  }
  return {
    referenceLocale,
    catalogKeys: [...index.keys].sort(),
    usedKeys: [...usedKeys].sort(),
    dynamicSites,
    issues
  };
}
function formatUsageReport(report) {
  const lines = [];
  lines.push(
    `Usage against ${report.referenceLocale || "the catalog"}: ${report.usedKeys.length}/${report.catalogKeys.length} keys used, ${report.dynamicSites} dynamic call site(s).`
  );
  const groups = ["missing", "missing-attributes", "dynamic", "unused"];
  for (const kind of groups) {
    const subset = report.issues.filter((issue) => issue.kind === kind);
    if (subset.length === 0) continue;
    lines.push("");
    lines.push(`${kind} (${subset.length})`);
    for (const issue of subset) {
      const where = issue.file ? ` (${issue.file}${issue.line ? `:${issue.line}` : ""})` : "";
      lines.push(`  ${issue.message}${where}`);
    }
  }
  return lines.join("\n");
}
export {
  IGNORE_MARKER,
  analyzeUsage,
  collectCallSites,
  formatUsageReport
};

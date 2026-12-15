import React from "react";
const VOID_TAGS = /* @__PURE__ */ new Set([
  "br",
  "hr",
  "img",
  "input",
  "wbr"
]);
const REACT_ELEMENT_TOKEN_PREFIX = "\uE000NF_EL_";
const REACT_ELEMENT_TOKEN_SUFFIX = "_\uE001";
function createReactElementToken(key) {
  return `${REACT_ELEMENT_TOKEN_PREFIX}${key}${REACT_ELEMENT_TOKEN_SUFFIX}`;
}
const TOKEN_OR_TAG_PATTERN = "(?:\\u2068)?\\uE000NF_EL_([a-zA-Z0-9_-]+)_\\uE001(?:\\u2069)?|<\\/?([a-zA-Z][a-zA-Z0-9_-]*)\\s*\\/?>";
const STRIP_PATTERN = new RegExp(TOKEN_OR_TAG_PATTERN, "g");
function createRichMarkupContext() {
  const nonce = Array.from(
    globalThis.crypto.getRandomValues(new Uint32Array(4)),
    (word) => word.toString(16).padStart(8, "0")
  ).join("");
  const tags = [];
  const elements = [];
  const prefix = "\uE002NF_" + nonce + "_";
  const suffix = "\uE003";
  const pattern = () => new RegExp(
    "(?:\\u2068)?" + prefix + "E(\\d+)" + suffix + "(?:\\u2069)?|" + prefix + "T(\\d+)" + suffix,
    "g"
  );
  return {
    tags,
    elements,
    pattern,
    markCatalogText(text) {
      return text.replace(/<\/?[a-zA-Z][a-zA-Z0-9_-]*\s*\/?>/g, (tag) => {
        const index = tags.push(tag) - 1;
        return prefix + "T" + index + suffix;
      });
    },
    markElement(element) {
      const index = elements.push(element) - 1;
      return prefix + "E" + index + suffix;
    },
    restore(text) {
      return text.replace(pattern(), (match, element, tag) => tag !== void 0 ? tags[Number(tag)] ?? match : element !== void 0 && elements[Number(element)] !== void 0 ? "" : match);
    },
    plain(text) {
      return text.replace(
        pattern(),
        (match, element, tag) => tag !== void 0 && tags[Number(tag)] !== void 0 || element !== void 0 && elements[Number(element)] !== void 0 ? "" : match
      ).replace(/[\u2068\u2069]/g, "");
    }
  };
}
function interpolationText(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) return value.toString();
  if (typeof value !== "object" || value === null) return void 0;
  try {
    const valueOf = Reflect.get(value, "valueOf");
    if (typeof valueOf !== "function" || valueOf === Object.prototype.valueOf) return void 0;
    const primitive = Reflect.apply(valueOf, value, []);
    return typeof primitive === "string" || typeof primitive === "number" || typeof primitive === "bigint" || typeof primitive === "boolean" ? String(primitive) : void 0;
  } catch {
    return void 0;
  }
}
function stripRichText(text) {
  const hasMarkup = text.includes(REACT_ELEMENT_TOKEN_PREFIX) || text.includes("<");
  const hasIsolates = text.includes("\u2068") || text.includes("\u2069");
  if (!hasMarkup && !hasIsolates) return text;
  return (hasMarkup ? text.replace(STRIP_PATTERN, "") : text).replace(
    /[\u2068\u2069]/g,
    ""
  );
}
function parseRichText(text, values, markup) {
  if (!values) {
    return markup ? markup.restore(text) : text;
  }
  const hasTokens = text.includes(REACT_ELEMENT_TOKEN_PREFIX);
  const hasTags = text.includes("<");
  if (!markup && !hasTokens && !hasTags) {
    return text;
  }
  const hasInteractive = Object.keys(values).some(
    (k) => typeof values[k] === "function" || React.isValidElement(values[k])
  );
  if (!hasInteractive) {
    return markup ? markup.restore(text) : text;
  }
  const root = { children: [] };
  const stack = [root];
  let lastIndex = 0;
  let match;
  const regex = markup ? markup.pattern() : new RegExp(TOKEN_OR_TAG_PATTERN, "g");
  while ((match = regex.exec(text)) !== null) {
    let [fullMatch, elementTokenKey, tagName] = match;
    const matchIndex = match.index;
    if (matchIndex > lastIndex) {
      const textChunk = text.slice(lastIndex, matchIndex);
      stack[stack.length - 1].children.push(textChunk);
    }
    lastIndex = regex.lastIndex;
    if (markup) {
      if (elementTokenKey !== void 0) {
        stack[stack.length - 1].children.push(markup.elements[Number(elementTokenKey)] ?? fullMatch);
        continue;
      }
      const tag = markup.tags[Number(tagName)];
      if (tag === void 0) {
        stack[stack.length - 1].children.push(fullMatch);
        continue;
      }
      fullMatch = tag;
      tagName = /^<\/?([a-zA-Z][a-zA-Z0-9_-]*)/.exec(tag)?.[1] ?? "";
      elementTokenKey = "";
    }
    if (elementTokenKey) {
      if (Object.hasOwn(values, elementTokenKey)) {
        const val = values[elementTokenKey];
        if (React.isValidElement(val)) {
          stack[stack.length - 1].children.push(val);
        } else if (typeof val === "function") {
          stack[stack.length - 1].children.push(val(null));
        } else if (val !== void 0 && val !== null) {
          const textValue = interpolationText(val);
          if (textValue !== void 0) {
            stack[stack.length - 1].children.push(textValue);
          }
        }
      } else {
        stack[stack.length - 1].children.push(fullMatch);
      }
      continue;
    }
    if (tagName) {
      const isClose = fullMatch.startsWith("</");
      const isSelfClosing = fullMatch.endsWith("/>") || VOID_TAGS.has(tagName.toLowerCase());
      if (isSelfClosing && !isClose) {
        if (Object.hasOwn(values, tagName)) {
          const renderFnOrEl = values[tagName];
          if (typeof renderFnOrEl === "function") {
            stack[stack.length - 1].children.push(renderFnOrEl(null));
          } else if (React.isValidElement(renderFnOrEl)) {
            stack[stack.length - 1].children.push(renderFnOrEl);
          } else {
            stack[stack.length - 1].children.push(fullMatch);
          }
        } else {
          stack[stack.length - 1].children.push(fullMatch);
        }
      } else if (isClose) {
        if (stack.length > 1 && stack[stack.length - 1].tag === tagName) {
          const finishedNode = stack.pop();
          const renderFnOrEl = Object.hasOwn(values, tagName) ? values[tagName] : void 0;
          const innerChildren = finishedNode.children.length === 1 ? finishedNode.children[0] : React.createElement(React.Fragment, null, ...finishedNode.children);
          if (typeof renderFnOrEl === "function") {
            stack[stack.length - 1].children.push(renderFnOrEl(innerChildren));
          } else if (React.isValidElement(renderFnOrEl)) {
            stack[stack.length - 1].children.push(
              React.cloneElement(renderFnOrEl, void 0, innerChildren)
            );
          } else {
            stack[stack.length - 1].children.push(
              finishedNode.opening ?? `<${tagName}>`,
              innerChildren,
              fullMatch
            );
          }
        } else {
          stack[stack.length - 1].children.push(fullMatch);
        }
      } else {
        if (Object.hasOwn(values, tagName)) {
          stack.push({ tag: tagName, opening: fullMatch, children: [] });
        } else {
          stack[stack.length - 1].children.push(fullMatch);
        }
      }
    }
  }
  if (lastIndex < text.length) {
    stack[stack.length - 1].children.push(text.slice(lastIndex));
  }
  for (let index = 1; index < stack.length; index++) {
    const unclosed = stack[index];
    root.children.push(unclosed.opening ?? `<${unclosed.tag}>`);
    for (const child of unclosed.children) root.children.push(child);
  }
  if (root.children.length === 0) return "";
  if (root.children.length === 1) return root.children[0];
  return React.createElement(React.Fragment, null, ...root.children);
}
export {
  REACT_ELEMENT_TOKEN_PREFIX,
  REACT_ELEMENT_TOKEN_SUFFIX,
  createReactElementToken,
  createRichMarkupContext,
  parseRichText,
  stripRichText
};

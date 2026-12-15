import React from 'react';
import type { RichTranslationValues } from './types';

interface ASTNode {
  tag?: string;
  opening?: string;
  children: (React.ReactNode | string)[];
}

const VOID_TAGS = new Set([
  'br',
  'hr',
  'img',
  'input',
  'wbr',
]);

export const REACT_ELEMENT_TOKEN_PREFIX = '\uE000NF_EL_';
export const REACT_ELEMENT_TOKEN_SUFFIX = '_\uE001';

export function createReactElementToken(key: string): string {
  return `${REACT_ELEMENT_TOKEN_PREFIX}${key}${REACT_ELEMENT_TOKEN_SUFFIX}`;
}

const TOKEN_OR_TAG_PATTERN =
  '(?:\\u2068)?\\uE000NF_EL_([a-zA-Z0-9_-]+)_\\uE001(?:\\u2069)?|<\\/?([a-zA-Z][a-zA-Z0-9_-]*)\\s*\\/?>';

const STRIP_PATTERN = new RegExp(TOKEN_OR_TAG_PATTERN, 'g');

/**
 * Per-format provenance: only complete tags from catalog text and actual
 * React element arguments become markers. Formatted user strings (including
 * strings returned by functions) are never interpreted as raw markup.
 */
export function createRichMarkupContext() {
  const nonce = Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)),
    (word) => word.toString(16).padStart(8, '0')).join('');
  const tags: string[] = [];
  const elements: React.ReactElement[] = [];
  const prefix = '\uE002NF_' + nonce + '_';
  const suffix = '\uE003';
  const pattern = () => new RegExp(
    '(?:\\u2068)?' + prefix + 'E(\\d+)' + suffix + '(?:\\u2069)?|' +
    prefix + 'T(\\d+)' + suffix, 'g'
  );
  return {
    tags,
    elements,
    pattern,
    markCatalogText(text: string): string {
      return text.replace(/<\/?[a-zA-Z][a-zA-Z0-9_-]*\s*\/?>/g, (tag) => {
        const index = tags.push(tag) - 1;
        return prefix + 'T' + index + suffix;
      });
    },
    markElement(element: React.ReactElement): string {
      const index = elements.push(element) - 1;
      return prefix + 'E' + index + suffix;
    },
    restore(text: string): string {
      return text.replace(pattern(), (match, element: string | undefined, tag: string | undefined) =>
        tag !== undefined ? tags[Number(tag)] ?? match :
          element !== undefined && elements[Number(element)] !== undefined ? '' : match);
    },
    plain(text: string): string {
      return text.replace(pattern(), (match, element: string | undefined, tag: string | undefined) =>
        (tag !== undefined && tags[Number(tag)] !== undefined) ||
        (element !== undefined && elements[Number(element)] !== undefined) ? '' : match
      ).replace(/[\u2068\u2069]/g, '');
    },
  };
}

export type RichMarkupContext = ReturnType<typeof createRichMarkupContext>;

function interpolationText(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }
  if (value instanceof Date) return value.toString();
  if (typeof value !== 'object' || value === null) return undefined;

  try {
    const valueOf: unknown = Reflect.get(value, 'valueOf');
    if (typeof valueOf !== 'function' || valueOf === Object.prototype.valueOf) return undefined;
    const primitive: unknown = Reflect.apply(valueOf, value, []);
    return typeof primitive === 'string' ||
      typeof primitive === 'number' ||
      typeof primitive === 'bigint' ||
      typeof primitive === 'boolean'
      ? String(primitive)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Removes rich-text markers (React element tokens and `<tag>` markup) from a
 * formatted message, leaving readable plain text. Bidi isolation marks are
 * removed too: the result is meant for attributes, not for HTML text nodes.
 */
export function stripRichText(text: string): string {
  const hasMarkup = text.includes(REACT_ELEMENT_TOKEN_PREFIX) || text.includes('<');
  const hasIsolates = text.includes('\u2068') || text.includes('\u2069');
  if (!hasMarkup && !hasIsolates) return text;
  // A message without markup still carries bidi isolation marks around its
  // placeables, and this text is bound for HTML attributes — so the marks have
  // to go on every path, not only when markup was present.
  return (hasMarkup ? text.replace(STRIP_PATTERN, '') : text).replace(
    /[\u2068\u2069]/g,
    ''
  );
}


/**
 * Parses a formatted string containing markup tags (e.g. `<link>text</link>`, `<br/>`, `<br>`)
 * and embedded React element tokens, mapping them to React elements or tag render functions in `values`.
 */
export function parseRichText(
  text: string,
  values?: RichTranslationValues,
  markup?: RichMarkupContext
): React.ReactNode {
  if (!values) {
    return markup ? markup.restore(text) : text;
  }

  const hasTokens = text.includes(REACT_ELEMENT_TOKEN_PREFIX);
  const hasTags = text.includes('<');

  if (!markup && !hasTokens && !hasTags) {
    return text;
  }

  const hasInteractive = Object.keys(values).some(
    (k) => typeof values[k] === 'function' || React.isValidElement(values[k])
  );
  if (!hasInteractive) {
    return markup ? markup.restore(text) : text;
  }

  const root: ASTNode = { children: [] };
  const stack: ASTNode[] = [root];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const regex = markup ? markup.pattern() : new RegExp(TOKEN_OR_TAG_PATTERN, 'g');

  while ((match = regex.exec(text)) !== null) {
    let [fullMatch, elementTokenKey, tagName] = match;
    const matchIndex = match.index;

    // Push preceding text chunk
    if (matchIndex > lastIndex) {
      const textChunk = text.slice(lastIndex, matchIndex);
      stack[stack.length - 1].children.push(textChunk);
    }
    lastIndex = regex.lastIndex;

    if (markup) {
      if (elementTokenKey !== undefined) {
        stack[stack.length - 1].children.push(markup.elements[Number(elementTokenKey)] ?? fullMatch);
        continue;
      }
      const tag = markup.tags[Number(tagName)];
      if (tag === undefined) {
        stack[stack.length - 1].children.push(fullMatch);
        continue;
      }
      fullMatch = tag;
      tagName = /^<\/?([a-zA-Z][a-zA-Z0-9_-]*)/.exec(tag)?.[1] ?? '';
      elementTokenKey = '';
    }

    // Case 1: Interpolated React element variable token
    if (elementTokenKey) {
      if (Object.hasOwn(values, elementTokenKey)) {
        const val = values[elementTokenKey];
        if (React.isValidElement(val)) {
          stack[stack.length - 1].children.push(val);
        } else if (typeof val === 'function') {
          stack[stack.length - 1].children.push(val(null));
        } else if (val !== undefined && val !== null) {
          const textValue = interpolationText(val);
          if (textValue !== undefined) {
            stack[stack.length - 1].children.push(textValue);
          }
        }
      } else {
        stack[stack.length - 1].children.push(fullMatch);
      }
      continue;
    }

    // Case 2: XML / HTML markup tag
    if (tagName) {
      const isClose = fullMatch.startsWith('</');
      const isSelfClosing =
        fullMatch.endsWith('/>') || VOID_TAGS.has(tagName.toLowerCase());

      if (isSelfClosing && !isClose) {
        if (Object.hasOwn(values, tagName)) {
          const renderFnOrEl = values[tagName];
          if (typeof renderFnOrEl === 'function') {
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
          const finishedNode = stack.pop()!;
          const renderFnOrEl = Object.hasOwn(values, tagName)
            ? values[tagName]
            : undefined;
          const innerChildren =
            finishedNode.children.length === 1
              ? finishedNode.children[0]
              : React.createElement(React.Fragment, null, ...finishedNode.children);

          if (typeof renderFnOrEl === 'function') {
            stack[stack.length - 1].children.push(renderFnOrEl(innerChildren));
          } else if (React.isValidElement(renderFnOrEl)) {
            stack[stack.length - 1].children.push(
              React.cloneElement(renderFnOrEl, undefined, innerChildren)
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
        // Open tag
        if (Object.hasOwn(values, tagName)) {
          stack.push({ tag: tagName, opening: fullMatch, children: [] });
        } else {
          stack[stack.length - 1].children.push(fullMatch);
        }
      }
    }
  }

  // Push trailing text
  if (lastIndex < text.length) {
    stack[stack.length - 1].children.push(text.slice(lastIndex));
  }

  // Unclosed frames form a single chain: their openings and already
  // collected children appear in stack order. Flatten once instead of
  // repeatedly copying every descendant into its parent.
  for (let index = 1; index < stack.length; index++) {
    const unclosed = stack[index];
    root.children.push(unclosed.opening ?? `<${unclosed.tag}>`);
    for (const child of unclosed.children) root.children.push(child);
  }

  if (root.children.length === 0) return '';
  if (root.children.length === 1) return root.children[0];
  return React.createElement(React.Fragment, null, ...root.children);
}

import React from 'react';
import type { RichTranslationValues } from './types';

interface ASTNode {
  tag?: string;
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
  values?: RichTranslationValues
): React.ReactNode {
  if (!values) {
    return text;
  }

  const hasTokens = text.includes(REACT_ELEMENT_TOKEN_PREFIX);
  const hasTags = text.includes('<');

  if (!hasTokens && !hasTags) {
    return text;
  }

  const hasInteractive = Object.keys(values).some(
    (k) => typeof values[k] === 'function' || React.isValidElement(values[k])
  );
  if (!hasInteractive) {
    return text;
  }

  const root: ASTNode = { children: [] };
  const stack: ASTNode[] = [root];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const regex = new RegExp(TOKEN_OR_TAG_PATTERN, 'g');

  while ((match = regex.exec(text)) !== null) {
    const [fullMatch, elementTokenKey, tagName] = match;
    const matchIndex = match.index;

    // Push preceding text chunk
    if (matchIndex > lastIndex) {
      const textChunk = text.slice(lastIndex, matchIndex);
      stack[stack.length - 1].children.push(textChunk);
    }
    lastIndex = regex.lastIndex;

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
              `<${tagName}>`,
              innerChildren,
              `</${tagName}>`
            );
          }
        } else {
          stack[stack.length - 1].children.push(fullMatch);
        }
      } else {
        // Open tag
        if (Object.hasOwn(values, tagName)) {
          stack.push({ tag: tagName, children: [] });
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

  // Unclosed tags
  while (stack.length > 1) {
    const unclosed = stack.pop()!;
    stack[stack.length - 1].children.push(
      `<${unclosed.tag}>`,
      ...unclosed.children
    );
  }

  if (root.children.length === 0) return '';
  if (root.children.length === 1) return root.children[0];
  return React.createElement(React.Fragment, null, ...root.children);
}

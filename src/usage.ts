import { effectiveMessages, parseFtlSources } from './ftl-parse';
import { buildKeyCandidates, withKebabKey } from './utils';
import { Visitor, type MessageReference, type TermReference, type Pattern } from '@fluent/syntax';
import { toFluentSource, type MessageSource } from './catalog';

/**
 * Usage analysis: the inverse of message extraction.
 *
 * `next-intl extract` scans source code because there the code is the source of
 * truth and the JSON catalog is a hand-maintained shadow. next-fluent inverts
 * that: the catalog is the source of truth and `typegen` derives types from it,
 * so `t('unknown')` is already a compile error.
 *
 * What static types cannot tell you is the other direction — which catalog
 * messages nobody renders any more, and which call sites are too dynamic to
 * verify. This module answers exactly that, and never writes to a catalog.
 */

export type UsageIssueKind = 'unused' | 'missing' | 'dynamic' | 'missing-attributes';

export interface UsageIssue {
  kind: UsageIssueKind;
  /** Catalog key the issue is about, when there is one. */
  key?: string;
  /** Source file the issue was found in, for call-site issues. */
  file?: string;
  line?: number;
  message: string;
}

export interface UsageReport {
  referenceLocale: string;
  catalogKeys: string[];
  usedKeys: string[];
  /** Call sites whose key could not be resolved statically. */
  dynamicSites: number;
  issues: UsageIssue[];
}

export interface AnalyzeUsageOptions {
  /** Locale whose key set defines the catalog. Defaults to the first key. */
  referenceLocale?: string;
  /** Report catalog keys that no call site references. Defaults to `true`. */
  reportUnused?: boolean;
  /** Key prefixes exempt from the `unused` report (e.g. dynamically built namespaces). */
  ignore?: readonly string[];
}

/** One source file to scan. */
export interface SourceFile {
  path: string;
  content: string;
}

// Every method of `Translations` that takes a key. `raw` used to be missing,
// so `t.raw('key')` was invisible to the analyzer and its key was reported as
// unused — a false positive that fails `--strict-usage`.
const CALL_METHODS = ['raw', 'rich', 'attrs', 'plain', 'has'] as const;
type CallMethod = (typeof CALL_METHODS)[number];

/** Translator factories whose result is called with a message key. */
const FACTORIES = ['useTranslations', 'getTranslations', 'createTranslator'];

/** Comment marker exempting a call site from the usage report. */
export const IGNORE_MARKER = 'next-fluent-ignore';

interface CallSite {
  method: CallMethod | undefined;
  /** Raw source of the first argument. */
  argument: string;
  line: number;
}

/** A call site plus everything the analyzer learned about it while scanning. */
export interface CollectedSite extends CallSite {
  namespace?: string;
  namespaceKnown: boolean;
  ambiguous: boolean;
  /** Where a non-`t(…)` site came from, e.g. `<FormattedMessage>`. */
  origin?: string;
  /** Why a namespace the file *does* bind could not be determined. */
  namespaceNote?: string;
  ignored: boolean;
}

/**
 * Reads a call's argument list as source text, one entry per argument.
 *
 * Comments are dropped from the returned text. A block comment between a
 * literal key and the next comma is ordinary code, and keeping the comment in
 * the argument made it unreadable: the key was then reported as `dynamic` *and*
 * as unused — exactly the two false verdicts this analyzer exists to avoid.
 * Quotes, brackets and template literals are tracked, so a comma inside any of
 * them does not split an argument (which matters when a call's *later*
 * arguments are read, e.g. `createTranslator(bundle, { namespace: 'ns' })`).
 *
 * Returns `undefined` when the call is never closed.
 */
function readArgumentList(
  code: string,
  openParen: number,
  lexicalMask: string
): string[] | undefined {
  const args: string[] = [];
  let start = openParen + 1;
  let depth = 1;

  // Strings, comments and regex literals are blanked in the shared mask.
  // Template interpolation delimiters remain visible for correct balancing.
  for (let index = openParen + 1; index < lexicalMask.length; index++) {
    const ch = lexicalMask[index];
    if (ch === '(' || ch === '{' || ch === '[') {
      depth++;
      continue;
    }
    if (ch === ')' || ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) {
        args.push(stripComments(code.slice(start, index)).trim());
        return args;
      }
      continue;
    }
    if (ch === ',' && depth === 1) {
      args.push(stripComments(code.slice(start, index)).trim());
      start = index + 1;
    }
  }
  return undefined;
}

/** Unwraps a plain string literal (single, double or static template). */
/**
 * Index just past the string literal that starts at `start`, or `-1`.
 *
 * A template literal with an interpolation is not a static string and ends the
 * scan as well: its value is only known at runtime.
 */
function scanStringLiteral(text: string, start: number): number {
  const quote = text[start];
  if (quote !== '"' && quote !== "'" && quote !== '`') return -1;
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === quote) return i + 1;
    if (quote === '`' && ch === '$' && text[i + 1] === '{') return -1;
  }
  return -1;
}

/**
 * Decodes the JavaScript string escapes that affect a literal's runtime value.
 * Unsupported or legacy escapes stay dynamic rather than being guessed.
 */
function decodeStringLiteral(literal: string): string | undefined {
  const templateQuote = String.fromCharCode(96);
  const quote = literal[0];
  if (quote !== '"' && quote !== "'" && quote !== templateQuote) return undefined;
  const raw = literal.slice(1, -1);
  let value = '';

  for (let index = 0; index < raw.length; index++) {
    const current = raw[index];
    if (current !== '\\') {
      if (quote !== templateQuote && (current === '\n' || current === '\r')) return undefined;
      if (quote === templateQuote && current === '\r') {
        if (raw[index + 1] === '\n') index++;
        value += '\n';
      } else {
        value += current;
      }
      continue;
    }

    const escaped = raw[++index];
    if (escaped === undefined) return undefined;
    switch (escaped) {
      case 'b': value += '\b'; break;
      case 'f': value += '\f'; break;
      case 'n': value += '\n'; break;
      case 'r': value += '\r'; break;
      case 't': value += '\t'; break;
      case 'v': value += '\v'; break;
      case '0':
        if (/[0-9]/.test(raw[index + 1] ?? '')) return undefined;
        value += '\0';
        break;
      case '\n':
        break;
      case '\r':
        if (raw[index + 1] === '\n') index++;
        break;
      case 'x': {
        const digits = raw.slice(index + 1, index + 3);
        if (!/^[\da-fA-F]{2}$/.test(digits)) return undefined;
        value += String.fromCharCode(parseInt(digits, 16));
        index += 2;
        break;
      }
      case 'u': {
        if (raw[index + 1] === '{') {
          const close = raw.indexOf('}', index + 2);
          if (close === -1) return undefined;
          const digits = raw.slice(index + 2, close);
          if (!/^[\da-fA-F]{1,6}$/.test(digits)) return undefined;
          const codePoint = parseInt(digits, 16);
          if (codePoint > 0x10ffff) return undefined;
          value += String.fromCodePoint(codePoint);
          index = close;
        } else {
          const digits = raw.slice(index + 1, index + 5);
          if (!/^[\da-fA-F]{4}$/.test(digits)) return undefined;
          value += String.fromCharCode(parseInt(digits, 16));
          index += 4;
        }
        break;
      }
      case '\\':
      case "'":
      case '"':
      case '/':
      case '$':
        value += escaped;
        break;
      default:
        if (escaped === templateQuote) {
          value += escaped;
          break;
        }
        return undefined;
    }
  }

  return value;
}

/**
 * The key a call site passes, when the argument really is a string literal.
 * Only complete type-only suffixes are accepted; complex type syntax remains
 * dynamic so runtime expressions are never mistaken for a literal key.
 */
const SIMPLE_TYPE_REFERENCE = String.raw`[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*`;
const TYPE_ONLY_SUFFIX = new RegExp(
  `^(?:as\\s+(?:const(?:\\s+satisfies\\s+${SIMPLE_TYPE_REFERENCE})?|${SIMPLE_TYPE_REFERENCE})|satisfies\\s+${SIMPLE_TYPE_REFERENCE})$`
);

function staticString(argument: string): string | undefined {
  const text = argument.trim();
  const end = scanStringLiteral(text, 0);
  if (end === -1) return undefined;
  const rest = text.slice(end).trim();
  // Only accept complete type-only suffixes. A broad "as/satisfies ..." match
  // also swallowed runtime expressions such as `('key' as string) + suffix`.
  if (rest !== '' && rest !== '!' && !TYPE_ONLY_SUFFIX.test(rest)) return undefined;
  return decodeStringLiteral(text.slice(0, end));
}
/** `namespace: 'x'` inside an options object. */
/** The argument index a factory's namespace may start at. */
const NAMESPACE_ARGUMENT: Record<string, number> = {
  useTranslations: 0,
  getTranslations: 0,
  // `createTranslator(bundle, namespaceOrFallbackOrOpts?, maybeNamespace?)`: the
  // bundle always comes first, and the namespace may be the second argument, a
  // `namespace` property in it, or — when that argument is a fallback bundle —
  // the third one.
  createTranslator: 1,
};

/** An argument that is an object literal — the argument reader balances braces. */
const OBJECT_LITERAL = /^\{[\s\S]*\}$/;

function stripComments(source: string): string {
  let result = '';
  for (let index = 0; index < source.length;) {
    const ch = source[index];
    if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) {
      const end = scanStringLiteral(source, index);
      if (end === -1) return source;
      result += source.slice(index, end);
      index = end;
      continue;
    }
    if (ch === '/' && source[index + 1] === '/') {
      index += 2;
      while (index < source.length && source[index] !== '\n' && source[index] !== '\r') index++;
      result += ' ';
      continue;
    }
    if (ch === '/' && source[index + 1] === '*') {
      const end = source.indexOf('*/', index + 2);
      if (end === -1) return source;
      result += ' ';
      index = end + 2;
      continue;
    }
    result += ch;
    index++;
  }
  return result;
}

function containsTemplateLiteral(source: string): boolean {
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

function readObjectNamespace(text: string): {
  namespace?: string;
  found: boolean;
  unreadable: boolean;
  hasLocales: boolean;
} {
  const uncommented = stripComments(text);
  if (containsTemplateLiteral(uncommented)) return { found: false, unreadable: true, hasLocales: false };

  const masked = maskNonCode(uncommented);
  let hasLocales = false;
  const properties: Array<[number, number]> = [];
  const stack: string[] = [];
  let start = 1;
  for (let index = 1; index < uncommented.length - 1; index++) {
    const ch = masked[index];
    if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '(') stack.push(')');
    else if (ch === '}' || ch === ']' || ch === ')') {
      if (stack.pop() !== ch) return { found: false, unreadable: true, hasLocales };
    } else if (ch === ',' && stack.length === 0) {
      properties.push([start, index]);
      start = index + 1;
    }
  }
  if (stack.length !== 0) return { found: false, unreadable: true, hasLocales };
  properties.push([start, uncommented.length - 1]);

  let namespace: string | undefined;
  let found = false;
  let unreadable = false;
  for (const [from, to] of properties) {
    const raw = uncommented.slice(from, to).trim();
    if (!raw) continue;
    if (/^\s*\.\.\./.test(masked.slice(from, to))) {
      unreadable = true;
      continue;
    }

    const nested: string[] = [];
    let colon = -1;
    for (let index = from; index < to; index++) {
      const ch = masked[index];
      if (ch === '{') nested.push('}');
      else if (ch === '[') nested.push(']');
      else if (ch === '(') nested.push(')');
      else if (ch === '}' || ch === ']' || ch === ')') {
        if (nested.pop() !== ch) {
          unreadable = true;
          break;
        }
      } else if (ch === ':' && nested.length === 0) {
        colon = index;
        break;
      }
    }
    if (unreadable) break;

    if (colon === -1) {
      if (raw === 'locales' || /^locales\s*\(/.test(raw) || /^(?:get|set)\s+locales\b/.test(raw)) hasLocales = true;
      if (
        raw === 'namespace' ||
        /^namespace\s*\(/.test(raw) ||
        /^(?:get|set)\s+namespace\b/.test(raw) ||
        raw.startsWith('[')
      ) unreadable = true;
      continue;
    }

    const keyText = uncommented.slice(from, colon).trim();
    const valueText = uncommented.slice(colon + 1, to).trim();
    let key: string | undefined;
    if (keyText === 'namespace') key = 'namespace';
    else if (keyText === 'locales') key = 'locales';
    else if (keyText.startsWith('[') && keyText.endsWith(']')) {
      key = staticString(keyText.slice(1, -1).trim());
      if (key === undefined) {
        unreadable = true;
        continue;
      }
    } else key = staticString(keyText);

    if (key === 'locales') hasLocales = true;
    if (key === 'namespace') {
      const value = staticString(valueText);
      if (value === undefined) unreadable = true;
      else {
        found = true;
        namespace = value || undefined;
      }
    }
  }

  return unreadable
    ? { found: false, unreadable: true, hasLocales }
    : { namespace, found, unreadable: false, hasLocales };
}

/**
 * The namespace a translator factory was called with, and whether it could be
 * read at all.
 *
 * Which argument carries it depends on the factory (see `NAMESPACE_ARGUMENT`):
 * `useTranslations('checkout')` passes it first, `createTranslator(bundle,
 * 'checkout')` and `createTranslator(bundle, { namespace: 'checkout' })` after
 * the bundle. Reading only the first argument made every `createTranslator`
 * binding look global — a correctly namespaced `t('total')` was reported as a
 * missing key and failed the command.
 *
 * Three outcomes, not two:
 *
 * - a literal namespace — the keys are verified against it;
 * - nothing that could carry a namespace — `useTranslations()`,
 *   `createTranslator(bundle)`, `createTranslator(bundle, { fallbackBundles })`
 *   — a *global* translator, verifiable as such, so an unknown key under it is
 *   reported as missing, which is correct;
 * - an argument that exists but cannot be read (`useTranslations(NS.checkout)`,
 *   `createTranslator(bundle, {...opts})`) — the keys cannot be verified against
 *   one namespace, so they are matched against every namespace and an unmatched
 *   one is reported as unverifiable rather than missing.
 */
function factoryNamespace(name: string, args: readonly string[]): { namespace?: string; known: boolean } {
  const readNamespaceArgument = (argument: string | undefined) => {
    const text = argument?.trim() ?? '';
    if (text === '' || text === 'null' || text === 'undefined') return { known: true };
    const value = staticString(text);
    return value === undefined
      ? { known: false }
      : { namespace: value || undefined, known: true };
  };

  // createTranslator has an overload-sensitive precedence:
  // - a string second argument wins over maybeNamespace;
  // - an options object's namespace wins when present;
  // - otherwise maybeNamespace is used;
  // - an unreadable second argument may override either, so the result is dynamic.
  if (name === 'createTranslator') {
    const second = args[1]?.trim() ?? '';
    const maybeNamespace = args[2];
    if (second === '' || second === 'null' || second === 'undefined') {
      return readNamespaceArgument(maybeNamespace);
    }

    const secondValue = staticString(second);
    if (secondValue !== undefined) {
      return { namespace: secondValue || undefined, known: true };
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

  let namespace: string | undefined;
  let literal = false;
  let unreadable = false;

  for (const arg of args.slice(NAMESPACE_ARGUMENT[name] ?? 0)) {
    const text = arg.trim();
    // An explicit "no options" value is the same as passing none.
    if (text === '' || text === 'null' || text === 'undefined') continue;

    const value = staticString(text);
    if (value !== undefined) {
      literal = true;
      namespace = value || undefined;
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

  return literal || !unreadable ? { namespace, known: true } : { namespace: undefined, known: false };
}

/**
 * Lines exempt from reporting.
 *
 * `// next-fluent-ignore` covers its own line and the line below it, so it can
 * sit either above a call or at its end. Ignoring a call site suppresses its
 * `missing`/`dynamic` issues while still counting a resolvable key as used.
 */
function ignoredLines(content: string): Set<number> {
  const ignored = new Set<number>();
  const lines = maskNonCode(content, { commentsOnly: true }).split('\n');
  lines.forEach((line, index) => {
    if (!line.includes(IGNORE_MARKER)) return;
    ignored.add(index + 1);
    ignored.add(index + 2);
  });
  return ignored;
}

/** Index just past the string/template literal that starts at `start`. */
function skipLiteral(source: string, start: number): number {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (quote === '`' && ch === '$' && source[i + 1] === '{') {
      // Interpolation: skip to the matching brace, honouring nested literals.
      let depth = 1;
      i += 2;
      while (i < source.length && depth > 0) {
        const inner = source[i];
        if (inner === '{') depth++;
        else if (inner === '}') depth--;
        else if (inner === '"' || inner === "'" || inner === '`') {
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

/** Index just past the regex literal starting at `start`, or `start` if it is not one. */
function skipRegex(source: string, start: number): number {
  let i = start + 1;
  let inClass = false;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '\n') return start;
    if (ch === '[') inClass = true;
    else if (ch === ']') inClass = false;
    else if (ch === '/' && !inClass) {
      i++;
      while (i < source.length && /[a-z]/.test(source[i])) i++;
      return i;
    }
    i++;
  }
  return start;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void',
  'case', 'do', 'else', 'yield', 'await', 'throw',
]);
const CONTROL_PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

/** Whether an opening parenthesis belongs to a control-statement condition. */
function isControlParenOpening(source: string, index: number): boolean {
  let cursor = index;
  while (cursor > 0 && /\s/.test(source[cursor - 1])) cursor--;
  while (cursor >= 2 && source.slice(cursor - 2, cursor) === '*/') {
    const commentStart = source.lastIndexOf('/*', cursor - 2);
    if (commentStart === -1) return false;
    cursor = commentStart;
    while (cursor > 0 && /\s/.test(source[cursor - 1])) cursor--;
  }
  const end = cursor;
  while (cursor > 0 && /[A-Za-z0-9_$]/.test(source[cursor - 1])) cursor--;
  const keyword = source.slice(cursor, end);
  if (!CONTROL_PAREN_KEYWORDS.has(keyword)) return false;
  return source[cursor - 1] !== '.' && source[cursor - 1] !== '#';
}

/** Whether a `/` at this point starts a regex rather than a division. */
function regexAllowed(
  source: string,
  index: number,
  lastSignificant: string,
  lastClosedParenWasControl: boolean
): boolean {
  if (lastSignificant === '') return true;
  if (lastSignificant === ')') return lastClosedParenWasControl;
  if (lastSignificant === '+' || lastSignificant === '-') {
    let end = index;
    while (end > 0 && /\s/.test(source[end - 1])) end--;
    if (source[end - 1] === lastSignificant && source[end - 2] === lastSignificant) return false;
  }
  if (/[A-Za-z0-9_$\])]/.test(lastSignificant)) {
    // Could be `x / y`, or `return /re/`. Look at the preceding word.
    let end = index;
    while (end > 0 && /\s/.test(source[end - 1])) end--;
    let wordEnd = end;
    while (wordEnd > 0 && /[A-Za-z_$]/.test(source[wordEnd - 1])) wordEnd--;
    const word = source.slice(wordEnd, end);
    return word !== '' && REGEX_PRECEDING_KEYWORDS.has(word);
  }
  return true;
}

/**
 * Blanks out everything that is not executable code — comments, string and
 * template literals, regex literals — replacing each character with a space.
 *
 * Length and line breaks are preserved, so indices and line numbers computed on
 * the masked copy still point at the same place in the original. Without this,
 * a commented-out `t('key')` or the text of a string counts as a call site.
 *
 * Template literals are handled with a stack: their literal text is blanked,
 * but the code inside `${…}` stays visible, because that is where real call
 * sites live.
 */
function maskNonCode(
  source: string,
  options: { commentsOnly?: boolean; preserveTemplateDelimiters?: boolean } = {}
): string {
  const commentsOnly = options.commentsOnly ?? false;
  const preserveTemplateDelimiters = options.preserveTemplateDelimiters ?? false;
  const out = source.split('');
  const blank = (from: number, to: number): void => {
    for (let i = from; i < to && i < out.length; i++) {
      if (out[i] !== '\n') out[i] = ' ';
    }
  };

  /** `'template'` inside template text, a number inside a `${…}` expression. */
  const stack: ('template' | number)[] = [];
  const parenStack: boolean[] = [];

  let i = 0;
  let lastSignificant = '';
  let lastClosedParenWasControl = false;
  while (i < source.length) {
    const ch = source[i];
    const top = stack[stack.length - 1];

    if (top === 'template') {
      if (ch === '\\') {
        out[i] = ' ';
        // A backslash followed by a line break is a line continuation: the new
        // line has to survive, or every later line number in the file is off
        // by one (`blank` above preserves them for the same reason).
        if (source[i + 1] !== '\n') out[i + 1] = ' ';
        i += 2;
        continue;
      }
      if (ch === '`') {
        out[i] = ' ';
        stack.pop();
        lastSignificant = ')';
        lastClosedParenWasControl = false;
        i++;
        continue;
      }
      if (ch === '$' && source[i + 1] === '{') {
        if (!preserveTemplateDelimiters) {
          out[i] = ' ';
          out[i + 1] = ' ';
        }
        stack.push(1);
        lastSignificant = '{';
        lastClosedParenWasControl = false;
        i += 2;
        continue;
      }
      if (ch !== '\n') out[i] = ' ';
      i++;
      continue;
    }

    if (typeof top === 'number') {
      if (ch === '{') {
        stack[stack.length - 1] = top + 1;
        lastSignificant = ch;
        i++;
        continue;
      }
      if (ch === '}') {
        if (top === 1) {
          stack.pop();
          if (!preserveTemplateDelimiters) out[i] = ' ';
          lastSignificant = '}';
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

    if (ch === '/' && source[i + 1] === '/') {
      const end = source.indexOf('\n', i);
      if (!commentsOnly) blank(i, end === -1 ? source.length : end);
      i = end === -1 ? source.length : end;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      const end = close === -1 ? source.length : close + 2;
      if (!commentsOnly) blank(i, end);
      i = end;
      continue;
    }
    if (ch === '`') {
      out[i] = ' ';
      stack.push('template');
      lastClosedParenWasControl = false;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = skipLiteral(source, i);
      blank(i, end);
      i = end;
      lastSignificant = ')';
      lastClosedParenWasControl = false;
      continue;
    }
    if (ch === '/' && regexAllowed(source, i, lastSignificant, lastClosedParenWasControl)) {
      const end = skipRegex(source, i);
      if (end > i) {
        blank(i, end);
        i = end;
        lastSignificant = ')';
        lastClosedParenWasControl = false;
        continue;
      }
    }
    if (ch === '(') {
      parenStack.push(isControlParenOpening(source, i));
      lastClosedParenWasControl = false;
      if (commentsOnly) blank(i, i + 1);
      lastSignificant = ch;
      i++;
      continue;
    }
    if (ch === ')') {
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
  return out.join('');
}

/**
 * Resolves line numbers for a strictly increasing sequence of indices.
 *
 * Counting from the start for every call site made analysis quadratic — 20 000
 * call sites took ~8 s. Walking forward once keeps it linear.
 */
function createLineCounter(masked: string): (index: number) => number {
  let scanned = 0;
  let line = 1;
  return (index: number) => {
    for (let i = scanned; i < index; i++) {
      if (masked[i] === '\n') line++;
    }
    scanned = Math.max(scanned, index);
    return line;
  };
}

/**
 * The `<FormattedMessage>` component: a message the JSX renders, not a `t()`
 * call.
 *
 * It is the documented way to render a message from a component, and its `id`
 * is a literal key like any other — but nothing looked at JSX, so a message used
 * *only* through `<FormattedMessage id="…" />` was reported as unused, and
 * `--strict-usage` failed a correct project. A non-literal `id` is reported like
 * any other unresolvable call site, so the key gets an explanation instead of a
 * silent verdict.
 *
 * The id is matched against every namespace, the way a translator this file does
 * not create is: the component resolves its translator globally, so a short
 * namespaced key is a runtime bug, but `<FormattedMessage fallback>` makes a key
 * that resolves nowhere a legitimate pattern and a `missing` verdict would be
 * wrong for it.
 */
const JSX_COMPONENT = /<FormattedMessage(?![A-Za-z0-9_$])/g;
const JSX_ORIGIN = '<FormattedMessage>';

/**
 * The raw `id` attribute of the JSX tag starting at `tagStart`, or `undefined`
 * when the tag has none.
 *
 * Attribute *names* are read from the masked copy (string literals there are
 * blank, so `data-id="…"` cannot pose as `id="…"`), the value from the original
 * text, because the masked copy no longer holds the key.
 */
function jsxIdArgument(content: string, masked: string, tagStart: number): string | undefined {
  let argument: string | undefined;
  let depth = 0;
  const attribute = /id\s*=/y;
  const spread = /\{\s*\.\.\./y;
  for (let i = tagStart + '<FormattedMessage'.length; i < masked.length; i++) {
    const ch = masked[i];
    if (depth === 0 && ch === '>') return argument;
    if (ch === '{') {
      // A later spread can overwrite a preceding explicit id; a later
      // explicit id can in turn overwrite the spread.
      spread.lastIndex = i;
      if (depth === 0 && spread.test(masked)) {
        if (argument !== undefined) argument = '...props';
      }
      depth++;
      continue;
    }
    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth !== 0 || !/\s/.test(masked[i - 1])) continue;
    attribute.lastIndex = i;
    if (!attribute.exec(masked)) continue;

    let valueStart = attribute.lastIndex;
    while (valueStart < content.length && /\s/.test(content[valueStart])) valueStart++;
    const first = content[valueStart];
    if (first === '{') {
      let braces = 1;
      let end = valueStart + 1;
      for (; end < masked.length; end++) {
        if (masked[end] === '{') braces++;
        else if (masked[end] === '}' && --braces === 0) break;
      }
      if (braces !== 0) return undefined;
      argument = stripComments(content.slice(valueStart + 1, end)).trim();
      i = end;
    } else if (first === '"' || first === "'") {
      // JSX attribute text is not a JavaScript string literal: backslashes
      // are literal characters. Entity decoding is deliberately conservative.
      const end = content.indexOf(first, valueStart + 1);
      if (end === -1) return undefined;
      const raw = content.slice(valueStart + 1, end);
      argument = /&(?:#\d+|#x[\da-f]+|[a-z][\w]*);/i.test(raw)
        ? 'JSX entity expression'
        : JSON.stringify(raw);
      i = end;
    } else {
      argument = /^[^\s/>]+/.exec(content.slice(valueStart))?.[0];
      i = valueStart + (argument?.length ?? 0) - 1;
    }
  }
  return undefined;
}

interface UsageBinding {
  index: number;
  namespace?: string;
  known: boolean;
  translator: boolean;
  immutable: boolean;
  /** A function parameter may receive a translator from a caller. */
  parameter?: boolean;
  /** A mutable translator binding was overwritten by a non-translator value. */
  invalidated?: boolean;
}

interface UsageScope {
  parent?: UsageScope;
  bindings: Map<string, UsageBinding[]>;
}

/** Index enclosing brace scopes on the masked source, not a full JS/TS AST. */
function indexUsageScopes(masked: string): (index: number) => UsageScope {
  const scopes: UsageScope[] = [{ bindings: new Map() }];
  const ids = new Int32Array(masked.length + 1);
  let current = 0;
  const parents: number[] = [];
  for (let index = 0; index < masked.length; index++) {
    ids[index] = current;
    if (masked[index] === '{') {
      parents.push(current);
      scopes.push({ parent: scopes[current], bindings: new Map() });
      current = scopes.length - 1;
    } else if (masked[index] === '}') {
      current = parents.pop() ?? 0;
    }
  }
  ids[masked.length] = current;
  return (index) => scopes[ids[index]];
}

function addUsageBinding(scope: UsageScope, name: string, binding: UsageBinding): UsageBinding[] {
  const entries = scope.bindings.get(name) ?? [];
  entries.push(binding);
  scope.bindings.set(name, entries);
  return entries;
}

/** Find the nearest declaration without borrowing one from a sibling scope. */
function visibleUsageBinding(
  scope: UsageScope,
  name: string,
  index: number
): { binding?: UsageBinding; beforeDeclaration: boolean; scope?: UsageScope } {
  for (let current: UsageScope | undefined = scope; current; current = current.parent) {
    const entries = current.bindings.get(name);
    if (!entries) continue;
    // A later lexical declaration shadows outer names too; do not guess.
    let low = 0;
    let high = entries.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (entries[middle].index < index) low = middle + 1;
      else high = middle;
    }
    if (low > 0) return { binding: entries[low - 1], beforeDeclaration: false, scope: current };
    // Preserve the established forward-reference behavior for a single
    // translator in this scope (for example a helper invoked after setup).
    // Never use a declaration from a sibling scope to infer its namespace.
    return {
      binding: entries[0],
      beforeDeclaration: entries.length !== 1 || !entries[0].translator,
      scope: current,
    };
  }
  return { beforeDeclaration: false };
}

/** Recognize a simple alias only at a statement boundary, not a member,
 * call, conditional or other expression which starts with an identifier. */
function isAliasEnd(content: string, masked: string, end: number): boolean {
  let next = end;
  while (next < masked.length && /\s/.test(masked[next])) next++;
  if (next === masked.length || masked[next] === ';' || masked[next] === '}') return true;
  return /[\r\n]/.test(content.slice(end, next)) &&
    !/[([.\x60?+\-*/%&|^<>=!,:]/.test(masked[next]);
}

/** Recognize named factory imports from the package, not arbitrary modules.
 * Use masked code for syntax and the original source for the module literal. */
/** Read the module string after an import's "from", allowing comments. */
function importModuleName(content: string, afterFrom: number): string | undefined {
  let start = afterFrom;
  while (start < content.length) {
    if (/\s/.test(content[start])) { start++; continue; }
    if (content.startsWith('//', start)) {
      const end = content.indexOf('\n', start + 2);
      start = end === -1 ? content.length : end + 1;
      continue;
    }
    if (content.startsWith('/*', start)) {
      const end = content.indexOf('*/', start + 2);
      start = end === -1 ? content.length : end + 2;
      continue;
    }
    break;
  }
  const end = scanStringLiteral(content, start);
  if (end === -1 || (content[start] !== "'" && content[start] !== '"')) return undefined;
  return staticString(content.slice(start, end));
}

/** Resolve named and namespace imports from supported next-fluent entry points. */
function importedFactories(content: string, masked: string): Map<string, string> {
  const aliases = new Map<string, string>(FACTORIES.map((name) => [name, name]));
  const isAllowed = (moduleName: string | undefined, imported: string): boolean =>
    moduleName === '@rustokrs/next-fluent' ||
    (moduleName === '@rustokrs/next-fluent/client' && imported === 'useTranslations') ||
    (moduleName === '@rustokrs/next-fluent/server' && imported === 'getTranslations') ||
    (moduleName === '@rustokrs/next-fluent/factory' && imported === 'createTranslator');

  const imports = /\bimport\s*\{([^{}]*)\}\s*from\b/g;
  for (const match of masked.matchAll(imports)) {
    const moduleName = importModuleName(content, match.index + match[0].length);
    for (const specifier of match[1].split(',')) {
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
      if (isAllowed(moduleName, factory)) aliases.set(match[1] + '.' + factory, factory);
    }
  }
  return aliases;
}

/** Find the closing delimiter for a balanced expression in masked source. */
function matchingDelimiter(source: string, openIndex: number): number {
  const opening = source[openIndex];
  const pairs: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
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

/** Split a binding pattern at commas outside nested patterns/default expressions. */
function splitTopLevel(source: string): string[] {
  const parts: string[] = [];
  const closers: string[] = [];
  let start = 0;
  for (let index = 0; index < source.length; index++) {
    const ch = source[index];
    if (ch === '(') closers.push(')');
    else if (ch === '{') closers.push('}');
    else if (ch === '[') closers.push(']');
    else if ((ch === ')' || ch === '}' || ch === ']') && closers[closers.length - 1] === ch) closers.pop();
    else if (ch === ',' && closers.length === 0) {
      parts.push(source.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(source.slice(start));
  return parts;
}

/** Index a delimiter that appears outside nested binding/default expressions. */
function topLevelIndex(source: string, delimiter: string): number {
  const closers: string[] = [];
  for (let index = 0; index < source.length; index++) {
    const ch = source[index];
    if (ch === '(') closers.push(')');
    else if (ch === '{') closers.push('}');
    else if (ch === '[') closers.push(']');
    else if ((ch === ')' || ch === '}' || ch === ']') && closers[closers.length - 1] === ch) closers.pop();
    else if (ch === delimiter && closers.length === 0) return index;
  }
  return -1;
}

/** Extract local names from simple identifiers, object and array patterns. */
function bindingPatternNames(pattern: string): string[] {
  let value = pattern.trim();
  const defaultAt = topLevelIndex(value, '=');
  if (defaultAt !== -1) value = value.slice(0, defaultAt).trim();
  const typeAt = topLevelIndex(value, ':');
  if (typeAt !== -1) value = value.slice(0, typeAt).trim();
  value = value.replace(/^\.\.\./, '').trim();

  const identifier = /^([A-Za-z_$][\w$]*)\??$/.exec(value);
  if (identifier) return [identifier[1]];

  if (value.startsWith('{') && value.endsWith('}')) {
    return splitTopLevel(value.slice(1, -1)).flatMap((entry) => {
      const item = entry.trim();
      if (!item) return [];
      if (item.startsWith('...')) return bindingPatternNames(item.slice(3));
      const colon = topLevelIndex(item, ':');
      if (colon !== -1) return bindingPatternNames(item.slice(colon + 1));
      if (item.startsWith('[')) return [];
      return bindingPatternNames(item);
    });
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    return splitTopLevel(value.slice(1, -1)).flatMap(bindingPatternNames);
  }
  return [];
}

/** Names introduced by simple function and block-bodied arrow parameters. */
function parameterBindingNames(parameters: string): string[] {
  return splitTopLevel(parameters).flatMap(bindingPatternNames);
}

/** Finds translator bindings and the call sites that use them. */
export function collectCallSites(file: SourceFile): {
  bindings: Map<string, string | undefined>;
  sites: CollectedSite[];
} {
  const { content } = file;
  // Patterns run on the masked copy so comments, strings and regex literals
  // cannot pose as call sites; arguments are read from the original text.
  const masked = maskNonCode(content);
  // Shared linear mask for balanced call parsing, with template interpolation
  // delimiters retained so commas inside nested expressions remain nested.
  const argumentMask = maskNonCode(content, { preserveTemplateDelimiters: true });
  const lineAt = createLineCounter(masked);
  const bindings = new Map<string, string | undefined>();
  const sites: CollectedSite[] = [];
  const suppressed = ignoredLines(content);
  /** Sites in source order; line numbers are resolved once, in one pass. */
  const found: { index: number; site: Omit<CollectedSite, 'line' | 'ignored'> }[] = [];

  // 1. Collect simple lexical declarations first, including non-translator
  //    declarations which shadow an outer translator. Resolve factory
  //    initializers and immutable aliases in source order.
  const scopeAt = indexUsageScopes(masked);
  const declarations: { index: number; end: number; name: string; nameIndex: number; binding: UsageBinding }[] = [];
  const declarationNameIndexes = new Set<number>();
  const assignmentExclusionRanges: Array<{ start: number; end: number; names: Set<string> }> = [];
  const declarationPattern = /(?<![\w$])(const|let|var)\s+([A-Za-z_$][\w$]*)(?=\s*[=:;])/g;
  const factories = importedFactories(content, masked);
  // A bounded, simple qualified type annotation (optionally with a
  // non-nested type-argument list). Complex types remain unrecognized.
  const annotation = /\s*:\s*[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*(?:\s*<[^<>{};=()\r\n]*>)?/y;
  const factoryInitializer = /\s*=\s*(?:await\s+)?([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*\(/y;
  const factoryCall = /\s*(?:await\s+)?([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*\(/y;
  const aliasInitializer = /\s*=\s*([A-Za-z_$][\w$]*)/y;
  const assignmentAlias = /\s*([A-Za-z_$][\w$]*)/y;
  const touched = new Set<UsageBinding[]>();

  for (const match of masked.matchAll(declarationPattern)) {
    const index = match.index;
    const name = match[2];
    const nameIndex = index + match[0].lastIndexOf(name);
    declarationNameIndexes.add(nameIndex);
    const binding: UsageBinding = {
      index, known: false, translator: false, immutable: match[1] === 'const',
    };
    touched.add(addUsageBinding(scopeAt(index), name, binding));
    declarations.push({ index, end: index + match[0].length, name, nameIndex, binding });
  }

  // Track simple destructured local declarations as lexical shadows. The range
  // is excluded from reassignment detection because defaults may contain "=".
  const destructuringDeclarations = /(?<![\w$])(?:const|let|var)\s+([\x7B\x5B])/g;
  for (const match of masked.matchAll(destructuringDeclarations)) {
    const declarationIndex = match.index;
    const openIndex = declarationIndex + match[0].length - 1;
    const closeIndex = matchingDelimiter(masked, openIndex);
    if (closeIndex === -1) continue;
    let assignmentIndex = closeIndex + 1;
    while (assignmentIndex < masked.length && /\s/.test(masked[assignmentIndex])) assignmentIndex++;
    if (masked[assignmentIndex] === ':') {
      const typeStart = assignmentIndex + 1;
      const equals = topLevelIndex(masked.slice(typeStart), '=');
      if (equals === -1) continue;
      assignmentIndex = typeStart + equals;
      while (assignmentIndex < masked.length && /\s/.test(masked[assignmentIndex])) assignmentIndex++;
    }
    if (masked[assignmentIndex] !== '=') continue;
    const immutable = /^\s*const\b/.test(masked.slice(declarationIndex, openIndex));
    const names = bindingPatternNames(masked.slice(openIndex, closeIndex + 1));
    for (const name of names) {
      touched.add(addUsageBinding(scopeAt(declarationIndex), name, {
        index: declarationIndex, known: false, translator: false, immutable,
      }));
    }
    assignmentExclusionRanges.push({
      start: openIndex, end: assignmentIndex + 1, names: new Set(names),
    });
  }

  // Track simple identifiers, typed parameters and object/array destructuring.
  // This is a bounded binding-pattern parser, not a full TypeScript AST.
  const parameterPatterns = [
    /\bfunction\s*\*?\s*(?:[A-Za-z_$][\w$]*\s*)?\(([^)]*)\)\s*\{/g,
    /\(([^()]*)\)\s*=>\s*\{/g,
    /(?<![\w$])([A-Za-z_$][\w$]*)(?:\?\s*)?(?:\s*:\s*[^=\n,]+)?\s*=>\s*\{/g,
  ];
  const parameterRanges = assignmentExclusionRanges;
  for (const pattern of parameterPatterns) {
    for (const match of masked.matchAll(pattern)) {
      const index = match.index + match[0].length - 1;
      const parameterStart = match.index + match[0].indexOf(match[1]);
      const names = parameterBindingNames(match[1]);
      if (match[1].length > 0) {
        parameterRanges.push({
          start: parameterStart, end: parameterStart + match[1].length, names: new Set(names),
        });
      }
      const scope = scopeAt(index + 1);
      for (const name of names) {
        touched.add(addUsageBinding(scope, name, {
          index, known: false, translator: false, immutable: false, parameter: true,
        }));
      }
    }
  }
  // Keep ranges sorted and cache prefix maximum ends. Overlapping ranges can
  // nest, so a short inner range must not hide an enclosing parameter range.
  parameterRanges.sort((a, b) => a.start - b.start);
  const rangePrefixMaxEnd: number[] = [];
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
    const factoryToken = factory?.[1].replace(/\s*\.\s*/g, '.');
    const factoryName = factoryToken && factories.get(factoryToken);
    const factoryRoot = factoryToken?.split('.')[0];
    // A local declaration shadows a named or namespace factory import.
    if (factory && factoryName && factoryRoot &&
        !visibleUsageBinding(scopeAt(index), factoryRoot, index).binding) {
      const args = readArgumentList(content, factoryInitializer.lastIndex - 1, argumentMask);
      if (args === undefined) continue;
      const { namespace, known } = factoryNamespace(factoryName, args);
      binding.namespace = namespace;
      binding.known = known;
      binding.translator = true;
    } else if (factory && factoryName && factoryRoot) {
      // The syntax names a supported factory, but its namespace object is
      // shadowed locally. Treat the result as an unrelated callable value.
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

  // 1b. Track mutable translator assignments. A simple assignment can point
  // at another supported factory or translator alias; any other write shadows
  // the old translator so later calls are not attributed to it.
  const assignmentPattern = /(?<![\w$])([A-Za-z_$][\w$]*)\s*(\?\?=|&&=|\|\|=|\+=|-=|\*=|\/=|%=|=|\+\+|--)/g;
  for (const match of masked.matchAll(assignmentPattern)) {
    const name = match[1];
    const nameIndex = match.index;
    if (match[2] === '=' && (masked[nameIndex + match[0].length] === '=' || masked[nameIndex + match[0].length] === '>')) continue;
    if (declarationNameIndexes.has(nameIndex)) continue;
    let rangeLow = 0;
    let rangeHigh = parameterRanges.length;
    while (rangeLow < rangeHigh) {
      const middle = (rangeLow + rangeHigh) >>> 1;
      if (parameterRanges[middle].start <= nameIndex) rangeLow = middle + 1;
      else rangeHigh = middle;
    }
    let isParameterBindingWrite = false;
    for (let rangeIndex = rangeLow - 1;
      rangeIndex >= 0 && rangePrefixMaxEnd[rangeIndex] > nameIndex;
      rangeIndex--
    ) {
      const range = parameterRanges[rangeIndex];
      if (range.end > nameIndex && range.names.has(name)) {
        isParameterBindingWrite = true;
        break;
      }
    }
    if (isParameterBindingWrite) continue;
    let before = nameIndex - 1;
    while (before >= 0 && /\s/.test(masked[before])) before--;
    if (masked[before] === '.' || masked[before] === '#') continue;
    const visible = visibleUsageBinding(scopeAt(nameIndex), name, nameIndex);
    if (!visible.binding || !visible.scope || visible.binding.immutable) continue;

    const next: UsageBinding = {
      index: nameIndex, known: false, translator: false, immutable: false, invalidated: true,
    };
    if (match[2] === '=') {
      const rhsStart = nameIndex + match[0].length;
      factoryCall.lastIndex = rhsStart;
      const factory = factoryCall.exec(masked);
      const factoryToken = factory?.[1].replace(/\s*\.\s*/g, '.');
      const factoryName = factoryToken && factories.get(factoryToken);
      const factoryRoot = factoryToken?.split('.')[0];
      if (factory && factoryName && factoryRoot &&
          !visibleUsageBinding(scopeAt(nameIndex), factoryRoot, nameIndex).binding) {
        const args = readArgumentList(content, factoryCall.lastIndex - 1, argumentMask);
        if (args !== undefined) {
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

  // 2. Scan complete ASCII identifiers (including leading '$'), not suffixes
  //    of another identifier. Property calls like obj.t(...) are not calls to
  //    the lexical variable t. A dynamic key is reportable whenever the
  //    translator itself is recognized, even if its namespace is dynamic.
  const bareNames = new Set(['t', 'translate']);
  const methodAlternatives = CALL_METHODS.join('|');
  const callPattern = new RegExp(
    '(?<![\\w$])([A-Za-z_$][\\w$]*)(?:(?:\\s*\\?\\.|\\s*\\.)\\s*(' +
      methodAlternatives + '))?\\s*(?:\\?\\.)?\\s*\\(',
    'g'
  );

  for (const match of masked.matchAll(callPattern)) {
    const name = match[1];
    if (!bindings.has(name) && (!bareNames.has(name) || factories.has(name))) continue;
    let before = match.index - 1;
    while (before >= 0 && /\s/.test(masked[before])) before--;
    if (masked[before] === '#' ||
        (masked[before] === '.' && masked.slice(before - 2, before + 1) !== '...')) continue;

    const visible = visibleUsageBinding(scopeAt(match.index), name, match.index);
    const binding = visible.binding;
    const recognized = binding?.translator === true;
    // A non-translator local can still be a conventional static t()/translate()
    // call site for backwards compatibility. A binding invalidated by a write
    // must not keep claiming keys from its former translator.
    if (!recognized && binding !== undefined && !binding.parameter &&
        (binding.invalidated || !bareNames.has(name))) continue;
    if (!recognized && !bareNames.has(name)) continue;
    const known = binding?.translator === true && binding.known && !visible.beforeDeclaration;
    const ambiguous = visible.beforeDeclaration ||
      (binding === undefined && bindings.has(name));
    const args = readArgumentList(content, match.index + match[0].length - 1, argumentMask);
    if (args === undefined) continue;
    const argument = args[0] ?? '';
    // A conventional name used in a separate component may receive the
    // translator through props. Keep the existing file-level evidence for
    // dynamic-key reporting, without borrowing the sibling's namespace.
    const possiblyPassedTranslator = (binding === undefined || binding.parameter === true) && bindings.has(name);
    if (!recognized && !possiblyPassedTranslator && staticString(argument) === undefined) continue;
    found.push({
      index: match.index,
      site: {
        method: match[2] as CallMethod | undefined,
        argument,
        namespace: known ? binding?.namespace : undefined,
        namespaceKnown: known,
        ambiguous,
        namespaceNote:
          recognized && !known && !ambiguous
            ? '"' + name + '" is created with a namespace argument that is not a string literal, ' +
              'so the key cannot be verified against one namespace.'
            : undefined,
      },
    });
  }

  // 3. `<FormattedMessage id="…" />`. The component resolves its translator
  //    globally, so the id is treated like a call the file does not create.
  JSX_COMPONENT.lastIndex = 0;
  for (let match = JSX_COMPONENT.exec(masked); match; match = JSX_COMPONENT.exec(masked)) {
    const argument = jsxIdArgument(content, masked, match.index);
    if (argument === undefined || argument === '') continue;
    found.push({
      index: match.index,
      site: {
        method: undefined,
        argument,
        namespaceKnown: false,
        ambiguous: false,
        origin: JSX_ORIGIN,
      },
    });
  }

  // Both scans jumped around the file, and line numbers are resolved in one
  // forward pass, so the candidates are ordered before they are numbered.
  found.sort((a, b) => a.index - b.index);
  for (const { index, site } of found) {
    const line = lineAt(index);
    sites.push({ ...site, line, ignored: suppressed.has(line) });
  }

  return { bindings, sites };
}

interface CatalogIndex {
  /** Every addressable key: message values and `id.attribute` paths. */
  keys: Set<string>;
  /** Message ids that define at least one attribute. */
  withAttributes: Set<string>;
  /** Message ids that define a value (not attribute-only). */
  withValue: Set<string>;
  /**
   * Message ids that exist only because they carry attributes.
   *
   * The runtime address them through `t.attrs()` / `t.raw()`, but `t()` /
   * `t.rich()` / `t.plain()` cannot render a value that does not exist. They are
   * kept apart from `keys` so a call that can never resolve is still reported.
   */
  attributeOnly: Set<string>;
  dependencies: Map<string, Set<string>>;
}

class UsageReferences extends Visitor {
  readonly keys = new Set<string>();

  visitMessageReference(node: MessageReference): void {
    this.keys.add(node.id.name + (node.attribute ? '.' + node.attribute.name : ''));
    this.genericVisit(node);
  }

  visitTermReference(node: TermReference): void {
    this.keys.add('-' + node.id.name + (node.attribute ? '.' + node.attribute.name : ''));
    this.genericVisit(node);
  }
}

function indexCatalog(source: MessageSource): CatalogIndex {
  const resource = parseFtlSources(toFluentSource(source), 'The catalog');
  const keys = new Set<string>();
  const withAttributes = new Set<string>();
  const withValue = new Set<string>();
  const attributeOnly = new Set<string>();
  const dependencies = new Map<string, Set<string>>();
  const addDependencies = (key: string, pattern: Pattern) => {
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
      addDependencies(entry.id.name + '.' + attr.id.name, attr.value);
    }
  }

  // A term is not a public translation key, but it can lead to messages
  // that are reachable only through that term. Keep last-definition semantics.
  const terms = new Map<string, Extract<(typeof resource.body)[number], { type: 'Term' }>>();
  for (const entry of resource.body) {
    if (entry.type === 'Term') terms.set(entry.id.name, entry);
  }
  for (const entry of terms.values()) {
    addDependencies('-' + entry.id.name, entry.value);
    for (const attr of entry.attributes) {
      addDependencies('-' + entry.id.name + '.' + attr.id.name, attr.value);
    }
  }

  return { keys, withAttributes, withValue, attributeOnly, dependencies };
}

/**
 * A translator supplied by another scope can select any namespace. Retain
 * every compatible target, not just the first catalog entry. Match the
 * runtime's dotted/dashed aliases without erasing attribute boundaries.
 */
function findInAnyNamespace(
  index: CatalogIndex,
  key: string,
  accept: (candidate: string) => boolean
): string[] {
  const matches: string[] = [];
  const kebab = withKebabKey(key);
  const matchesSuffix = (candidate: string, suffix: string): boolean =>
    candidate === suffix || candidate.endsWith('-' + suffix);
  const consider = (candidate: string): void => {
    if (!accept(candidate)) return;
    const dot = candidate.lastIndexOf('.');
    if (dot === -1) {
      if (matchesSuffix(candidate, kebab)) matches.push(candidate);
      return;
    }
    // A dotted candidate is a declared attribute, not a dashed message id.
    // Its owner may include an unknown namespace, but the final attribute
    // name must still match the last segment of the caller's key.
    const keyDot = key.lastIndexOf('.');
    // A bare key can itself be an attribute of the unknown namespace's
    // message: useTranslations('field')('label') resolves field.label.
    if (keyDot === -1
      ? candidate.slice(dot + 1) === key
      : candidate.slice(dot + 1) === key.slice(keyDot + 1) &&
        matchesSuffix(candidate.slice(0, dot), withKebabKey(key.slice(0, keyDot)))) {
      matches.push(candidate);
    }
  };

  for (const candidate of index.keys) consider(candidate);
  for (const candidate of index.attributeOnly) consider(candidate);
  return matches;
}

function isIgnored(key: string, ignore: readonly string[]): boolean {
  return ignore.some((prefix) => key === prefix || key.startsWith(`${prefix}.`) || key.startsWith(`${prefix}-`));
}

/**
 * Compares a catalog against the call sites found in `sources`.
 *
 * Deliberately conservative: anything that cannot be resolved to a literal key
 * is reported as `dynamic` instead of being guessed at, so the `unused` report
 * never claims a message is dead just because the analyzer could not see it.
 */
export function analyzeUsage(
  catalogs: Record<string, MessageSource>,
  sources: readonly SourceFile[],
  options: AnalyzeUsageOptions = {}
): UsageReport {
  const locales = Object.keys(catalogs);
  const referenceLocale = options.referenceLocale ?? locales[0] ?? '';
  if (referenceLocale && !Object.prototype.hasOwnProperty.call(catalogs, referenceLocale)) {
    throw new Error(
      `[next-fluent] Reference locale "${referenceLocale}" is not part of the analyzed catalogs (${locales.join(', ')}).`
    );
  }

  const index: CatalogIndex = referenceLocale
    ? indexCatalog(catalogs[referenceLocale])
    : {
        keys: new Set<string>(),
        withAttributes: new Set<string>(),
        withValue: new Set<string>(),
        attributeOnly: new Set<string>(),
        dependencies: new Map<string, Set<string>>(),
      };
  const ignore = options.ignore ?? [];

  const usedKeys = new Set<string>();
  const issues: UsageIssue[] = [];
  let dynamicSites = 0;

  for (const file of sources) {
    const { sites } = collectCallSites(file);
    for (const site of sites) {
      const key = staticString(site.argument);
      if (key === undefined) {
        // Not a string literal: types cannot verify this call either. An
        // ignored site is a deliberate "the analyzer cannot see this" marker.
        if (site.argument.trim() !== '' && !site.ignored) {
          dynamicSites++;
          issues.push({
            kind: 'dynamic',
            file: file.path,
            line: site.line,
            message:
              'Key is not a string literal and cannot be checked statically' +
              `${site.origin ? ` (${site.origin})` : ''}.`,
          });
        }
        continue;
      }

      // A call we cannot attribute to a binding in this file (a translator
      // passed via props, for instance) carries no namespace knowledge. Such a
      // call is matched against every namespace, and if nothing matches it is
      // reported as unverifiable rather than as a missing key — failing a build
      // over a call site we cannot attribute would be a false positive.
      // A declaration in a sibling scope or after this call is not a reliable
      // namespace for it. Report the ambiguity instead of guessing.
      if (site.ambiguous && !site.ignored) {
        dynamicSites++;
        issues.push({
          kind: 'dynamic',
          key,
          file: file.path,
          line: site.line,
          message: 'No unambiguous translator declaration is visible at this call site, so the namespace cannot be determined statically.',
        });
        continue;
      }

      // `t.attrs(key)` and `t.raw(key)` render attribute-only messages, and
      // `t.has(key)` is a legitimate probe for them (it answers false).
      // Value-reading calls cannot use such an id, so the method decides
      // whether it counts as resolved.
      const readsAttributes =
        site.method === 'attrs' || site.method === 'raw' || site.method === 'has';
      const accept = (candidate: string): boolean =>
        index.keys.has(candidate) ||
        (readsAttributes && index.attributeOnly.has(candidate));

      const candidates = buildKeyCandidates(site.namespace, key);
      // Runtime attribute lookup tries the original owner then its kebab alias.
      // Keep that order instead of flattening all dots, which would lose the
      // delimiter separating an attribute from its message.
      const resolveCandidate = (candidate: string): string | undefined => {
        if (accept(candidate)) return candidate;
        const dot = candidate.lastIndexOf('.');
        if (dot === -1) return undefined;
        const owner = candidate.slice(0, dot);
        const actualOwner = index.withValue.has(owner) || index.attributeOnly.has(owner)
          ? owner : withKebabKey(owner);
        const attribute = actualOwner + candidate.slice(dot);
        return index.keys.has(attribute) ? attribute : undefined;
      };
      // attrs() scans every candidate owner with attributes, not just the
      // first value match. A namespaced value can precede a bare attribute owner.
      if (site.method === 'attrs' && site.namespaceKnown) {
        const owners = [...new Set(candidates.filter(candidate => index.withAttributes.has(candidate)))];
        if (owners.length > 0) {
          const seen = new Set<string>();
          for (const owner of owners) {
            if (index.withValue.has(owner)) usedKeys.add(owner);
            for (const candidate of index.keys) {
              if (!candidate.startsWith(owner + '.')) continue;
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
        // Unknown namespace: any matching owner may be selected. For
        // aggregate attributes prefer actual owners, rather than attribute
        // paths that attrs() itself cannot read.
        const matches = findInAnyNamespace(index, key,
          site.method === 'attrs' ? candidate => index.withAttributes.has(candidate) : accept);
        if (matches.length > 0) {
          for (const resolved of matches) {
            if (index.keys.has(resolved)) usedKeys.add(resolved);
            if (site.method === 'attrs' ||
                (site.method === 'raw' && index.attributeOnly.has(resolved))) {
              for (const candidate of index.keys) {
                if (candidate.startsWith(resolved + '.')) usedKeys.add(candidate);
              }
            }
          }
          continue;
        }
      }

      const resolved = site.namespaceKnown
        ? candidates.map(resolveCandidate).find((candidate) => candidate !== undefined)
        : findInAnyNamespace(index, key, accept)[0];
      if (resolved) {
        if (index.keys.has(resolved)) usedKeys.add(resolved);
        // `t.attrs(key)` reads every attribute at once, and so does `t.raw(key)`
        // for a message that has no value (it returns their values as a list),
        // so all of them count as used — otherwise the report flags attributes
        // the app does render.
        if (site.method === 'attrs' || (site.method === 'raw' && !index.withValue.has(resolved))) {
          for (const candidate of index.keys) {
            if (candidate.startsWith(`${resolved}.`)) usedKeys.add(candidate);
          }
        }
        if (site.method === 'attrs' && !site.ignored && !index.withAttributes.has(resolved)) {
          issues.push({
            kind: 'missing-attributes',
            key: resolved,
            file: file.path,
            line: site.line,
            message: `t.attrs("${key}") was called, but "${resolved}" defines no attributes.`,
          });
        }
        continue;
      }

      if (site.ignored) continue;

      // The id exists, but only as an attribute carrier. Reporting it as a key
      // that is absent from the catalog would be wrong: it is there, it simply
      // has no value for a value-reading call to render.
      const attributeOnlyHit = site.namespaceKnown
        ? buildKeyCandidates(site.namespace, key).find((candidate) => index.attributeOnly.has(candidate))
        : findInAnyNamespace(index, key, (candidate) => index.attributeOnly.has(candidate))[0];
      if (attributeOnlyHit !== undefined) {
        issues.push({
          kind: 'missing-attributes',
          key: attributeOnlyHit,
          file: file.path,
          line: site.line,
          message:
            `${site.method ? `t.${site.method}` : 't'}("${key}") resolves to ` +
            `"${attributeOnlyHit}", which defines only attributes and no value, so it cannot be rendered as text.`,
        });
        continue;
      }

      if (!site.namespaceKnown) {
        dynamicSites++;
        issues.push({
          kind: 'dynamic',
          file: file.path,
          line: site.line,
          message: site.namespaceNote
            ? `"${key}" is used where the namespace cannot be read: ${site.namespaceNote}`
            : site.origin
              ? `"${key}" is rendered by ${site.origin} and matches no catalog key ` +
                '(every namespace was searched), so it cannot be verified.'
              : `"${key}" is used through a translator this file does not create, ` +
                'so its namespace cannot be verified.',
        });
        continue;
      }

      // Unknown key under a known namespace. In TypeScript this is already a
      // compile error; it is reported here so JS projects and CI summaries see
      // it too.
      issues.push({
        kind: 'missing',
        key: buildKeyCandidates(site.namespace, key)[0],
        file: file.path,
        line: site.line,
        message: `"${key}" is used in ${file.path} but is missing from ${referenceLocale || 'the catalog'}.`,
      });
    }
  }

  // Follow the effective catalog's references from live roots only. A dead
  // message must not keep its own dependencies alive. The same iterative
  // traversal handles cycles and chains across independently parsed resources.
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
        kind: 'unused',
        key,
        message: `"${key}" is defined in ${referenceLocale || 'the catalog'} but never referenced in the scanned sources.`,
      });
    }
  }

  return {
    referenceLocale,
    catalogKeys: [...index.keys].sort(),
    usedKeys: [...usedKeys].sort(),
    dynamicSites,
    issues,
  };
}

/** Human-readable rendering of a usage report, grouped by severity. */
export function formatUsageReport(report: UsageReport): string {
  const lines: string[] = [];
  lines.push(
    `Usage against ${report.referenceLocale || 'the catalog'}: ` +
      `${report.usedKeys.length}/${report.catalogKeys.length} keys used, ${report.dynamicSites} dynamic call site(s).`
  );

  const groups: UsageIssueKind[] = ['missing', 'missing-attributes', 'dynamic', 'unused'];
  for (const kind of groups) {
    const subset = report.issues.filter((issue) => issue.kind === kind);
    if (subset.length === 0) continue;
    lines.push('');
    lines.push(`${kind} (${subset.length})`);
    for (const issue of subset) {
      const where = issue.file ? ` (${issue.file}${issue.line ? `:${issue.line}` : ''})` : '';
      lines.push(`  ${issue.message}${where}`);
    }
  }

  return lines.join('\n');
}

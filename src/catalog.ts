import { FluentError, FluentErrorCode } from './errors';

/**
 * JSON catalog support.
 *
 * Fluent catalogs are `.ftl` text, but a lot of tooling (translation vendors,
 * CMS exports, existing i18n setups) speaks JSON. Accepting a plain object
 * wherever FTL text is accepted makes migration a copy-paste instead of a
 * rewrite: next-intl users can hand over their `en.json` unchanged.
 *
 * Mapping rules:
 * - Nested objects become namespaced ids joined with `-`
 *   (`{ nav: { home } }` → `nav-home`, addressable as `t('nav.home')`).
 * - `{$count}` / `{count}` placeholders become Fluent variables (`{ $count }`).
 * - A `""` key holds the message value; its siblings become attributes, so
 *   JSON can express `.label` / `.aria-label`.
 */

/** Anything accepted where a catalog is expected. */
export type MessageSource = string | readonly string[] | JsonCatalog;

export type JsonCatalog = Record<string, unknown>;

const VALID_ID = /^[a-zA-Z][a-zA-Z0-9_-]*$/;
/**
 * `{count}` / `{$count}` become Fluent variables, so ICU-style catalogs keep
 * working after the move. Whitespace inside the braces is not a variable
 * (`{ and }` stays literal text), and `\{` / `\}` always mean a literal brace.
 * That escape hatch matters for prose like `has {braces}`: without it the value
 * would silently turn into a reference to a variable nobody passes, and the
 * message would render as its own key.
 */
const VARIABLE = /\\[{}]|\{\$?([a-zA-Z][a-zA-Z0-9_]*)\}/g;

function isPlainObject(value: unknown): value is JsonCatalog {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Type guard distinguishing a JSON catalog from a `FluentBundle` instance. */
export function isJsonCatalog(value: unknown): value is JsonCatalog {
  return isPlainObject(value);
}

/** Runtime guard for arrays of FTL source strings, including readonly arrays. */
// Validate and optionally copy the exact own data entries. Never execute
// caller getters or array methods while checking an FTL source.
function readFluentSourceArray(value: unknown, snapshot?: string[]): boolean {
  if (!Array.isArray(value)) return false;
  const length: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value;
  if (typeof length !== 'number') return false;
  for (let index = 0; index < length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    const entry: unknown = descriptor && 'value' in descriptor ? descriptor.value : undefined;
    if (typeof entry !== 'string') return false;
    snapshot?.push(entry);
  }
  return true;
}

export function isFluentSourceArray(value: unknown): value is readonly string[] {
  return readFluentSourceArray(value);
}

function invalid(message: string, key = '<catalog>'): FluentError {
  return new FluentError({
    code: FluentErrorCode.INVALID_ARGUMENT,
    key,
    message: `[next-fluent] ${message}`,
  });
}

/**
 * Removes a leading UTF-8 byte-order mark from catalog text.
 *
 * Neither Fluent parser treats U+FEFF as whitespace, so a catalog saved by a
 * Windows editor (or produced by a tool that emits a BOM) silently loses its
 * *first* message: the parser skips the line and only the remaining entries show
 * up. JSON.parse strips the mark, `fs.readFileSync(path, 'utf8')` does not, so
 * the robust place to remove it is here — in the shared funnel every catalog
 * source passes through.
 */
export function stripCatalogBom(source: string): string {
  return source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
}

/** Fluent string-literal escaping: only `\` and `"` are escapable. */
function escapeLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function needsQuoting(text: string): boolean {
  return (
    text === '' ||
    text !== text.trim() ||
    /[{}"\\]/.test(text) ||
    /^[.#*[]/.test(text)
  );
}

function quoteLiteral(text: string): string {
  return '{ "' + escapeLiteral(text) + '" }';
}

// Preserve the provenance of complete catalog tags. A quoted Fluent string
// is an expression, not catalog pattern text, and therefore cannot be
// interpreted as rich markup. Never expose braces as raw Fluent syntax.
function renderLiteralRun(text: string): string {
  if (!/<\/?[a-zA-Z][a-zA-Z0-9_-]*\s*\/?>/.test(text)) return quoteLiteral(text);
  let out = '';
  for (const part of text.split(/([{}])/)) {
    if (!part) continue;
    if (!/<\/?[a-zA-Z][a-zA-Z0-9_-]*\s*\/?>/.test(part)) {
      out += quoteLiteral(part);
      continue;
    }
    // Raw runs contain no braces. Protect boundary whitespace and a leading
    // FTL continuation marker so neither can be consumed by the parser.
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

/**
 * Renders one line of FTL text.
 *
 * Variables become placeables, everything else stays raw unless it contains
 * characters Fluent would parse as syntax. Quote literal runs as needed,
 * preserving complete catalog tags as raw pattern text for rich rendering.
 */
function renderInline(text: string): string {
  if (!needsQuoting(text)) return text;

  let out = '';
  let last = 0;
  let match: RegExpExecArray | null;
  VARIABLE.lastIndex = 0;

  while ((match = VARIABLE.exec(text)) !== null) {
    const literal = text.slice(last, match.index);
    if (literal !== '') out += renderLiteralRun(literal);
    out += match[1] === undefined ? `{ "${match[0][1]}" }` : `{ $${match[1]} }`;
    last = match.index + match[0].length;
  }

  const tail = text.slice(last);
  if (tail !== '') out += renderLiteralRun(tail);

  return out === '' ? '{ "" }' : out;
}

/** Renders a value as an inline pattern or an indented block pattern. */
export function renderFluentPattern(text: string): string {
  // Fluent cannot represent a carriage return at all: a raw CR inside a string
  // literal makes the runtime parser drop the entire message. Normalizing line
  // breaks to LF turns the value into a valid multi-line pattern instead.
  const normalized = text.replace(/\r\n?/g, '\n');
  if (normalized === '') return '{ "" }';
  if (normalized.includes('\n')) {
    return `\n${normalized
      .split('\n')
      .map((line) => `    ${renderInline(line)}`)
      .join('\n')}`;
  }
  return renderInline(normalized);
}

function normalizeId(segment: string, path: string): string {
  const id = segment.replaceAll('.', '-');
  if (!VALID_ID.test(id)) {
    throw invalid(
      `JSON catalog key "${path}" is not a valid Fluent message id. ` +
        'Ids must start with a letter and contain only letters, digits, "-" and "_".',
      path
    );
  }
  return id;
}

/** Guards against a stack overflow turning into an opaque crash. */
export const MAX_JSON_DEPTH = 32;

/** Read only enumerable own data properties; a JSON catalog is data, not code. */
export function jsonCatalogEntries(value: JsonCatalog): [string, unknown][] {
  return Object.keys(value).map(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor)) {
      throw invalid('JSON catalog properties must be own data properties, not accessors.', key);
    }
    const entry: unknown = descriptor.value;
    return [key, entry];
  });
}

/**
 * Ids already emitted, mapped to the JSON path that produced them.
 *
 * Nested objects and dashes both collapse into the same id: `{ "nav-home" }`
 * and `{ nav: { home } }` are the same Fluent message. Emitting both produced a
 * resource with a duplicate id, which the runtime resolves last-wins (with a
 * console warning) while `typegen` silently dropped one of them.
 */
type EmittedIds = Map<string, string>;

function declareId(seen: EmittedIds, id: string, path: string): void {
  const existing = seen.get(id);
  if (existing !== undefined) {
    throw invalid(
      `JSON catalog keys "${existing}" and "${path}" both map to the Fluent message id ` +
        `"${id}". Rename one of them: a catalog cannot define the same message twice.` +
        (existing === path ? ' A literal dotted key and a nested key can have the same displayed path.' : ''),
      path
    );
  }
  seen.set(id, path);
}

function walk(
  value: unknown,
  id: string,
  path: string,
  out: string[],
  depth = 0,
  seen: EmittedIds = new Map()
): void {
  if (depth > MAX_JSON_DEPTH) {
    throw invalid(
      `JSON catalog value at "${path}" is nested more than ${MAX_JSON_DEPTH} levels deep.`,
      path
    );
  }
  if (value === null || value === undefined) {
    throw invalid(
      `JSON catalog value at "${path}" is ${value === null ? 'null' : 'undefined'}. ` +
        'Every message must be a string, a number, a boolean or a nested object.',
      path
    );
  }

  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    declareId(seen, id, path);
    out.push(`${id} = ${renderFluentPattern(String(value))}`);
    return;
  }

  if (Array.isArray(value)) {
    throw invalid(
      `JSON catalog value at "${path}" is an array. Fluent expresses alternatives with ` +
        'selectors, e.g. `items = { $count -> [one] one item *[other] { $count } items }`.',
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
    // An empty object is not a message with empty text — it is a message the
    // author has not written yet. Dropping it silently produced a catalog in
    // which every lookup of that id misses (`t('a')` then renders "a"), which is
    // exactly the class of failure the analyzer exists to catch, so the input is
    // rejected with the same guidance as the other impossible shapes.
    throw invalid(
      `JSON catalog value at "${path}" is an empty object. Every message needs a value ` +
        '(`""`), at least one attribute, or nested messages.',
      path
    );
  }
  const hasValue = entries.some(([key]) => key === '');

  if (hasValue) {
    const own = entries.find(([key]) => key === '')?.[1];
    if (own === null || own === undefined) {
      throw invalid(
        `JSON catalog value at "${path}" must be a string, number or boolean (received ${own === null ? 'null' : 'undefined'}).`,
        path
      );
    }
    if (typeof own === 'object') {
      throw invalid(
        `JSON catalog value at "${path}" cannot mix a "" value with nested objects.`,
        path
      );
    }
    if (typeof own !== 'string' && typeof own !== 'number' && typeof own !== 'boolean') {
      throw invalid(
        `JSON catalog value at "${path}" must be a string, number or boolean.`,
        path
      );
    }
    declareId(seen, id, path);
    const ownText = String(own);
    out.push(`${id} = ${renderFluentPattern(ownText)}`);
    /**
     * Attribute names already emitted for this message, mapped to the JSON path
     * that produced them. The same collision `declareId` guards for message ids
     * exists one level down: `normalizeId` folds `.` into `-`, and a leading
     * `.` is accepted as the attribute marker, so `"label"` and `".label"` —
     * and just as easily `"a.b"` and `"a-b"` — all land on the same FTL
     * attribute. Emitting both produced `.label` twice, the runtime silently
     * kept the last one and `typegen` dropped one of them: the author's other
     * translation was gone with nothing to say so.
     */
    const declaredAttributes = new Map<string, string>();
    for (const [key, attr] of entries) {
      if (key === '') continue;
      if (
        attr === null || attr === undefined ||
        (typeof attr !== 'string' && typeof attr !== 'number' && typeof attr !== 'boolean')
      ) {
        throw invalid(
          `JSON catalog attribute "${path}.${key}" must be a string, number or boolean.`,
          `${path}.${key}`
        );
      }
      // Attributes sit next to the `""` value, so a key can only ever be one. A
      // leading dot — how FTL itself spells an attribute, and therefore what an
      // author porting a `.attr = …` line writes — is accepted as the marker.
      // It cannot collide with anything: `normalizeId` turns a leading dot into
      // `-`, which is not a legal id start, so such a key used to fail with an
      // error about the message id `a..attr` instead of naming the real problem.
      const attributeName = key.startsWith('.') ? key.slice(1) : key;
      const attributePath = `${path}.${key}`;
      const attributeId = normalizeId(attributeName, attributePath);
      const existing = declaredAttributes.get(attributeId);
      if (existing !== undefined) {
        throw invalid(
          `JSON catalog keys "${existing}" and "${attributePath}" both map to the attribute ` +
            `".${attributeId}" of the message "${id}". Rename one of them: a message cannot ` +
            'define the same attribute twice.',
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

/** Converts a JSON catalog object into FTL source. */
export function jsonToFluent(catalog: unknown): string {
  if (!isPlainObject(catalog)) {
    throw invalid('JSON catalogs must be plain objects.');
  }
  const out: string[] = [];
  const seen: EmittedIds = new Map();
  for (const [key, value] of jsonCatalogEntries(catalog)) {
    walk(value, normalizeId(key, key), key, out, 0, seen);
  }
  return out.length > 0 ? `${out.join('\n')}\n` : '';
}

/**
 * Normalizes any accepted catalog shape to what a `FluentBundle` can consume.
 * JSON objects are converted; FTL arrays become independent data snapshots.
 */
export function toFluentSource(messages: MessageSource): string | readonly string[] {
  if (typeof messages === 'string') return messages;
  if (Array.isArray(messages)) {
    const snapshot: string[] = [];
    if (!readFluentSourceArray(messages, snapshot)) {
      throw invalid('Catalog arrays must contain only own FTL source strings.');
    }
    return snapshot;
  }
  if (isPlainObject(messages)) return jsonToFluent(messages);
  throw invalid(
    `Catalogs must be FTL text, an array of FTL sources or a JSON object (received ${typeof messages}).`
  );
}

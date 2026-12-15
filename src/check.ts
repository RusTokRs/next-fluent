import { effectiveMessages, parseFtlSources, buildReferenceGraph, resolveCallerSchemas, type PatternReferences } from './ftl-parse';
import { Visitor, type NumberLiteral, type SelectExpression } from '@fluent/syntax';
import { toFluentSource, type MessageSource } from './catalog';

/**
 * Catalog consistency checking (`next-fluent check`).
 *
 * Missing translations usually surface as runtime fallbacks in production. This
 * compares every locale against a reference catalog and reports keys that are
 * missing, unexpected, duplicated or unparsable — before the app ships.
 */

export type CatalogIssueKind = 'missing' | 'extra' | 'duplicate' | 'parse-error'
  | 'missing-reference' | 'cyclic-reference' | 'argument-mismatch' | 'invalid-number' | 'duplicate-variant';

export interface CatalogIssue {
  kind: CatalogIssueKind;
  locale: string;
  key?: string;
  message: string;
}

export interface CheckReport {
  referenceLocale: string;
  locales: string[];
  issues: CatalogIssue[];
  keyCount: number;
}

export interface CheckCatalogsOptions {
  /** Locale every other catalog is compared against. Defaults to the first key. */
  referenceLocale?: string;
  /** Report keys that exist in a locale but not in the reference. Default `true`. */
  reportExtra?: boolean;
}

interface CatalogKeys {
  keys: Set<string>;
  duplicates: string[];
  parseErrors: string[];
  numericIssues: Omit<CatalogIssue, 'locale'>[];
  graph: Map<string, PatternReferences>;
}

/** Report unresolved exact references and potential cycles, even in select branches. */
function checkReferences(graph: Map<string, PatternReferences>, locale: string): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  for (const [key, refs] of graph) {
    for (const target of refs.references) {
      if (!graph.has(target)) {
        issues.push({
          kind: 'missing-reference', locale, key,
          message: `"${key}" references "${target}", which has no matching value or attribute in this catalog.`,
        });
      }
    }
  }

  // Iterative depth-first traversal: active nodes identify a back edge.
  // Avoid recursive stack growth and avoid re-walking completed subgraphs.
  const active = new Set<string>();
  const complete = new Set<string>();
  for (const key of graph.keys()) {
    if (complete.has(key)) continue;
    const stack = [{ key, edges: graph.get(key)!.references.values() }];
    active.add(key);
    while (stack.length > 0) {
      const current = stack[stack.length - 1];
      const next = current.edges.next();
      if (next.done) {
        active.delete(current.key);
        complete.add(current.key);
        stack.pop();
        continue;
      }
      const target = next.value;
      if (active.has(target)) {
        issues.push({
          kind: 'cyclic-reference', locale, key: current.key,
          message: `Potential cyclic reference: "${current.key}" references active ancestor "${target}".`,
        });
      } else if (!complete.has(target)) {
        const node = graph.get(target);
        if (!node) continue;
        active.add(target);
        stack.push({ key: target, edges: node.references.values() });
      }
    }
  }
  return issues;
}

// Compare authored decimal values, not their presentation. Expanding the
// shortest round-trip number spelling is bounded by the IEEE-754 exponent.
function decimalIdentity(raw: string): string {
  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;
  const [mantissa, exponent = '0'] = unsigned.toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  const integral = point <= 0 ? '0' : digits.slice(0, point).padEnd(point, '0');
  const fractional = point <= 0 ? '0'.repeat(-point) + digits : digits.slice(point);
  const i = integral.replace(/^0+/, '');
  const f = fractional.replace(/0+$/, '');
  return (negative && (i || f) ? '-' : '') + (i || '0') + '.' + f;
}

class NumericAdmission extends Visitor {
  constructor(
    private readonly key: string,
    private readonly issues: Omit<CatalogIssue, 'locale'>[]
  ) { super(); }

  visitNumberLiteral(node: NumberLiteral): void {
    const raw = node.value;
    const number = Number(raw);
    if (raw.length > 256 || !Number.isFinite(number) ||
        (Number.isInteger(number) && !Number.isSafeInteger(number)) ||
        (raw.split('.')[1]?.length ?? 0) > 19 ||
        decimalIdentity(raw) !== decimalIdentity(String(number))) {
      this.issues.push({
        kind: 'invalid-number', key: this.key,
        message: '"' + this.key + '" contains a numeric literal outside the exact Fluent numeric domain.',
      });
    }
  }

  visitSelectExpression(node: SelectExpression): void {
    const keys = new Set<string>();
    for (const variant of node.variants) {
      const identity = variant.key.type === 'NumberLiteral'
        ? 'number:' + String(Number(variant.key.value))
        : 'identifier:' + variant.key.name;
      if (keys.has(identity)) {
        this.issues.push({
          kind: 'duplicate-variant', key: this.key,
          message: '"' + this.key + '" contains duplicate select variant keys.',
        });
      }
      keys.add(identity);
    }
    this.genericVisit(node);
  }
}

function collectKeys(source: string | readonly string[]): CatalogKeys {
  const resource = parseFtlSources(source, 'The catalog');
  const keys = new Set<string>();
  const duplicates = new Set<string>();
  const declaredIds = new Set<string>();
  const declaredKeys = new Set<string>();
  const parseErrors: string[] = [];
  const numericIssues: Omit<CatalogIssue, 'locale'>[] = [];

  const add = (key: string) => {
    if (declaredKeys.has(key)) duplicates.add(key);
    declaredKeys.add(key);
  };

  for (const entry of resource.body) {
    if (entry.type === 'Junk') {
      parseErrors.push(entry.content.split('\n')[0].slice(0, 120));
      continue;
    }
    if (entry.type !== 'Message' && entry.type !== 'Term') continue;
    const id = (entry.type === 'Term' ? '-' : '') + entry.id.name;
    if (declaredIds.has(id)) duplicates.add(id);
    declaredIds.add(id);
    if (entry.value) {
      add(id);
      new NumericAdmission(id, numericIssues).visit(entry.value);
    }
    for (const attr of entry.attributes) {
      const key = `${id}.${attr.id.name}`;
      add(key);
      new NumericAdmission(key, numericIssues).visit(attr.value);
    }
  }

  // An override replaces the entire message, not just its value. Do not
  // report removed attributes as available in locale comparisons.
  for (const entry of effectiveMessages(resource).values()) {
    if (entry.value) keys.add(entry.id.name);
    for (const attr of entry.attributes) keys.add(`${entry.id.name}.${attr.id.name}`);
  }

  return { keys, duplicates: [...duplicates], parseErrors, numericIssues, graph: buildReferenceGraph(resource) };
}

/**
 * Compares catalogs against a reference locale.
 *
 * `catalogs` maps a locale to anything `loadMessages` may return (FTL text, an
 * array of sources, or a JSON catalog object).
 */
export function checkCatalogs(
  catalogs: Record<string, MessageSource>,
  options: CheckCatalogsOptions = {}
): CheckReport {
  const locales = Object.keys(catalogs);
  if (locales.length === 0) {
    return { referenceLocale: '', locales: [], issues: [], keyCount: 0 };
  }

  const referenceLocale = options.referenceLocale ?? locales[0];
  if (!Object.prototype.hasOwnProperty.call(catalogs, referenceLocale)) {
    throw new Error(
      `[next-fluent] Reference locale "${referenceLocale}" is not part of the checked catalogs (${locales.join(', ')}).`
    );
  }

  const reference = collectKeys(toFluentSource(catalogs[referenceLocale]));
  const referenceSchemas = resolveCallerSchemas(reference.graph, referenceLocale);
  const referenceKeys = [...reference.keys].sort();
  const issues: CatalogIssue[] = [];

  // Hold only the reference graph and the current locale, not every graph
  // and expanded schema for an entire multilingual catalog at once.
  for (const locale of locales) {
    const current = locale === referenceLocale
      ? reference
      : collectKeys(toFluentSource(catalogs[locale]));
    const currentSchemas = locale === referenceLocale
      ? referenceSchemas
      : resolveCallerSchemas(current.graph, locale);

    for (const error of current.parseErrors) {
      issues.push({
        kind: 'parse-error',
        locale,
        message: `Unparsable FTL: ${error}`,
      });
    }
    for (const key of current.duplicates) {
      issues.push({
        kind: 'duplicate',
        locale,
        key,
        // `addResource({ allowOverrides: true })` is what the runtime uses, and
        // it keeps the *last* definition — matching `typegen`, which also lets
        // the last one win. Saying "first" pointed translators at the wrong
        // entry to delete.
        message: `"${key}" is defined more than once; Fluent keeps the last definition.`,
      });
    }

    for (const issue of current.numericIssues) issues.push({ ...issue, locale });
    issues.push(...checkReferences(current.graph, locale));

    if (locale === referenceLocale) continue;

    for (const key of referenceKeys) {
      if (!current.keys.has(key)) {
        issues.push({ kind: 'missing', locale, key, message: `"${key}" is missing.` });
        continue;
      }
      // A translation may omit a variable (e.g. a language expresses it
      // implicitly), but adding a variable absent from the reference can
      // break callers that supply only the reference contract.
      const expected = referenceSchemas.get(key)!;
      const added = [...currentSchemas.get(key)!].filter(name => !expected.has(name)).sort();
      if (added.length > 0) {
        issues.push({
          kind: 'argument-mismatch', locale, key,
          message: `"${key}" requires additional variable(s) not present in ${referenceLocale}: ${added.map(name => '$' + name).join(', ')}.`,
        });
      }
    }

    if (options.reportExtra !== false) {
      for (const key of [...current.keys].sort()) {
        if (!reference.keys.has(key)) {
          issues.push({ kind: 'extra', locale, key, message: `"${key}" does not exist in ${referenceLocale}.` });
        }
      }
    }
  }

  return { referenceLocale, locales, issues, keyCount: reference.keys.size };
}

/** Human-readable rendering of a report, suitable for CI output. */
export function formatCheckReport(report: CheckReport): string {
  if (report.locales.length === 0) return '[next-fluent] No catalogs to check.';

  const lines = [
    `[next-fluent] Checked ${report.locales.length} catalog(s) against "${report.referenceLocale}" (${report.keyCount} keys).`,
  ];

  if (report.issues.length === 0) {
    lines.push('[next-fluent] No issues found.');
    return lines.join('\n');
  }

  const byLocale = new Map<string, CatalogIssue[]>();
  for (const issue of report.issues) {
    const list = byLocale.get(issue.locale) ?? [];
    list.push(issue);
    byLocale.set(issue.locale, list);
  }

  for (const [locale, issues] of byLocale) {
    lines.push(`  ${locale}:`);
    for (const issue of issues) {
      lines.push(`    [${issue.kind}] ${issue.message}`);
    }
  }

  lines.push(`[next-fluent] ${report.issues.length} issue(s) found.`);
  return lines.join('\n');
}

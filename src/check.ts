import { effectiveMessages, parseFtlSources, buildReferenceGraph, resolveCallerSchemas, collectPatternAdmissionIssues, type PatternReferences } from './ftl-parse';
import { Visitor, type FunctionReference, type Resource, type SelectExpression } from '@fluent/syntax';
import { FluentNumber, type FluentValue } from '@fluent/bundle';
import { createDefaultFunctions } from './functions';
import { toFluentSource, type MessageSource } from './catalog';

/**
 * Catalog consistency checking (`next-fluent check`).
 *
 * Missing translations usually surface as runtime fallbacks in production. This
 * compares every locale against a reference catalog and reports keys that are
 * missing, unexpected, duplicated or unparsable — before the app ships.
 */

export type CatalogIssueKind = 'missing' | 'extra' | 'duplicate' | 'parse-error'
  | 'missing-reference' | 'cyclic-reference' | 'argument-mismatch' | 'invalid-number' | 'duplicate-variant'
  | 'invalid-call' | 'invalid-function';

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
  /** Built-in names intentionally replaced by application functions. */
  customFunctions?: readonly string[];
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

// Static checks use only library-owned functions and literal options. For
// dynamic inputs, a neutral value checks explicit options but does not assert
// anything about the eventual input or inherited formatting options.
function checkBuiltinCalls(
  resource: Resource,
  customFunctions: ReadonlySet<string>
): Omit<CatalogIssue, 'locale'>[] {
  const issues: Omit<CatalogIssue, 'locale'>[] = [];
  const defaults = createDefaultFunctions('en');
  // Repeated literal configurations are common in large catalogs. Bound the
  // memo and avoid constructing Intl formatters repeatedly for the same probe.
  const probes = new Map<string, boolean>();
  const dimensionStyle = (node: FunctionReference): 'currency' | 'percent' | 'unit' | 'relative' | 'list' | undefined => {
    if (node.id.name === 'CURRENCY') return 'currency';
    if (node.id.name === 'PERCENT') return 'percent';
    if (node.id.name === 'UNIT') return 'unit';
    if (node.id.name === 'RELATIVETIME') return 'relative';
    if (node.id.name === 'LIST') return 'list';
    if (node.id.name !== 'NUMBER') return undefined;
    const style = node.arguments.named.find(arg => arg.name.name === 'style')?.value;
    if (style?.type !== 'StringLiteral') return undefined;
    const value = style.parse().value;
    return value === 'currency' || value === 'percent' || value === 'unit' ? value : undefined;
  };
  class BuiltinAdmission extends Visitor {
    constructor(private readonly key: string) { super(); }

    visitFunctionReference(node: FunctionReference): void {
      const name = node.id.name;
      if (Object.hasOwn(defaults, name) && !customFunctions.has(name)) {
        const { positional, named } = node.arguments;
        if (name === 'LIST') {
          if (positional.length > 32 || positional.some(item =>
            item.type === 'NumberLiteral' || item.type === 'FunctionReference') ||
            named.some(arg => arg.value.type !== 'StringLiteral')) {
            this.report(name);
          } else {
            const options = Object.create(null) as Record<string, FluentValue>;
            for (const arg of named) {
              if (arg.value.type === 'StringLiteral') options[arg.name.name] = arg.value.parse().value;
            }
            try {
              defaults[name](positional.map(item => item.type === 'StringLiteral' ? item.parse().value : ''), options);
            } catch {
              this.report(name);
            }
          }
        } else if (positional.length !== 1) {
          this.report(name);
        } else {
          const input = positional[0];
          const literal = input.type === 'NumberLiteral' || input.type === 'StringLiteral';
          const inner = input.type === 'FunctionReference' ? input.id.name : undefined;
          const knownInner = inner !== undefined && Object.hasOwn(defaults, inner) && !customFunctions.has(inner);
          if (knownInner && ((input.type === 'FunctionReference' && dimensionStyle(input) !== undefined) ||
              (inner === 'DATETIME' && name !== 'DATETIME'))) {
            this.report(name);
            this.genericVisit(node);
            return;
          }
          // A neutral operand checks only explicitly authored options.
          // It does not evaluate references or assume any inherited state.
          // This also catches malformed options on nested calls and terms.
          if (literal || named.length > 0 || name === 'CURRENCY' || name === 'UNIT' || name === 'RELATIVETIME') {
            const toValue = (value: Extract<typeof input, { type: 'NumberLiteral' | 'StringLiteral' }>): FluentValue =>
              value.type === 'NumberLiteral'
                ? new FluentNumber(Number(value.value), { minimumFractionDigits: value.value.split('.')[1]?.length ?? 0 })
                : value.parse().value;
            const args: FluentValue[] = [literal ? toValue(input) : dimensionStyle(node) === 'currency' ? '1.00' : new FluentNumber(name === 'DATETIME' ? 0 : 1)];
            const options = Object.create(null) as Record<string, FluentValue>;
            for (const arg of named) options[arg.name.name] = toValue(arg.value);
            const signature = JSON.stringify([name, literal ? input.value : null, named.map(arg => [arg.name.name, arg.value.type, arg.value.value]), literal ? input.type : null]);
            let valid = probes.get(signature);
            if (valid === undefined) {
              try {
                defaults[name](args, options);
                valid = true;
              } catch {
                valid = false;
              }
              if (signature.length <= 1024 && probes.size < 256) probes.set(signature, valid);
            }
            if (!valid) this.report(name);
          }
        }
      }
      this.genericVisit(node);
    }

    visitSelectExpression(node: SelectExpression): void {
      const selector = node.selector;
      if (selector.type === 'FunctionReference' &&
          (selector.id.name === 'DATETIME' || dimensionStyle(selector) !== undefined) &&
          !customFunctions.has(selector.id.name)) {
        this.report(selector.id.name);
      }
      this.genericVisit(node);
    }

    private report(name: string): void {
      issues.push({ kind: 'invalid-function', key: this.key,
        message: '"' + this.key + '" contains invalid ' + name + ' arguments or explicit options.' });
    }
  }
  for (const entry of resource.body) {
    if (entry.type !== 'Message' && entry.type !== 'Term') continue;
    const key = (entry.type === 'Term' ? '-' : '') + entry.id.name;
    if (entry.value) new BuiltinAdmission(key).visit(entry.value);
    for (const attr of entry.attributes) {
      new BuiltinAdmission(key + '.' + attr.id.name).visit(attr.value);
    }
  }
  return issues;
}

function collectKeys(source: string | readonly string[], customFunctions: ReadonlySet<string>): CatalogKeys {
  const resource = parseFtlSources(source, 'The catalog');
  const keys = new Set<string>();
  const duplicates = new Set<string>();
  const declaredIds = new Set<string>();
  const declaredKeys = new Set<string>();
  const parseErrors: string[] = [];
  const numericIssues: Omit<CatalogIssue, 'locale'>[] = collectPatternAdmissionIssues(resource);
  numericIssues.push(...checkBuiltinCalls(resource, customFunctions));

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
    }
    for (const attr of entry.attributes) {
      const key = `${id}.${attr.id.name}`;
      add(key);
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

  const customFunctions = new Set(options.customFunctions);
  const reference = collectKeys(toFluentSource(catalogs[referenceLocale]), customFunctions);
  const referenceSchemas = resolveCallerSchemas(reference.graph, referenceLocale);
  const referenceKeys = [...reference.keys].sort();
  const issues: CatalogIssue[] = [];

  // Hold only the reference graph and the current locale, not every graph
  // and expanded schema for an entire multilingual catalog at once.
  for (const locale of locales) {
    const current = locale === referenceLocale
      ? reference
      : collectKeys(toFluentSource(catalogs[locale]), customFunctions);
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

import { effectiveMessages, parseFtlSources } from "./ftl-parse.js";
import { Visitor } from "@fluent/syntax";
import { toFluentSource } from "./catalog.js";
class PatternReferences extends Visitor {
  references = /* @__PURE__ */ new Set();
  variables = /* @__PURE__ */ new Set();
  visitMessageReference(node) {
    this.references.add(node.id.name + (node.attribute ? "." + node.attribute.name : ""));
    this.genericVisit(node);
  }
  visitTermReference(node) {
    this.references.add("-" + node.id.name + (node.attribute ? "." + node.attribute.name : ""));
    this.genericVisit(node);
  }
  visitVariableReference(node) {
    this.variables.add(node.id.name);
    this.genericVisit(node);
  }
}
function buildReferenceGraph(resource) {
  const graph = /* @__PURE__ */ new Map();
  const add = (key, pattern) => {
    const refs = new PatternReferences();
    refs.visit(pattern);
    graph.set(key, refs);
  };
  const terms = /* @__PURE__ */ new Map();
  for (const entry of resource.body) {
    if (entry.type === "Term") terms.set(entry.id.name, entry);
  }
  for (const entry of effectiveMessages(resource).values()) {
    if (entry.value) add(entry.id.name, entry.value);
    for (const attr of entry.attributes) add(entry.id.name + "." + attr.id.name, attr.value);
  }
  for (const [id, term] of terms) {
    add("-" + id, term.value);
    for (const attr of term.attributes) add("-" + id + "." + attr.id.name, attr.value);
  }
  return graph;
}
function checkReferences(graph, locale) {
  const issues = [];
  for (const [key, refs] of graph) {
    for (const target of refs.references) {
      if (!graph.has(target)) {
        issues.push({
          kind: "missing-reference",
          locale,
          key,
          message: `"${key}" references "${target}", which has no matching value or attribute in this catalog.`
        });
      }
    }
  }
  const active = /* @__PURE__ */ new Set();
  const complete = /* @__PURE__ */ new Set();
  for (const key of graph.keys()) {
    if (complete.has(key)) continue;
    const stack = [{ key, edges: graph.get(key).references.values() }];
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
          kind: "cyclic-reference",
          locale,
          key: current.key,
          message: `Potential cyclic reference: "${current.key}" references active ancestor "${target}".`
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
function callerVariables(graph, key) {
  const variables = /* @__PURE__ */ new Set();
  const visited = /* @__PURE__ */ new Set([key]);
  const queue = [key];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const node = graph.get(queue[cursor]);
    if (!node) continue;
    for (const variable of node.variables) variables.add(variable);
    for (const target of node.references) {
      if (target.startsWith("-") || visited.has(target)) continue;
      visited.add(target);
      queue.push(target);
    }
  }
  return variables;
}
function decimalIdentity(raw) {
  const negative = raw.startsWith("-");
  const unsigned = negative ? raw.slice(1) : raw;
  const [mantissa, exponent = "0"] = unsigned.toLowerCase().split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  const integral = point <= 0 ? "0" : digits.slice(0, point).padEnd(point, "0");
  const fractional = point <= 0 ? "0".repeat(-point) + digits : digits.slice(point);
  const i = integral.replace(/^0+/, "");
  const f = fractional.replace(/0+$/, "");
  return (negative && (i || f) ? "-" : "") + (i || "0") + "." + f;
}
class NumericAdmission extends Visitor {
  constructor(key, issues) {
    super();
    this.key = key;
    this.issues = issues;
  }
  key;
  issues;
  visitNumberLiteral(node) {
    const raw = node.value;
    const number = Number(raw);
    if (raw.length > 256 || !Number.isFinite(number) || Number.isInteger(number) && !Number.isSafeInteger(number) || (raw.split(".")[1]?.length ?? 0) > 19 || decimalIdentity(raw) !== decimalIdentity(String(number))) {
      this.issues.push({
        kind: "invalid-number",
        key: this.key,
        message: '"' + this.key + '" contains a numeric literal outside the exact Fluent numeric domain.'
      });
    }
  }
  visitSelectExpression(node) {
    const keys = /* @__PURE__ */ new Set();
    for (const variant of node.variants) {
      const identity = variant.key.type === "NumberLiteral" ? "number:" + String(Number(variant.key.value)) : "identifier:" + variant.key.name;
      if (keys.has(identity)) {
        this.issues.push({
          kind: "duplicate-variant",
          key: this.key,
          message: '"' + this.key + '" contains duplicate select variant keys.'
        });
      }
      keys.add(identity);
    }
    this.genericVisit(node);
  }
}
function collectKeys(source) {
  const resource = parseFtlSources(source, "The catalog");
  const keys = /* @__PURE__ */ new Set();
  const duplicates = /* @__PURE__ */ new Set();
  const declaredIds = /* @__PURE__ */ new Set();
  const declaredKeys = /* @__PURE__ */ new Set();
  const parseErrors = [];
  const numericIssues = [];
  const add = (key) => {
    if (declaredKeys.has(key)) duplicates.add(key);
    declaredKeys.add(key);
  };
  for (const entry of resource.body) {
    if (entry.type === "Junk") {
      parseErrors.push(entry.content.split("\n")[0].slice(0, 120));
      continue;
    }
    if (entry.type !== "Message" && entry.type !== "Term") continue;
    const id = (entry.type === "Term" ? "-" : "") + entry.id.name;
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
  for (const entry of effectiveMessages(resource).values()) {
    if (entry.value) keys.add(entry.id.name);
    for (const attr of entry.attributes) keys.add(`${entry.id.name}.${attr.id.name}`);
  }
  return { keys, duplicates: [...duplicates], parseErrors, numericIssues, graph: buildReferenceGraph(resource) };
}
function checkCatalogs(catalogs, options = {}) {
  const locales = Object.keys(catalogs);
  if (locales.length === 0) {
    return { referenceLocale: "", locales: [], issues: [], keyCount: 0 };
  }
  const referenceLocale = options.referenceLocale ?? locales[0];
  if (!Object.prototype.hasOwnProperty.call(catalogs, referenceLocale)) {
    throw new Error(
      `[next-fluent] Reference locale "${referenceLocale}" is not part of the checked catalogs (${locales.join(", ")}).`
    );
  }
  const parsed = /* @__PURE__ */ new Map();
  for (const locale of locales) {
    const source = toFluentSource(catalogs[locale]);
    parsed.set(
      locale,
      collectKeys(source)
    );
  }
  const reference = parsed.get(referenceLocale);
  const issues = [];
  for (const locale of locales) {
    const current = parsed.get(locale);
    for (const error of current.parseErrors) {
      issues.push({
        kind: "parse-error",
        locale,
        message: `Unparsable FTL: ${error}`
      });
    }
    for (const key of current.duplicates) {
      issues.push({
        kind: "duplicate",
        locale,
        key,
        // `addResource({ allowOverrides: true })` is what the runtime uses, and
        // it keeps the *last* definition — matching `typegen`, which also lets
        // the last one win. Saying "first" pointed translators at the wrong
        // entry to delete.
        message: `"${key}" is defined more than once; Fluent keeps the last definition.`
      });
    }
    for (const issue of current.numericIssues) issues.push({ ...issue, locale });
    issues.push(...checkReferences(current.graph, locale));
    if (locale === referenceLocale) continue;
    for (const key of [...reference.keys].sort()) {
      if (!current.keys.has(key)) {
        issues.push({ kind: "missing", locale, key, message: `"${key}" is missing.` });
        continue;
      }
      const expected = callerVariables(reference.graph, key);
      const added = [...callerVariables(current.graph, key)].filter((name) => !expected.has(name)).sort();
      if (added.length > 0) {
        issues.push({
          kind: "argument-mismatch",
          locale,
          key,
          message: `"${key}" requires additional variable(s) not present in ${referenceLocale}: ${added.map((name) => "$" + name).join(", ")}.`
        });
      }
    }
    if (options.reportExtra !== false) {
      for (const key of [...current.keys].sort()) {
        if (!reference.keys.has(key)) {
          issues.push({ kind: "extra", locale, key, message: `"${key}" does not exist in ${referenceLocale}.` });
        }
      }
    }
  }
  return { referenceLocale, locales, issues, keyCount: reference.keys.size };
}
function formatCheckReport(report) {
  if (report.locales.length === 0) return "[next-fluent] No catalogs to check.";
  const lines = [
    `[next-fluent] Checked ${report.locales.length} catalog(s) against "${report.referenceLocale}" (${report.keyCount} keys).`
  ];
  if (report.issues.length === 0) {
    lines.push("[next-fluent] No issues found.");
    return lines.join("\n");
  }
  const byLocale = /* @__PURE__ */ new Map();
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
  return lines.join("\n");
}
export {
  checkCatalogs,
  formatCheckReport
};

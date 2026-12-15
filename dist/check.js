import { effectiveMessages, parseFtlSources, buildReferenceGraph, resolveCallerSchemas, collectPatternAdmissionIssues } from "./ftl-parse.js";
import { Visitor } from "@fluent/syntax";
import { FluentNumber } from "@fluent/bundle";
import { createDefaultFunctions } from "./functions.js";
import { toFluentSource } from "./catalog.js";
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
function checkBuiltinCalls(resource, customFunctions) {
  const issues = [];
  const defaults = createDefaultFunctions("en");
  const probes = /* @__PURE__ */ new Map();
  const dimensionStyle = (node) => {
    if (node.id.name === "CURRENCY") return "currency";
    if (node.id.name === "PERCENT") return "percent";
    if (node.id.name === "UNIT") return "unit";
    if (node.id.name === "RELATIVETIME") return "relative";
    if (node.id.name === "LIST") return "list";
    if (node.id.name !== "NUMBER") return void 0;
    const style = node.arguments.named.find((arg) => arg.name.name === "style")?.value;
    if (style?.type !== "StringLiteral") return void 0;
    const value = style.parse().value;
    return value === "currency" || value === "percent" || value === "unit" ? value : void 0;
  };
  class BuiltinAdmission extends Visitor {
    constructor(key) {
      super();
      this.key = key;
    }
    key;
    visitFunctionReference(node) {
      const name = node.id.name;
      if (Object.hasOwn(defaults, name) && !customFunctions.has(name)) {
        const { positional, named } = node.arguments;
        if (name === "LIST") {
          if (positional.length > 32 || positional.some((item) => item.type === "NumberLiteral" || item.type === "FunctionReference") || named.some((arg) => arg.value.type !== "StringLiteral")) {
            this.report(name);
          } else {
            const options = /* @__PURE__ */ Object.create(null);
            for (const arg of named) {
              if (arg.value.type === "StringLiteral") options[arg.name.name] = arg.value.parse().value;
            }
            try {
              defaults[name](positional.map((item) => item.type === "StringLiteral" ? item.parse().value : ""), options);
            } catch {
              this.report(name);
            }
          }
        } else if (positional.length !== 1) {
          this.report(name);
        } else {
          const input = positional[0];
          const literal = input.type === "NumberLiteral" || input.type === "StringLiteral";
          const inner = input.type === "FunctionReference" ? input.id.name : void 0;
          const knownInner = inner !== void 0 && Object.hasOwn(defaults, inner) && !customFunctions.has(inner);
          if (knownInner && (input.type === "FunctionReference" && dimensionStyle(input) !== void 0 || inner === "DATETIME" && name !== "DATETIME")) {
            this.report(name);
            this.genericVisit(node);
            return;
          }
          if (literal || named.length > 0 || name === "CURRENCY" || name === "UNIT" || name === "RELATIVETIME") {
            const toValue = (value) => value.type === "NumberLiteral" ? new FluentNumber(Number(value.value), { minimumFractionDigits: value.value.split(".")[1]?.length ?? 0 }) : value.parse().value;
            const args = [literal ? toValue(input) : dimensionStyle(node) === "currency" ? "1.00" : new FluentNumber(name === "DATETIME" ? 0 : 1)];
            const options = /* @__PURE__ */ Object.create(null);
            for (const arg of named) options[arg.name.name] = toValue(arg.value);
            const signature = JSON.stringify([name, literal ? input.value : null, named.map((arg) => [arg.name.name, arg.value.type, arg.value.value]), literal ? input.type : null]);
            let valid = probes.get(signature);
            if (valid === void 0) {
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
    visitSelectExpression(node) {
      const selector = node.selector;
      if (selector.type === "FunctionReference" && (selector.id.name === "DATETIME" || dimensionStyle(selector) !== void 0) && !customFunctions.has(selector.id.name)) {
        this.report(selector.id.name);
      }
      this.genericVisit(node);
    }
    report(name) {
      issues.push({
        kind: "invalid-function",
        key: this.key,
        message: '"' + this.key + '" contains invalid ' + name + " arguments or explicit options."
      });
    }
  }
  for (const entry of resource.body) {
    if (entry.type !== "Message" && entry.type !== "Term") continue;
    const key = (entry.type === "Term" ? "-" : "") + entry.id.name;
    if (entry.value) new BuiltinAdmission(key).visit(entry.value);
    for (const attr of entry.attributes) {
      new BuiltinAdmission(key + "." + attr.id.name).visit(attr.value);
    }
  }
  return issues;
}
function collectKeys(source, customFunctions) {
  const resource = parseFtlSources(source, "The catalog");
  const keys = /* @__PURE__ */ new Set();
  const duplicates = /* @__PURE__ */ new Set();
  const declaredIds = /* @__PURE__ */ new Set();
  const declaredKeys = /* @__PURE__ */ new Set();
  const parseErrors = [];
  const numericIssues = collectPatternAdmissionIssues(resource);
  numericIssues.push(...checkBuiltinCalls(resource, customFunctions));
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
    }
    for (const attr of entry.attributes) {
      const key = `${id}.${attr.id.name}`;
      add(key);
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
  const customFunctions = new Set(options.customFunctions);
  const reference = collectKeys(toFluentSource(catalogs[referenceLocale]), customFunctions);
  const referenceSchemas = resolveCallerSchemas(reference.graph, referenceLocale);
  const referenceKeys = [...reference.keys].sort();
  const issues = [];
  for (const locale of locales) {
    const current = locale === referenceLocale ? reference : collectKeys(toFluentSource(catalogs[locale]), customFunctions);
    const currentSchemas = locale === referenceLocale ? referenceSchemas : resolveCallerSchemas(current.graph, locale);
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
    for (const key of referenceKeys) {
      if (!current.keys.has(key)) {
        issues.push({ kind: "missing", locale, key, message: `"${key}" is missing.` });
        continue;
      }
      const expected = referenceSchemas.get(key);
      const added = [...currentSchemas.get(key)].filter((name) => !expected.has(name)).sort();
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

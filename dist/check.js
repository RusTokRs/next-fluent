import { effectiveMessages, parseFtlSources } from "./ftl-parse.js";
import { findCatalogReferenceProblems } from "./catalog-references.js";
import { toFluentSource } from "./catalog.js";
function collectKeys(source) {
  const resource = parseFtlSources(source, "The catalog");
  const keys = /* @__PURE__ */ new Set();
  const duplicates = /* @__PURE__ */ new Set();
  const declaredIds = /* @__PURE__ */ new Set();
  const declaredTermIds = /* @__PURE__ */ new Set();
  const declaredKeys = /* @__PURE__ */ new Set();
  const parseErrors = [];
  const add = (key) => {
    if (declaredKeys.has(key)) duplicates.add(key);
    declaredKeys.add(key);
  };
  for (const entry of resource.body) {
    if (entry.type === "Junk") {
      parseErrors.push(entry.content.split("\n")[0].slice(0, 120));
      continue;
    }
    if (entry.type === "Term") {
      if (declaredTermIds.has(entry.id.name)) duplicates.add("-" + entry.id.name);
      declaredTermIds.add(entry.id.name);
      continue;
    }
    if (entry.type !== "Message") continue;
    if (declaredIds.has(entry.id.name)) duplicates.add(entry.id.name);
    declaredIds.add(entry.id.name);
    if (entry.value) add(entry.id.name);
    for (const attr of entry.attributes) add(`${entry.id.name}.${attr.id.name}`);
  }
  for (const entry of effectiveMessages(resource).values()) {
    if (entry.value) keys.add(entry.id.name);
    for (const attr of entry.attributes) keys.add(`${entry.id.name}.${attr.id.name}`);
  }
  return {
    keys,
    duplicates: [...duplicates],
    parseErrors,
    referenceProblems: findCatalogReferenceProblems(resource)
  };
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
    for (const problem of current.referenceProblems) {
      issues.push({
        kind: "missing-reference",
        locale,
        key: problem.sourceId,
        message: problem.message
      });
    }
    if (locale === referenceLocale) continue;
    for (const key of [...reference.keys].sort()) {
      if (!current.keys.has(key)) {
        issues.push({ kind: "missing", locale, key, message: `"${key}" is missing.` });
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

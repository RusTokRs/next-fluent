import { compileTrustedHosts, matchConfiguredLocale, validateLocalePrefix } from "./utils.js";
import { hasUnsafePathSegment } from "./path-safety.js";
function isPlainRecord(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function isPathnames(value) {
  if (!isPlainRecord(value)) return false;
  for (const mapped of Object.values(value)) {
    if (typeof mapped === "string") continue;
    if (!isPlainRecord(mapped) || Object.values(mapped).some((item) => typeof item !== "string")) {
      return false;
    }
  }
  return true;
}
function isSafePathnameTemplate(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || // eslint-disable-next-line no-control-regex -- reject control characters in route templates
  /[?#\\\u0000-\u001f\u007f]/.test(value)) return false;
  if (value === "/") return true;
  if (value.endsWith("/")) return false;
  return value.slice(1).split("/").every(Boolean) && !hasUnsafePathSegment(value);
}
function routeParamValue(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") {
    return String(value);
  }
  if (!Array.isArray(value)) return void 0;
  const result = [];
  for (const item of value) {
    if (typeof item === "string") result.push(item);
    else if (typeof item === "number" || typeof item === "bigint" || typeof item === "boolean") {
      result.push(String(item));
    } else {
      return void 0;
    }
  }
  return result;
}
function segments(path) {
  return path.split("/").filter(Boolean);
}
function parameter(segment) {
  let match = /^\[\[\.\.\.([A-Za-z][A-Za-z\d_]*)\]\]$/.exec(segment);
  if (match) return { name: match[1], kind: "optional" };
  match = /^\[\.\.\.([A-Za-z][A-Za-z\d_]*)\]$/.exec(segment);
  if (match) return { name: match[1], kind: "many" };
  match = /^\[([A-Za-z][A-Za-z\d_]*)\]$/.exec(segment);
  return match ? { name: match[1], kind: "one" } : null;
}
function decode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
function matchTemplate(template, pathname) {
  const pattern = segments(template);
  const actual = segments(pathname);
  const params = {};
  let index = 0;
  for (let i = 0; i < pattern.length; i++) {
    const part = pattern[i];
    const variable = parameter(part);
    if (variable?.kind === "many" || variable?.kind === "optional") {
      if (i !== pattern.length - 1) return null;
      const rest = actual.slice(index).map(decode);
      if (variable.kind === "many" && rest.length === 0) return null;
      params[variable.name] = rest;
      index = actual.length;
      break;
    }
    if (index >= actual.length) return null;
    if (variable) params[variable.name] = decode(actual[index]);
    else if (decode(part) !== decode(actual[index])) return null;
    index++;
  }
  return index === actual.length ? params : null;
}
function specificity(template) {
  return segments(template).map((part) => {
    const kind = parameter(part)?.kind;
    return kind === "optional" ? "1" : kind === "many" ? "2" : kind === "one" ? "3" : "4";
  }).join("") + "5";
}
function externalTemplate(internal, locale, pathnames) {
  const mapped = pathnames && Object.hasOwn(pathnames, internal) ? pathnames[internal] : void 0;
  if (typeof mapped === "string") return mapped;
  return mapped && Object.hasOwn(mapped, locale) ? mapped[locale] ?? internal : internal;
}
function findInternalPath(pathname, locale, pathnames, allowExplicitTemplate = true) {
  if (!pathnames) return null;
  const entries = Object.keys(pathnames);
  const actualSegments = segments(pathname);
  const isExplicitTemplate = (template) => {
    const templateSegments = segments(template);
    return templateSegments.length === actualSegments.length && templateSegments.some((segment) => parameter(segment) !== null) && templateSegments.every((segment, index) => segment === actualSegments[index]);
  };
  if (allowExplicitTemplate) {
    for (const internal of entries) {
      if (isExplicitTemplate(externalTemplate(internal, locale, pathnames))) {
        return { template: internal, params: {} };
      }
    }
    for (const internal of entries) {
      if (isExplicitTemplate(internal)) return { template: internal, params: {} };
    }
  }
  for (const localized of [true, false]) {
    let best = null;
    let bestRank = "";
    for (const internal of entries) {
      const template = localized ? externalTemplate(internal, locale, pathnames) : internal;
      const params = matchTemplate(template, pathname);
      if (!params) continue;
      const rank = template === pathname ? "6" : specificity(template);
      if (rank > bestRank) {
        best = { template: internal, params };
        bestRank = rank;
      }
    }
    if (best) return best;
  }
  return null;
}
function assertValidRouteParameterSegment(value, name) {
  if (value === "" || value.split("/").some((part) => part === "." || part === "..") || value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(`[next-fluent] Invalid route parameter segment "${name}".`);
  }
}
function renderTemplate(template, params) {
  const result = [];
  for (const part of segments(template)) {
    const variable = parameter(part);
    if (!variable) {
      result.push(part);
      continue;
    }
    const value = Object.hasOwn(params, variable.name) ? params[variable.name] : void 0;
    if (value === void 0) {
      if (variable.kind === "optional") continue;
      throw new Error(`[next-fluent] Missing route parameter: ${variable.name}`);
    }
    if (variable.kind === "one") {
      if (Array.isArray(value)) throw new Error(`[next-fluent] Expected one route parameter: ${variable.name}`);
      assertValidRouteParameterSegment(value, variable.name);
      result.push(encodeURIComponent(value));
    } else {
      const list = Array.isArray(value) ? value : [value];
      if (variable.kind === "many" && list.length === 0) {
        throw new Error(`[next-fluent] Missing route parameter: ${variable.name}`);
      }
      for (const item of list) assertValidRouteParameterSegment(item, variable.name);
      result.push(...list.map(encodeURIComponent));
    }
  }
  return `/${result.join("/")}`;
}
function localizePath(pathname, sourceLocale, targetLocale, pathnames, query, locales, allowExplicitTemplate = true) {
  const match = findInternalPath(pathname, sourceLocale, pathnames, allowExplicitTemplate) ?? findInternalPath(pathname, targetLocale, pathnames, allowExplicitTemplate) ?? locales?.map((locale) => findInternalPath(pathname, locale, pathnames, allowExplicitTemplate)).find(Boolean);
  if (!match) return { pathname, consumed: [] };
  const params = { ...match.params };
  for (const [name, value] of Object.entries(query ?? {})) {
    const normalized = routeParamValue(value);
    if (normalized !== void 0) {
      params[name] = normalized;
    }
  }
  const target = externalTemplate(match.template, targetLocale, pathnames);
  const consumed = /* @__PURE__ */ new Set();
  for (const part of segments(target)) {
    const variable = parameter(part);
    if (!variable) continue;
    const value = Object.hasOwn(params, variable.name) ? params[variable.name] : void 0;
    if (value !== void 0 && !(Array.isArray(value) && value.length === 0)) {
      consumed.add(variable.name);
    }
  }
  return { pathname: renderTemplate(target, params), consumed: [...consumed] };
}
function rewriteLocalizedPath(pathname, locale, pathnames) {
  const match = findInternalPath(pathname, locale, pathnames, false);
  if (!match) return pathname;
  const result = renderTemplate(match.template, match.params);
  return pathname.length > 1 && pathname.endsWith("/") && !result.endsWith("/") ? `${result}/` : result;
}
function routeParameterSignature(template) {
  const parts = segments(template);
  const names = /* @__PURE__ */ new Set();
  const result = [];
  for (let index = 0; index < parts.length; index++) {
    const variable = parameter(parts[index]);
    if (!variable) continue;
    if (names.has(variable.name)) {
      throw new Error(`[next-fluent] Duplicate route parameter "${variable.name}" in pathname template: ${template}.`);
    }
    if (variable.kind !== "one" && index !== parts.length - 1) {
      throw new Error(`[next-fluent] Catch-all route parameter "${variable.name}" must be the final segment in pathname template: ${template}.`);
    }
    names.add(variable.name);
    result.push(`${variable.name}:${variable.kind}`);
  }
  return result.sort();
}
function validatePathnames(locales, pathnames) {
  if (pathnames === void 0) return;
  if (!isPathnames(pathnames)) {
    throw new Error("[next-fluent] Pathnames must be a plain object mapping internal paths to localized path templates.");
  }
  for (const internal of Object.keys(pathnames)) {
    const mapped = pathnames[internal];
    const externalPaths = typeof mapped === "string" ? [mapped] : Object.values(mapped);
    if (!isSafePathnameTemplate(internal) || externalPaths.some((external) => !isSafePathnameTemplate(external))) {
      throw new Error(
        "[next-fluent] Pathnames must be internal absolute paths without query, hash, backslashes, control characters, repeated separators or traversal segments."
      );
    }
  }
  for (const locale of locales) {
    const seen = /* @__PURE__ */ new Set();
    for (const internal of Object.keys(pathnames)) {
      const external = externalTemplate(internal, locale, pathnames);
      const key = JSON.stringify(segments(external).map((part) => {
        const variable = parameter(part);
        return variable ? ["param", variable.kind] : ["static", decode(part).toLowerCase()];
      }));
      if (seen.has(key)) throw new Error("[next-fluent] Duplicate pathname for " + locale + ": " + external);
      seen.add(key);
      const internalParams = routeParameterSignature(internal);
      const externalParams = routeParameterSignature(external);
      if (internalParams.join() !== externalParams.join()) {
        throw new Error("[next-fluent] Route parameters differ for " + internal + " (" + locale + ") (names or kinds).");
      }
    }
  }
}
function validateRouteEnvironment(locales, domains, basePath) {
  if (basePath !== void 0 && basePath !== "" && (!isSafePathnameTemplate(basePath) || basePath === "/")) {
    throw new Error("[next-fluent] basePath must be an absolute path without a trailing slash.");
  }
  const seen = /* @__PURE__ */ new Map();
  for (const entry of domains ?? []) {
    let hostPattern;
    try {
      hostPattern = compileTrustedHosts([entry.domain])?.[0];
    } catch {
      throw new Error(`[next-fluent] Invalid domain: ${entry.domain}`);
    }
    if (!hostPattern || hostPattern.wildcard) {
      throw new Error(`[next-fluent] Invalid domain: ${entry.domain}`);
    }
    const ports = hostPattern.port === void 0 ? [80, 443] : [hostPattern.port];
    const existing = seen.get(hostPattern.hostname) ?? /* @__PURE__ */ new Set();
    if (ports.some((port) => existing.has(port))) {
      throw new Error(`[next-fluent] Duplicate domain: ${entry.domain}`);
    }
    for (const port of ports) existing.add(port);
    seen.set(hostPattern.hostname, existing);
    const domainLocales = entry.locales ?? [entry.defaultLocale];
    if (!matchConfiguredLocale(entry.defaultLocale, domainLocales)) {
      throw new Error(`[next-fluent] Domain defaultLocale must be in its locales: ${entry.domain}`);
    }
    const canonicalLocales = domainLocales.map((locale) => {
      const supported = matchConfiguredLocale(locale, locales);
      if (!supported) throw new Error(`[next-fluent] Unsupported domain locale: ${locale}`);
      return supported;
    });
    if (new Set(canonicalLocales).size !== canonicalLocales.length) {
      throw new Error(`[next-fluent] Duplicate domain locale identity: ${entry.domain}`);
    }
    validateLocalePrefix(canonicalLocales, entry.localePrefix);
  }
}
export {
  externalTemplate,
  findInternalPath,
  localizePath,
  renderTemplate,
  rewriteLocalizedPath,
  validatePathnames,
  validateRouteEnvironment
};

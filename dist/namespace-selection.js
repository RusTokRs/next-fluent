function hasControlCharacters(namespace) {
  return /[\u0000-\u001f\u007f]/.test(namespace);
}
function isSafeNamespaceName(namespace) {
  return namespace.length > 0 && namespace !== "." && namespace !== ".." && !namespace.includes("/") && !namespace.includes("\\") && !namespace.includes(":");
}
const INVALID_NAMESPACE = '[next-fluent] "namespace" must contain non-empty, path-safe namespace names.';
function normalizeNamespaceSelection(value) {
  if (value === void 0) return void 0;
  if (typeof value === "string") {
    if (hasControlCharacters(value)) throw new TypeError(INVALID_NAMESPACE);
    const namespace = value.trim();
    if (namespace === "") return void 0;
    if (!isSafeNamespaceName(namespace)) throw new TypeError(INVALID_NAMESPACE);
    return namespace;
  }
  if (!Array.isArray(value) || value.length === 0) throw new TypeError(INVALID_NAMESPACE);
  const entries = value;
  const snapshot = [];
  const seen = /* @__PURE__ */ new Set();
  for (let index = 0; index < entries.length; index++) {
    if (!Object.hasOwn(entries, index)) {
      throw new TypeError('[next-fluent] "namespace" must not be a sparse array.');
    }
    const rawNamespace = entries[index];
    if (typeof rawNamespace !== "string" || hasControlCharacters(rawNamespace)) {
      throw new TypeError(INVALID_NAMESPACE);
    }
    const namespace = rawNamespace.trim();
    if (!isSafeNamespaceName(namespace)) {
      throw new TypeError(INVALID_NAMESPACE);
    }
    if (!seen.has(namespace)) {
      seen.add(namespace);
      snapshot.push(namespace);
    }
  }
  return Object.freeze(snapshot);
}
function namespaceSelectionCacheKey(value) {
  const normalized = normalizeNamespaceSelection(value);
  return normalized === void 0 ? "" : JSON.stringify(normalized);
}
function namespaceSelectionFromCacheKey(key) {
  if (key === "") return void 0;
  return normalizeNamespaceSelection(JSON.parse(key));
}
function namespaceSelectionToArray(value) {
  const normalized = normalizeNamespaceSelection(value);
  if (normalized === void 0) return void 0;
  return typeof normalized === "string" ? [normalized] : normalized;
}
export {
  namespaceSelectionCacheKey,
  namespaceSelectionFromCacheKey,
  namespaceSelectionToArray,
  normalizeNamespaceSelection
};

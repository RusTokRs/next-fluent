import type { NamespaceSelection } from './types';

function hasControlCharacters(namespace: string): boolean {
  // eslint-disable-next-line no-control-regex -- reject control characters in loader path components
  return /[\u0000-\u001f\u007f]/.test(namespace);
}

function isSafeNamespaceName(namespace: string): boolean {
  return namespace.length > 0 && namespace !== '.' && namespace !== '..' &&
    !namespace.includes('/') && !namespace.includes('\\') && !namespace.includes(':');
}

const INVALID_NAMESPACE =
  '[next-fluent] "namespace" must contain non-empty, path-safe namespace names.';

/** Validate and snapshot a namespace selection before it reaches application code. */
export function normalizeNamespaceSelection(
  value: NamespaceSelection | undefined
): NamespaceSelection | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') {
    // Reject controls before trim() can erase them, including control-only input.
    if (hasControlCharacters(value)) throw new TypeError(INVALID_NAMESPACE);
    const namespace = value.trim();
    if (namespace === '') return undefined;
    if (!isSafeNamespaceName(namespace)) throw new TypeError(INVALID_NAMESPACE);
    return namespace;
  }
  if (!Array.isArray(value) || value.length === 0) throw new TypeError(INVALID_NAMESPACE);

  const entries: readonly unknown[] = value;
  const snapshot: string[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < entries.length; index++) {
    if (!Object.hasOwn(entries, index)) {
      throw new TypeError('[next-fluent] "namespace" must not be a sparse array.');
    }
    const rawNamespace = entries[index];
    if (typeof rawNamespace !== 'string' || hasControlCharacters(rawNamespace)) {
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

/** Stable cache identity for a loader's namespace selection. */
export function namespaceSelectionCacheKey(value: NamespaceSelection | undefined): string {
  const normalized = normalizeNamespaceSelection(value);
  return normalized === undefined ? '' : JSON.stringify(normalized);
}

/** Restore a normalized selection from the opaque cache key. */
export function namespaceSelectionFromCacheKey(key: string): NamespaceSelection | undefined {
  if (key === '') return undefined;
  return normalizeNamespaceSelection(JSON.parse(key) as NamespaceSelection);
}

/** Convert a normalized selection to the list used by catalog pruning. */
export function namespaceSelectionToArray(
  value: NamespaceSelection | undefined
): readonly string[] | undefined {
  const normalized = normalizeNamespaceSelection(value);
  if (normalized === undefined) return undefined;
  return typeof normalized === 'string' ? [normalized] : normalized;
}

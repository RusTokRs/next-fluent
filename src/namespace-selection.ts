import type { NamespaceSelection } from './types';

const INVALID_NAMESPACE =
  '[next-fluent] "namespace" must be a non-empty string or a non-empty array of non-empty strings.';

/** Validate and snapshot a namespace selection before it reaches application code. */
export function normalizeNamespaceSelection(
  value: NamespaceSelection | undefined
): NamespaceSelection | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') return value === '' ? undefined : value;
  if (!Array.isArray(value) || value.length === 0) throw new TypeError(INVALID_NAMESPACE);

  const entries: readonly unknown[] = value;
  const snapshot: string[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < entries.length; index++) {
    if (!Object.hasOwn(entries, index)) {
      throw new TypeError('[next-fluent] "namespace" must not be a sparse array.');
    }
    const namespace = entries[index];
    if (typeof namespace !== 'string' || namespace.length === 0) {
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

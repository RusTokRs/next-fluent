import type { NamespaceSelection } from './types.js';
/** Validate and snapshot a namespace selection before it reaches application code. */
export declare function normalizeNamespaceSelection(value: NamespaceSelection | undefined): NamespaceSelection | undefined;
/** Stable cache identity for a loader's namespace selection. */
export declare function namespaceSelectionCacheKey(value: NamespaceSelection | undefined): string;
/** Restore a normalized selection from the opaque cache key. */
export declare function namespaceSelectionFromCacheKey(key: string): NamespaceSelection | undefined;
/** Convert a normalized selection to the list used by catalog pruning. */
export declare function namespaceSelectionToArray(value: NamespaceSelection | undefined): readonly string[] | undefined;

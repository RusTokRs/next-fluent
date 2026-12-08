/** Reads a catalog file, converting JSON catalogs into FTL source. */
export declare function readCatalog(file: string): string;
/**
 * Reads one .ftl or .json catalog beneath a trusted root directory.
 *
 * Pass each path component separately so traversal segments cannot be erased
 * by an earlier path.join(). Symlinks are supported only when their resolved
 * target remains inside the root; external symlinks are rejected.
 */
export declare function readCatalogFromRoot(root: string, ...segments: string[]): Promise<string>;

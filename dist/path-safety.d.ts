/**
 * Reject encoded traversal, separators, backslashes and control bytes in
 * individual URL path segments. Callers validate their path-level delimiters
 * and leading/trailing slash policy separately.
 */
export declare function hasUnsafePathSegment(path: string, allowEncodedSlash?: boolean): boolean;

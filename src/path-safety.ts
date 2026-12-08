/**
 * Reject encoded traversal, separators, backslashes and control bytes in
 * individual URL path segments. Callers validate their path-level delimiters
 * and leading/trailing slash policy separately.
 */
export function hasUnsafePathSegment(path: string, allowEncodedSlash = false): boolean {
  return path.split('/').some((segment) => {
    try {
      const decoded = decodeURIComponent(segment);
      // Encoded separators are permitted in navigation hrefs, but they
      // must not smuggle dot segments across a later decode/split boundary.
      return decoded.split('/').some((part) => part === '.' || part === '..') ||
        (!allowEncodedSlash && decoded.includes('/')) ||
        decoded.includes('\\') ||
        // eslint-disable-next-line no-control-regex -- reject control characters after URL decoding
        /[\u0000-\u001f\u007f]/.test(decoded);
    } catch {
      return true;
    }
  });
}

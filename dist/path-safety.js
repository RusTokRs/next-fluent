function hasUnsafePathSegment(path, allowEncodedSlash = false) {
  return path.split("/").some((segment) => {
    try {
      const decoded = decodeURIComponent(segment);
      return decoded.split("/").some((part) => part === "." || part === "..") || !allowEncodedSlash && decoded.includes("/") || decoded.includes("\\") || // eslint-disable-next-line no-control-regex -- reject control characters after URL decoding
      /[\u0000-\u001f\u007f]/.test(decoded);
    } catch {
      return true;
    }
  });
}
export {
  hasUnsafePathSegment
};

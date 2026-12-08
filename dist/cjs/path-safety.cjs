"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var path_safety_exports = {};
__export(path_safety_exports, {
  hasUnsafePathSegment: () => hasUnsafePathSegment
});
module.exports = __toCommonJS(path_safety_exports);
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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  hasUnsafePathSegment
});

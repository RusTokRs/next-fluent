"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var catalog_reader_exports = {};
__export(catalog_reader_exports, {
  readCatalog: () => readCatalog,
  readCatalogFromRoot: () => readCatalogFromRoot
});
module.exports = __toCommonJS(catalog_reader_exports);
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_path = __toESM(require("node:path"), 1);
var import_catalog = require("./catalog.cjs");
const CATALOG_EXTENSIONS = [".ftl", ".json"];
function hasControlCharacters(value) {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}
function parseCatalogContent(file, content) {
  const raw = (0, import_catalog.stripCatalogBom)(content);
  if (!file.toLowerCase().endsWith(".json")) return raw;
  try {
    const parsed = JSON.parse(raw);
    return (0, import_catalog.jsonToFluent)(parsed);
  } catch (error) {
    throw new Error(
      "[next-fluent] Cannot read the catalog " + file + ": " + (error instanceof Error ? error.message : String(error))
    );
  }
}
function readCatalog(file) {
  return parseCatalogContent(file, import_node_fs.default.readFileSync(file, "utf8"));
}
async function readCatalogFromRoot(root, ...segments) {
  if (typeof root !== "string" || root.trim() === "") {
    throw new TypeError("[next-fluent] Catalog root must be a non-empty directory path.");
  }
  if (segments.length === 0 || segments.some(
    (segment) => typeof segment !== "string" || segment.length === 0 || segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\") || segment.includes(":") || segment.endsWith(".") || segment.endsWith(" ") || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment) || import_node_path.default.isAbsolute(segment) || import_node_path.default.win32.isAbsolute(segment) || import_node_path.default.win32.parse(segment).root !== "" || hasControlCharacters(segment)
  )) {
    throw new TypeError(
      "[next-fluent] Catalog path components must be non-empty, path-safe single segments."
    );
  }
  const extension = import_node_path.default.extname(segments[segments.length - 1]).toLowerCase();
  if (!CATALOG_EXTENSIONS.includes(extension)) {
    throw new TypeError("[next-fluent] Catalog files must use the .ftl or .json extension.");
  }
  let rootRealPath;
  try {
    rootRealPath = await import_node_fs.default.promises.realpath(root);
    if (!(await import_node_fs.default.promises.stat(rootRealPath)).isDirectory()) throw new Error("not a directory");
  } catch (error) {
    throw new Error("[next-fluent] Catalog root is missing, unreadable or not a directory: " + root, {
      cause: error
    });
  }
  const candidate = import_node_path.default.resolve(rootRealPath, ...segments);
  const isWithinRoot = (target) => {
    const relative = import_node_path.default.relative(rootRealPath, target);
    return relative !== "" && relative !== ".." && !relative.startsWith(".." + import_node_path.default.sep) && !import_node_path.default.isAbsolute(relative);
  };
  if (!isWithinRoot(candidate)) {
    throw new Error("[next-fluent] Catalog path resolves outside the catalog root.");
  }
  let realPath;
  try {
    realPath = await import_node_fs.default.promises.realpath(candidate);
  } catch (error) {
    throw new Error(
      '[next-fluent] Cannot resolve catalog file "' + segments.join("/") + '" under "' + root + '".',
      { cause: error }
    );
  }
  if (!isWithinRoot(realPath)) {
    throw new Error("[next-fluent] Catalog symlink resolves outside the catalog root: " + segments.join("/"));
  }
  let descriptor;
  try {
    if (!(await import_node_fs.default.promises.stat(realPath)).isFile()) throw new Error("not a regular file");
    const noFollow = process.platform === "win32" ? 0 : import_node_fs.default.constants.O_NOFOLLOW ?? 0;
    const nonBlock = process.platform === "win32" ? 0 : import_node_fs.default.constants.O_NONBLOCK ?? 0;
    descriptor = await import_node_fs.default.promises.open(realPath, import_node_fs.default.constants.O_RDONLY | noFollow | nonBlock);
    if (!(await descriptor.stat()).isFile()) throw new Error("not a regular file");
    const content = await descriptor.readFile({ encoding: "utf8" });
    return parseCatalogContent(candidate, content);
  } catch (error) {
    throw new Error(
      '[next-fluent] Cannot read catalog file "' + segments.join("/") + '" safely beneath "' + root + '".',
      { cause: error }
    );
  } finally {
    if (descriptor !== void 0) await descriptor.close();
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  readCatalog,
  readCatalogFromRoot
});

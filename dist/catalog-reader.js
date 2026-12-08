import fs from "node:fs";
import path from "node:path";
import { jsonToFluent, stripCatalogBom } from "./catalog.js";
const CATALOG_EXTENSIONS = [".ftl", ".json"];
function hasControlCharacters(value) {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}
function parseCatalogContent(file, content) {
  const raw = stripCatalogBom(content);
  if (!file.toLowerCase().endsWith(".json")) return raw;
  try {
    const parsed = JSON.parse(raw);
    return jsonToFluent(parsed);
  } catch (error) {
    throw new Error(
      "[next-fluent] Cannot read the catalog " + file + ": " + (error instanceof Error ? error.message : String(error))
    );
  }
}
function readCatalog(file) {
  return parseCatalogContent(file, fs.readFileSync(file, "utf8"));
}
async function readCatalogFromRoot(root, ...segments) {
  if (typeof root !== "string" || root.trim() === "") {
    throw new TypeError("[next-fluent] Catalog root must be a non-empty directory path.");
  }
  if (segments.length === 0 || segments.some(
    (segment) => typeof segment !== "string" || segment.length === 0 || segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\") || segment.includes(":") || segment.endsWith(".") || segment.endsWith(" ") || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment) || path.isAbsolute(segment) || path.win32.isAbsolute(segment) || path.win32.parse(segment).root !== "" || hasControlCharacters(segment)
  )) {
    throw new TypeError(
      "[next-fluent] Catalog path components must be non-empty, path-safe single segments."
    );
  }
  const extension = path.extname(segments[segments.length - 1]).toLowerCase();
  if (!CATALOG_EXTENSIONS.includes(extension)) {
    throw new TypeError("[next-fluent] Catalog files must use the .ftl or .json extension.");
  }
  let rootRealPath;
  try {
    rootRealPath = await fs.promises.realpath(root);
    if (!(await fs.promises.stat(rootRealPath)).isDirectory()) throw new Error("not a directory");
  } catch (error) {
    throw new Error("[next-fluent] Catalog root is missing, unreadable or not a directory: " + root, {
      cause: error
    });
  }
  const candidate = path.resolve(rootRealPath, ...segments);
  const isWithinRoot = (target) => {
    const relative = path.relative(rootRealPath, target);
    return relative !== "" && relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
  };
  if (!isWithinRoot(candidate)) {
    throw new Error("[next-fluent] Catalog path resolves outside the catalog root.");
  }
  let realPath;
  try {
    realPath = await fs.promises.realpath(candidate);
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
    if (!(await fs.promises.stat(realPath)).isFile()) throw new Error("not a regular file");
    const noFollow = process.platform === "win32" ? 0 : fs.constants.O_NOFOLLOW ?? 0;
    const nonBlock = process.platform === "win32" ? 0 : fs.constants.O_NONBLOCK ?? 0;
    descriptor = await fs.promises.open(realPath, fs.constants.O_RDONLY | noFollow | nonBlock);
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
export {
  readCatalog,
  readCatalogFromRoot
};

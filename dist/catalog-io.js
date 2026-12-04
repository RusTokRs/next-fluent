import fs from "node:fs";
import path from "node:path";
import { jsonToFluent, stripCatalogBom } from "./catalog.js";
import { generateTypeDeclarations } from "./typegen.js";
import { canonicalizeLocale } from "./utils.js";
const CATALOG_EXTENSIONS = [".ftl", ".json"];
const DEFAULT_CATALOG_DIRS = ["messages", "locales", "src/messages", "src/locales"];
function isCatalogFile(name) {
  return CATALOG_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext));
}
function collectCatalogFiles(target) {
  if (!fs.existsSync(target)) return [];
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) return isCatalogFile(path.basename(target)) ? [target] : [];
  const files = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      try {
        isFile = fs.statSync(full).isFile();
      } catch {
        continue;
      }
      isDir = false;
    }
    if (isDir) files.push(...collectCatalogFiles(full));
    else if (isFile && isCatalogFile(entry.name)) files.push(full);
  }
  return files.sort();
}
function readCatalog(file) {
  const raw = stripCatalogBom(fs.readFileSync(file, "utf8"));
  if (!file.toLowerCase().endsWith(".json")) return raw;
  try {
    const parsed = JSON.parse(raw);
    return jsonToFluent(parsed);
  } catch (error) {
    throw new Error(
      `[next-fluent] Cannot read the catalog ${file}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
function localeFromCatalogName(name) {
  const direct = canonicalizeLocale(name);
  if (direct) return direct;
  for (let index = name.length - 1; index > 0; index--) {
    const separator = name[index];
    if (separator !== "-" && separator !== "_" && separator !== ".") continue;
    const candidate = canonicalizeLocale(name.slice(0, index));
    if (candidate) return candidate;
  }
  return name;
}
function readCatalogsByLocale(dir) {
  const catalogs = /* @__PURE__ */ Object.create(null);
  const root = path.resolve(dir);
  for (const file of collectCatalogFiles(dir)) {
    const relative = path.relative(root, path.resolve(file));
    const segments = relative.split(path.sep);
    const top = segments[0];
    const locale = segments.length > 1 ? localeFromCatalogName(top) : localeFromCatalogName(path.basename(top, path.extname(top)));
    (catalogs[locale] ??= []).push(readCatalog(file));
  }
  return catalogs;
}
const SKIPPED_SOURCE_DIRS = /* @__PURE__ */ new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "out",
  "build",
  "coverage",
  ".turbo"
]);
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".mdx"];
const DECLARATION_FILE = /\.d\.[cm]?ts$/;
function realPathOrNull(target) {
  try {
    return fs.realpathSync(target);
  } catch {
    return null;
  }
}
function collectSourceFiles(dir) {
  const found = [];
  const visitedDirs = /* @__PURE__ */ new Set();
  const seenFiles = /* @__PURE__ */ new Set();
  const walk = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const full = path.join(current, entry.name);
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        try {
          const linked = fs.statSync(full);
          isFile = linked.isFile();
          isDir = linked.isDirectory();
        } catch {
          continue;
        }
      }
      if (isDir) {
        if (SKIPPED_SOURCE_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        const real2 = realPathOrNull(full);
        if (real2 === null || visitedDirs.has(real2)) continue;
        visitedDirs.add(real2);
        walk(full);
        continue;
      }
      if (!isFile) continue;
      if (DECLARATION_FILE.test(entry.name)) continue;
      if (!SOURCE_EXTENSIONS.includes(path.extname(entry.name))) continue;
      const real = realPathOrNull(full);
      if (real !== null) {
        if (seenFiles.has(real)) continue;
        seenFiles.add(real);
      }
      found.push(full);
    }
  };
  const root = realPathOrNull(dir);
  if (root !== null) visitedDirs.add(root);
  walk(dir);
  return found;
}
function physicalPath(value) {
  const absolute = path.resolve(value);
  try {
    return fs.realpathSync.native(absolute);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    if (fs.lstatSync(absolute, { throwIfNoEntry: false })) throw error;
    const parent = path.dirname(absolute);
    if (parent === absolute) throw error;
    return path.join(physicalPath(parent), path.basename(absolute));
  }
}
function pathKey(value) {
  return path.normalize(value).toLowerCase();
}
function fileIdentity(value) {
  const stats = fs.statSync(value, { bigint: true, throwIfNoEntry: false });
  if (!stats) return null;
  if (!stats.isFile()) {
    throw new Error("[next-fluent] Type generation output must be a regular file: " + value);
  }
  return stats.ino === 0n ? null : `${stats.dev}:${stats.ino}`;
}
function validateTypegenOutput(inputFiles, output) {
  if (/\.(?:ftl|json)$/i.test(output)) {
    throw new Error(
      "[next-fluent] Type generation output must not be a catalog (.ftl or .json): " + output
    );
  }
  const sourcePaths = new Set(inputFiles.map((file) => pathKey(physicalPath(file))));
  const sourceIds = /* @__PURE__ */ new Set();
  for (const file of inputFiles) {
    const identity = fileIdentity(file);
    if (identity !== null) sourceIds.add(identity);
  }
  const destinationPath = physicalPath(output);
  const destinationKey = pathKey(destinationPath);
  const destinationId = fileIdentity(output);
  if (sourcePaths.has(destinationKey) || destinationId !== null && sourceIds.has(destinationId)) {
    throw new Error(
      "[next-fluent] Type generation output would overwrite an input catalog: " + output
    );
  }
}
function writeTypegenAtomically(inputFiles, output, content) {
  const destination = physicalPath(output);
  validateTypegenOutput(inputFiles, destination);
  const directory = path.dirname(destination);
  const temporaryDirectory = fs.mkdtempSync(path.join(directory, ".next-fluent-typegen-"));
  const temporaryFile = path.join(temporaryDirectory, "declarations.tmp");
  try {
    fs.writeFileSync(temporaryFile, content, { encoding: "utf8", flag: "wx" });
    if (fs.existsSync(destination)) {
      const previousStats = fs.statSync(destination);
      fs.chmodSync(temporaryFile, previousStats.mode & 511);
    }
    fs.renameSync(temporaryFile, destination);
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}
function assertCatalogInput(input) {
  try {
    const stats = fs.statSync(input);
    if (stats.isDirectory() || stats.isFile() && isCatalogFile(path.basename(input))) return;
  } catch (error) {
    throw new Error("[next-fluent] Catalog input is missing or unreadable: " + input, { cause: error });
  }
  throw new Error("[next-fluent] Catalog input must be a directory or a .ftl/.json file: " + input);
}
function writeTypeDeclarations(input, output) {
  assertCatalogInput(input);
  const files = collectCatalogFiles(input);
  assertCatalogInput(input);
  validateTypegenOutput(files, output);
  const content = generateTypeDeclarations(files.map(readCatalog));
  const previous = fs.existsSync(output) ? fs.readFileSync(output, "utf8") : null;
  if (previous === content) return { files, changed: false, output };
  fs.mkdirSync(path.dirname(output), { recursive: true });
  writeTypegenAtomically(files, output, content);
  return { files, changed: true, output };
}
function catalogSnapshot(input) {
  try {
    const targetStats = fs.statSync(input);
    const isDirectory = targetStats.isDirectory();
    if (!isDirectory && !(targetStats.isFile() && isCatalogFile(path.basename(input)))) {
      return null;
    }
    const files = isDirectory ? collectCatalogFiles(input) : [input];
    const root = isDirectory ? input : path.dirname(input);
    return files.map((file) => {
      const stats = fs.statSync(file);
      return path.relative(root, file) + ":" + stats.mtimeMs + ":" + stats.ctimeMs + ":" + stats.size + ":" + stats.ino;
    }).sort().join("|");
  } catch {
    return null;
  }
}
function normalizeWatcherError(error) {
  if (error instanceof Error) return error;
  return new Error(typeof error === "string" ? error : "Unknown catalog watcher error");
}
function watchCatalogs(input, output, handlers = {}) {
  const intervalMs = handlers.intervalMs ?? 300;
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1 || intervalMs > 2147483647) {
    throw new RangeError(
      "[next-fluent] watchCatalogs intervalMs must be an integer between 1 and 2147483647."
    );
  }
  let timer;
  let poller;
  let watcher;
  let targetUnavailable = false;
  let stopped = false;
  const reportUnavailable = () => {
    if (targetUnavailable) return;
    targetUnavailable = true;
    handlers.onError?.(
      new Error(
        "[next-fluent] Cannot watch " + input + ": directory is missing or unreadable, or catalog file is not yet available."
      )
    );
  };
  const ensureWatchTarget = () => {
    try {
      const stats2 = fs.statSync(input);
      if (stats2.isDirectory() || stats2.isFile() && isCatalogFile(path.basename(input))) {
        targetUnavailable = false;
        return true;
      }
    } catch {
    }
    reportUnavailable();
    return false;
  };
  const regenerate = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (stopped || !ensureWatchTarget()) return;
      try {
        const result = writeTypeDeclarations(input, output);
        if (result.changed) handlers.onUpdate?.(result);
      } catch (error) {
        handlers.onError?.(normalizeWatcherError(error));
      }
    }, 50);
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    if (poller) clearInterval(poller);
    watcher?.close();
  };
  const startPolling = (initialSignature2) => {
    if (poller || stopped) return;
    let signature = initialSignature2;
    if (signature === null) reportUnavailable();
    poller = setInterval(() => {
      if (stopped) return;
      const next = catalogSnapshot(input);
      if (next === null) {
        reportUnavailable();
        return;
      }
      if (targetUnavailable) {
        targetUnavailable = false;
        signature = next;
        regenerate();
        return;
      }
      if (next !== signature) {
        signature = next;
        regenerate();
      }
    }, intervalMs);
    if (handlers.unref) poller.unref?.();
  };
  let stats;
  try {
    stats = fs.statSync(input);
  } catch {
    stats = void 0;
  }
  if (stats && !stats.isDirectory() && !(stats.isFile() && isCatalogFile(path.basename(input)))) {
    handlers.onError?.(
      new Error("[next-fluent] Cannot watch " + input + ": input must be a directory or a .ftl/.json file.")
    );
    return stop;
  }
  const initialSignature = catalogSnapshot(input);
  if (initialSignature === null) reportUnavailable();
  if (handlers.unref || !stats?.isDirectory() || initialSignature === null) {
    startPolling(initialSignature);
    return stop;
  }
  try {
    watcher = fs.watch(input, { recursive: true }, (eventType) => {
      if (stopped) return;
      if (eventType === "rename") {
        watcher?.close();
        startPolling(catalogSnapshot(input));
        regenerate();
        return;
      }
      if (!ensureWatchTarget()) {
        watcher?.close();
        startPolling(catalogSnapshot(input));
        return;
      }
      regenerate();
    });
  } catch (error) {
    handlers.onError?.(normalizeWatcherError(error));
    startPolling(catalogSnapshot(input));
    return stop;
  }
  watcher.on("error", (error) => {
    if (stopped) return;
    handlers.onError?.(error);
    watcher?.close();
    startPolling(catalogSnapshot(input));
  });
  return stop;
}
export {
  CATALOG_EXTENSIONS,
  DEFAULT_CATALOG_DIRS,
  collectCatalogFiles,
  collectSourceFiles,
  isCatalogFile,
  localeFromCatalogName,
  readCatalog,
  readCatalogsByLocale,
  watchCatalogs,
  writeTypeDeclarations
};

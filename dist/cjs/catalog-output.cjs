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
var catalog_output_exports = {};
__export(catalog_output_exports, {
  validateCatalogOutputs: () => validateCatalogOutputs,
  validateTypegenCatalogOutput: () => validateTypegenCatalogOutput,
  writePseudoOutputsTransactionally: () => writePseudoOutputsTransactionally,
  writeTypegenCatalogOutput: () => writeTypegenCatalogOutput
});
module.exports = __toCommonJS(catalog_output_exports);
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_path = __toESM(require("node:path"), 1);
const UNSUPPORTED_HARD_LINK_CODES = /* @__PURE__ */ new Set([
  "EACCES",
  "EMLINK",
  "ENOSYS",
  "ENOTSUP",
  "EOPNOTSUPP",
  "EPERM",
  "EXDEV"
]);
function physicalPath(value) {
  const absolute = import_node_path.default.resolve(value);
  try {
    return import_node_fs.default.realpathSync.native(absolute);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    if (import_node_fs.default.lstatSync(absolute, { throwIfNoEntry: false })) throw error;
    const parent = import_node_path.default.dirname(absolute);
    if (parent === absolute) throw error;
    return import_node_path.default.join(physicalPath(parent), import_node_path.default.basename(absolute));
  }
}
function pathKey(value) {
  return import_node_path.default.normalize(value).toLowerCase();
}
function fileIdentity(value, description) {
  const stats = import_node_fs.default.statSync(value, { bigint: true, throwIfNoEntry: false });
  if (!stats) return null;
  if (!stats.isFile()) {
    throw new Error("[next-fluent] " + description + " must be a regular file: " + value);
  }
  return stats.ino === 0n ? null : stats.dev.toString() + ":" + stats.ino.toString();
}
function isInside(root, target) {
  const relative = import_node_path.default.relative(pathKey(root), pathKey(target));
  return relative === "" || relative !== ".." && !relative.startsWith(".." + import_node_path.default.sep) && !import_node_path.default.isAbsolute(relative);
}
function validateCatalogOutputs(files, destinations, inputDirectory, label) {
  const sourcePaths = new Set(files.map((file) => pathKey(physicalPath(file))));
  const sourceIds = /* @__PURE__ */ new Set();
  for (const file of files) {
    const identity = fileIdentity(file, "Catalog input");
    if (identity !== null) sourceIds.add(identity);
  }
  const destinationPaths = /* @__PURE__ */ new Set();
  const destinationIds = /* @__PURE__ */ new Set();
  const physicalInput = inputDirectory ? physicalPath(inputDirectory) : null;
  const outputDescription = label === "typegen" ? "Type generation output" : "Pseudo output";
  const outputSubject = label === "typegen" ? "[next-fluent] Type generation output" : "--output";
  for (const dest of destinations) {
    const actual = physicalPath(dest);
    const key = pathKey(actual);
    const identity = fileIdentity(dest, outputDescription);
    if (sourcePaths.has(key) || identity !== null && sourceIds.has(identity)) {
      const guidance = label === "pseudo" ? inputDirectory ? ". Choose a different output directory." : ". Choose a different output path." : "";
      throw new Error(outputSubject + " would overwrite an input catalog: " + dest + guidance);
    }
    if (destinationPaths.has(key) || identity !== null && destinationIds.has(identity)) {
      throw new Error("Multiple catalogs map to the same " + label + " output: " + dest);
    }
    for (const previous of destinationPaths) {
      if (isInside(previous, key) || isInside(key, previous)) {
        throw new Error(
          "Output paths overlap and cannot be committed together: " + previous + " and " + dest
        );
      }
    }
    if (inputDirectory && physicalInput && (isInside(inputDirectory, import_node_path.default.resolve(dest)) || isInside(physicalInput, actual))) {
      throw new Error("--output must be outside the input directory: " + inputDirectory);
    }
    destinationPaths.add(key);
    if (identity !== null) destinationIds.add(identity);
  }
}
function validateTypegenCatalogOutput(inputFiles, output) {
  const destination = physicalPath(output);
  validateCatalogOutputs(inputFiles, [destination], null, "typegen");
  if (/\.(?:ftl|json)$/i.test(destination)) {
    throw new Error(
      "[next-fluent] Type generation output must not be a catalog (.ftl or .json): " + output
    );
  }
}
function stageCatalogOutput(destination, content, directoryPrefix, stageFileName) {
  const previousStats = import_node_fs.default.lstatSync(destination, { throwIfNoEntry: false });
  const temporaryDirectory = import_node_fs.default.mkdtempSync(import_node_path.default.join(import_node_path.default.dirname(destination), directoryPrefix));
  const stage = {
    destination,
    temporaryDirectory,
    stageFile: import_node_path.default.join(temporaryDirectory, stageFileName),
    backupFile: import_node_path.default.join(temporaryDirectory, "catalog.backup"),
    previousStats
  };
  try {
    import_node_fs.default.writeFileSync(stage.stageFile, content, { encoding: "utf8", flag: "wx" });
    if (previousStats?.isFile()) {
      import_node_fs.default.chmodSync(stage.stageFile, previousStats.mode & 511);
    }
    return stage;
  } catch (error) {
    try {
      import_node_fs.default.rmSync(temporaryDirectory, { recursive: true, force: true });
    } catch (cleanupError) {
      const detail = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
      console.warn(
        "[next-fluent] Could not clean up failed catalog staging directory at " + temporaryDirectory + ": " + detail
      );
    }
    throw error;
  }
}
function cleanupCatalogOutputStage(stage) {
  import_node_fs.default.rmSync(stage.temporaryDirectory, { recursive: true, force: true });
}
function replaceCatalogOutputStage(stage) {
  import_node_fs.default.renameSync(stage.stageFile, stage.destination);
}
function writeCatalogFileAtomically(destination, content, directoryPrefix, stageFileName) {
  const stage = stageCatalogOutput(destination, content, directoryPrefix, stageFileName);
  try {
    replaceCatalogOutputStage(stage);
  } finally {
    try {
      cleanupCatalogOutputStage(stage);
    } catch (error) {
      console.warn("[next-fluent] Could not clean up typegen staging directory at " + stage.temporaryDirectory + ": " + (error instanceof Error ? error.message : String(error)));
    }
  }
}
function writeTypegenCatalogOutput(inputFiles, output, content) {
  const destination = physicalPath(output);
  validateTypegenCatalogOutput(inputFiles, destination);
  writeCatalogFileAtomically(destination, content, ".next-fluent-typegen-", "declarations.tmp");
}
function pseudoPathExists(value) {
  return Boolean(value && import_node_fs.default.lstatSync(value, { throwIfNoEntry: false }));
}
function cleanupPseudoTransaction(entries) {
  for (const entry of entries) {
    if (!entry.stage) continue;
    try {
      cleanupCatalogOutputStage(entry.stage);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn(
        "[next-fluent] Could not clean up pseudo transaction files at " + entry.stage.temporaryDirectory + ": " + detail
      );
    }
  }
}
function writePseudoOutputsTransactionally(files, inputDirectory, generated) {
  const entries = [];
  try {
    for (const { dest, content } of generated) {
      entries.push({
        requestedDestination: dest,
        destination: physicalPath(dest),
        content,
        stage: null,
        hadPrevious: false,
        previousIdentity: null,
        stagedIdentity: null,
        installAttempted: false,
        installed: false
      });
    }
    const destinations = entries.map((entry) => entry.destination);
    validateCatalogOutputs(files, destinations, inputDirectory, "pseudo");
    for (const entry of entries) {
      import_node_fs.default.mkdirSync(import_node_path.default.dirname(entry.destination), { recursive: true });
      if (physicalPath(entry.requestedDestination) !== entry.destination) {
        throw new Error(
          "Pseudo output path changed while preparing catalogs: " + entry.requestedDestination
        );
      }
    }
    validateCatalogOutputs(files, destinations, inputDirectory, "pseudo");
    for (const entry of entries) {
      entry.stage = stageCatalogOutput(
        entry.destination,
        entry.content,
        ".next-fluent-pseudo-",
        "catalog.tmp"
      );
      entry.hadPrevious = Boolean(entry.stage.previousStats);
      entry.previousIdentity = entry.hadPrevious ? fileIdentity(entry.destination, "Pseudo output") : null;
      entry.stagedIdentity = fileIdentity(entry.stage.stageFile, "Staged pseudo output");
    }
    validateCatalogOutputs(files, destinations, inputDirectory, "pseudo");
    for (const entry of entries) {
      const stage = entry.stage;
      if (!stage) throw new Error("Pseudo output was not staged: " + entry.destination);
      if (physicalPath(entry.requestedDestination) !== entry.destination) {
        throw new Error("Pseudo output path changed before commit: " + entry.requestedDestination);
      }
      const currentStats = import_node_fs.default.lstatSync(entry.destination, { throwIfNoEntry: false });
      if (Boolean(currentStats) !== entry.hadPrevious) {
        throw new Error("Pseudo output changed before commit: " + entry.destination);
      }
      if (entry.hadPrevious && entry.previousIdentity !== null && fileIdentity(entry.destination, "Pseudo output") !== entry.previousIdentity) {
        throw new Error("Pseudo output was replaced before commit: " + entry.destination);
      }
      if (entry.hadPrevious) {
        try {
          import_node_fs.default.linkSync(entry.destination, stage.backupFile);
        } catch (error) {
          const code = error.code;
          if (typeof code !== "string" || !UNSUPPORTED_HARD_LINK_CODES.has(code)) throw error;
          import_node_fs.default.copyFileSync(entry.destination, stage.backupFile, import_node_fs.default.constants.COPYFILE_EXCL);
          if (currentStats?.isFile()) {
            import_node_fs.default.chmodSync(stage.backupFile, currentStats.mode & 511);
          }
        }
      }
      entry.installAttempted = true;
      replaceCatalogOutputStage(stage);
      entry.installed = true;
    }
  } catch (error) {
    const rollbackErrors = [];
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      const stage = entry.stage;
      try {
        const stageExists = pseudoPathExists(stage?.stageFile);
        const destinationExists = pseudoPathExists(entry.destination);
        const backupExists = pseudoPathExists(stage?.backupFile);
        const installed = entry.installed || entry.installAttempted && !stageExists && destinationExists;
        if (installed) {
          const current = import_node_fs.default.lstatSync(entry.destination, { throwIfNoEntry: false });
          if (!current?.isFile() || entry.stagedIdentity !== null && fileIdentity(entry.destination, "Pseudo output") !== entry.stagedIdentity || import_node_fs.default.readFileSync(entry.destination, "utf8") !== entry.content) {
            throw new Error("Pseudo output changed during rollback: " + entry.destination);
          }
          if (backupExists && stage) {
            import_node_fs.default.renameSync(stage.backupFile, entry.destination);
          } else {
            import_node_fs.default.unlinkSync(entry.destination);
          }
        } else if (backupExists && stage && !destinationExists) {
          throw new Error("Pseudo output disappeared during rollback: " + entry.destination);
        }
      } catch (rollbackError) {
        rollbackErrors.push(
          rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
        );
      }
    }
    if (rollbackErrors.length > 0) {
      const recoveryDirectories = entries.flatMap((entry) => {
        const stage = entry.stage;
        return stage && pseudoPathExists(stage.temporaryDirectory) ? [stage.temporaryDirectory] : [];
      });
      const original = error instanceof Error ? error.message : String(error);
      throw new Error(
        "Pseudo-localization failed: " + original + ". Rollback was incomplete: " + rollbackErrors.join("; ") + ". Recovery data was retained in: " + recoveryDirectories.join(", "),
        { cause: error }
      );
    }
    cleanupPseudoTransaction(entries);
    throw error;
  }
  cleanupPseudoTransaction(entries);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  validateCatalogOutputs,
  validateTypegenCatalogOutput,
  writePseudoOutputsTransactionally,
  writeTypegenCatalogOutput
});

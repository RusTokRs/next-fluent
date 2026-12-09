import fs from "node:fs";
import path from "node:path";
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
function fileIdentity(value, description) {
  const stats = fs.statSync(value, { bigint: true, throwIfNoEntry: false });
  if (!stats) return null;
  if (!stats.isFile()) {
    throw new Error("[next-fluent] " + description + " must be a regular file: " + value);
  }
  return stats.ino === 0n ? null : stats.dev.toString() + ":" + stats.ino.toString();
}
function isInside(root, target) {
  const relative = path.relative(pathKey(root), pathKey(target));
  return relative === "" || relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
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
    if (inputDirectory && physicalInput && (isInside(inputDirectory, path.resolve(dest)) || isInside(physicalInput, actual))) {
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
  const previousStats = fs.lstatSync(destination, { throwIfNoEntry: false });
  const temporaryDirectory = fs.mkdtempSync(path.join(path.dirname(destination), directoryPrefix));
  const stage = {
    destination,
    temporaryDirectory,
    stageFile: path.join(temporaryDirectory, stageFileName),
    backupFile: path.join(temporaryDirectory, "catalog.backup"),
    previousStats
  };
  try {
    fs.writeFileSync(stage.stageFile, content, { encoding: "utf8", flag: "wx" });
    if (previousStats?.isFile()) {
      fs.chmodSync(stage.stageFile, previousStats.mode & 511);
    }
    return stage;
  } catch (error) {
    try {
      fs.rmSync(temporaryDirectory, { recursive: true, force: true });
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
  fs.rmSync(stage.temporaryDirectory, { recursive: true, force: true });
}
function replaceCatalogOutputStage(stage) {
  fs.renameSync(stage.stageFile, stage.destination);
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
  return Boolean(value && fs.lstatSync(value, { throwIfNoEntry: false }));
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
      fs.mkdirSync(path.dirname(entry.destination), { recursive: true });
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
      const currentStats = fs.lstatSync(entry.destination, { throwIfNoEntry: false });
      if (Boolean(currentStats) !== entry.hadPrevious) {
        throw new Error("Pseudo output changed before commit: " + entry.destination);
      }
      if (entry.hadPrevious && entry.previousIdentity !== null && fileIdentity(entry.destination, "Pseudo output") !== entry.previousIdentity) {
        throw new Error("Pseudo output was replaced before commit: " + entry.destination);
      }
      if (entry.hadPrevious) {
        try {
          fs.linkSync(entry.destination, stage.backupFile);
        } catch (error) {
          const code = error.code;
          if (typeof code !== "string" || !UNSUPPORTED_HARD_LINK_CODES.has(code)) throw error;
          fs.copyFileSync(entry.destination, stage.backupFile, fs.constants.COPYFILE_EXCL);
          if (currentStats?.isFile()) {
            fs.chmodSync(stage.backupFile, currentStats.mode & 511);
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
          const current = fs.lstatSync(entry.destination, { throwIfNoEntry: false });
          if (!current?.isFile() || entry.stagedIdentity !== null && fileIdentity(entry.destination, "Pseudo output") !== entry.stagedIdentity || fs.readFileSync(entry.destination, "utf8") !== entry.content) {
            throw new Error("Pseudo output changed during rollback: " + entry.destination);
          }
          if (backupExists && stage) {
            fs.renameSync(stage.backupFile, entry.destination);
          } else {
            fs.unlinkSync(entry.destination);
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
export {
  validateCatalogOutputs,
  validateTypegenCatalogOutput,
  writePseudoOutputsTransactionally,
  writeTypegenCatalogOutput
};

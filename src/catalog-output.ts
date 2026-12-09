import fs from 'node:fs';
import type { Stats } from 'node:fs';
import path from 'node:path';

type CatalogOutputKind = 'pseudo' | 'typegen';

interface StagedCatalogOutput {
  destination: string;
  temporaryDirectory: string;
  stageFile: string;
  backupFile: string;
  previousStats: Stats | undefined;
}

interface PseudoOutputEntry {
  requestedDestination: string;
  destination: string;
  content: string;
  stage: StagedCatalogOutput | null;
  hadPrevious: boolean;
  previousIdentity: string | null;
  stagedIdentity: string | null;
  installAttempted: boolean;
  installed: boolean;
}

const UNSUPPORTED_HARD_LINK_CODES = new Set([
  'EACCES',
  'EMLINK',
  'ENOSYS',
  'ENOTSUP',
  'EOPNOTSUPP',
  'EPERM',
  'EXDEV',
]);

/**
 * Resolve existing symlinks, including symlinked parents. For a new path,
 * resolve the nearest existing parent and append missing components.
 * A dangling symlink is an error, not an ordinary missing destination.
 */
function physicalPath(value: string): string {
  const absolute = path.resolve(value);
  try {
    return fs.realpathSync.native(absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    if (fs.lstatSync(absolute, { throwIfNoEntry: false })) throw error;
    const parent = path.dirname(absolute);
    if (parent === absolute) throw error;
    return path.join(physicalPath(parent), path.basename(absolute));
  }
}

/** Conservative cross-platform path comparison, matching the CLI policy. */
function pathKey(value: string): string {
  return path.normalize(value).toLowerCase();
}

/** Identity of an existing regular file, including hard links. */
function fileIdentity(value: string, description: string): string | null {
  const stats = fs.statSync(value, { bigint: true, throwIfNoEntry: false });
  if (!stats) return null;
  if (!stats.isFile()) {
    throw new Error('[next-fluent] ' + description + ' must be a regular file: ' + value);
  }
  return stats.ino === 0n ? null : stats.dev.toString() + ':' + stats.ino.toString();
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(pathKey(root), pathKey(target));
  return relative === '' ||
    (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

/**
 * Shared physical-path and inode validation for typegen and pseudo output.
 * Keeping this in one Node-only module prevents the CLI and public writer from
 * drifting on symlink, hard-link, duplicate-output, and input-tree checks.
 */
export function validateCatalogOutputs(
  files: string[],
  destinations: string[],
  inputDirectory: string | null,
  label: CatalogOutputKind
): void {
  const sourcePaths = new Set(files.map((file) => pathKey(physicalPath(file))));
  const sourceIds = new Set<string>();
  for (const file of files) {
    const identity = fileIdentity(file, 'Catalog input');
    if (identity !== null) sourceIds.add(identity);
  }

  const destinationPaths = new Set<string>();
  const destinationIds = new Set<string>();
  const physicalInput = inputDirectory ? physicalPath(inputDirectory) : null;
  const outputDescription = label === 'typegen' ? 'Type generation output' : 'Pseudo output';
  const outputSubject = label === 'typegen' ? '[next-fluent] Type generation output' : '--output';

  for (const dest of destinations) {
    const actual = physicalPath(dest);
    const key = pathKey(actual);
    const identity = fileIdentity(dest, outputDescription);
    if (sourcePaths.has(key) || (identity !== null && sourceIds.has(identity))) {
      const guidance = label === 'pseudo'
        ? inputDirectory
          ? '. Choose a different output directory.'
          : '. Choose a different output path.'
        : '';
      throw new Error(outputSubject + ' would overwrite an input catalog: ' + dest + guidance);
    }
    if (destinationPaths.has(key) || (identity !== null && destinationIds.has(identity))) {
      throw new Error('Multiple catalogs map to the same ' + label + ' output: ' + dest);
    }
    for (const previous of destinationPaths) {
      if (isInside(previous, key) || isInside(key, previous)) {
        throw new Error(
          'Output paths overlap and cannot be committed together: ' + previous + ' and ' + dest
        );
      }
    }
    if (
      inputDirectory &&
      physicalInput &&
      (isInside(inputDirectory, path.resolve(dest)) || isInside(physicalInput, actual))
    ) {
      throw new Error('--output must be outside the input directory: ' + inputDirectory);
    }
    destinationPaths.add(key);
    if (identity !== null) destinationIds.add(identity);
  }
}

export function validateTypegenCatalogOutput(inputFiles: string[], output: string): void {
  const destination = physicalPath(output);
  validateCatalogOutputs(inputFiles, [destination], null, 'typegen');
  if (/\.(?:ftl|json)$/i.test(destination)) {
    throw new Error(
      '[next-fluent] Type generation output must not be a catalog (.ftl or .json): ' + output
    );
  }
}

/**
 * Stage one output beside its destination. Both typegen and pseudo use this
 * primitive, so they share exclusive temp-file creation, permission copying,
 * and same-filesystem rename semantics.
 */
function stageCatalogOutput(
  destination: string,
  content: string,
  directoryPrefix: string,
  stageFileName: string
): StagedCatalogOutput {
  const previousStats = fs.lstatSync(destination, { throwIfNoEntry: false });
  const temporaryDirectory = fs.mkdtempSync(path.join(path.dirname(destination), directoryPrefix));
  const stage: StagedCatalogOutput = {
    destination,
    temporaryDirectory,
    stageFile: path.join(temporaryDirectory, stageFileName),
    backupFile: path.join(temporaryDirectory, 'catalog.backup'),
    previousStats,
  };

  try {
    fs.writeFileSync(stage.stageFile, content, { encoding: 'utf8', flag: 'wx' });
    if (previousStats?.isFile()) {
      fs.chmodSync(stage.stageFile, previousStats.mode & 0o777);
    }
    return stage;
  } catch (error) {
    try {
      fs.rmSync(temporaryDirectory, { recursive: true, force: true });
    } catch (cleanupError) {
      const detail = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
      console.warn(
        '[next-fluent] Could not clean up failed catalog staging directory at ' +
          temporaryDirectory + ': ' + detail
      );
    }
    throw error;
  }
}

function cleanupCatalogOutputStage(stage: StagedCatalogOutput): void {
  fs.rmSync(stage.temporaryDirectory, { recursive: true, force: true });
}

function replaceCatalogOutputStage(stage: StagedCatalogOutput): void {
  fs.renameSync(stage.stageFile, stage.destination);
}

/** Shared single-file atomic replacement used by the typegen writer. */
function writeCatalogFileAtomically(
  destination: string,
  content: string,
  directoryPrefix: string,
  stageFileName: string
): void {
  const stage = stageCatalogOutput(destination, content, directoryPrefix, stageFileName);
  try {
    replaceCatalogOutputStage(stage);
  } finally {
    // Cleanup failure is secondary: never mask the original rename error or
    // report a successfully installed declaration as a failed write.
    try {
      cleanupCatalogOutputStage(stage);
    } catch (error) {
      console.warn('[next-fluent] Could not clean up typegen staging directory at ' +
        stage.temporaryDirectory + ': ' + (error instanceof Error ? error.message : String(error)));
    }
  }
}

export function writeTypegenCatalogOutput(
  inputFiles: string[],
  output: string,
  content: string
): void {
  const destination = physicalPath(output);
  validateTypegenCatalogOutput(inputFiles, destination);
  writeCatalogFileAtomically(destination, content, '.next-fluent-typegen-', 'declarations.tmp');
}

function pseudoPathExists(value: string | undefined): boolean {
  return Boolean(value && fs.lstatSync(value, { throwIfNoEntry: false }));
}

function cleanupPseudoTransaction(entries: PseudoOutputEntry[]): void {
  for (const entry of entries) {
    if (!entry.stage) continue;
    try {
      cleanupCatalogOutputStage(entry.stage);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn(
        '[next-fluent] Could not clean up pseudo transaction files at ' +
          entry.stage.temporaryDirectory + ': ' + detail
      );
    }
  }
}

/**
 * Stage every pseudo catalog before committing any of them. Existing outputs
 * are retained as same-filesystem backups until all replacements succeed.
 * If a later rename fails, earlier replacements are reversed in reverse order.
 *
 * This provides rollback for reported filesystem errors; it is not a crash-
 * atomic multi-file transaction. A process or machine crash during commit can
 * still leave a partially installed set and its recovery files.
 */
export function writePseudoOutputsTransactionally(
  files: string[],
  inputDirectory: string | null,
  generated: readonly { dest: string; content: string }[]
): void {
  const entries: PseudoOutputEntry[] = [];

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
        installed: false,
      });
    }

    const destinations = entries.map((entry) => entry.destination);
    validateCatalogOutputs(files, destinations, inputDirectory, 'pseudo');

    for (const entry of entries) {
      fs.mkdirSync(path.dirname(entry.destination), { recursive: true });
      if (physicalPath(entry.requestedDestination) !== entry.destination) {
        throw new Error(
          'Pseudo output path changed while preparing catalogs: ' + entry.requestedDestination
        );
      }
    }
    validateCatalogOutputs(files, destinations, inputDirectory, 'pseudo');

    for (const entry of entries) {
      entry.stage = stageCatalogOutput(
        entry.destination,
        entry.content,
        '.next-fluent-pseudo-',
        'catalog.tmp'
      );
      entry.hadPrevious = Boolean(entry.stage.previousStats);
      entry.previousIdentity = entry.hadPrevious
        ? fileIdentity(entry.destination, 'Pseudo output')
        : null;
      entry.stagedIdentity = fileIdentity(entry.stage.stageFile, 'Staged pseudo output');
    }

    validateCatalogOutputs(files, destinations, inputDirectory, 'pseudo');

    for (const entry of entries) {
      const stage = entry.stage;
      if (!stage) throw new Error('Pseudo output was not staged: ' + entry.destination);
      if (physicalPath(entry.requestedDestination) !== entry.destination) {
        throw new Error('Pseudo output path changed before commit: ' + entry.requestedDestination);
      }

      const currentStats = fs.lstatSync(entry.destination, { throwIfNoEntry: false });
      if (Boolean(currentStats) !== entry.hadPrevious) {
        throw new Error('Pseudo output changed before commit: ' + entry.destination);
      }
      if (
        entry.hadPrevious &&
        entry.previousIdentity !== null &&
        fileIdentity(entry.destination, 'Pseudo output') !== entry.previousIdentity
      ) {
        throw new Error('Pseudo output was replaced before commit: ' + entry.destination);
      }

      if (entry.hadPrevious) {
        try {
          fs.linkSync(entry.destination, stage.backupFile);
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (typeof code !== 'string' || !UNSUPPORTED_HARD_LINK_CODES.has(code)) throw error;
          fs.copyFileSync(entry.destination, stage.backupFile, fs.constants.COPYFILE_EXCL);
          if (currentStats?.isFile()) {
            fs.chmodSync(stage.backupFile, currentStats.mode & 0o777);
          }
        }
      }

      entry.installAttempted = true;
      replaceCatalogOutputStage(stage);
      entry.installed = true;
    }
  } catch (error) {
    const rollbackErrors: string[] = [];

    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      const stage = entry.stage;
      try {
        const stageExists = pseudoPathExists(stage?.stageFile);
        const destinationExists = pseudoPathExists(entry.destination);
        const backupExists = pseudoPathExists(stage?.backupFile);
        const installed =
          entry.installed ||
          (entry.installAttempted && !stageExists && destinationExists);

        // A failed commit does not grant ownership of another writer's file.
        // Only undo a replacement if the installed file is still ours and its
        // bytes have not changed. Retain recovery data on a conflict.
        if (installed) {
          const current = fs.lstatSync(entry.destination, { throwIfNoEntry: false });
          if (!current?.isFile() ||
              (entry.stagedIdentity !== null &&
                fileIdentity(entry.destination, 'Pseudo output') !== entry.stagedIdentity) ||
              fs.readFileSync(entry.destination, 'utf8') !== entry.content) {
            throw new Error('Pseudo output changed during rollback: ' + entry.destination);
          }
          if (backupExists && stage) {
            // Rename the backup directly over our installed file, avoiding a
            // gap in which a failed restore would leave no destination at all.
            fs.renameSync(stage.backupFile, entry.destination);
          } else {
            fs.unlinkSync(entry.destination);
          }
        } else if (backupExists && stage && !destinationExists) {
          throw new Error('Pseudo output disappeared during rollback: ' + entry.destination);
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
        return stage && pseudoPathExists(stage.temporaryDirectory)
          ? [stage.temporaryDirectory]
          : [];
      });
      const original = error instanceof Error ? error.message : String(error);
      throw new Error(
        'Pseudo-localization failed: ' + original +
          '. Rollback was incomplete: ' + rollbackErrors.join('; ') +
          '. Recovery data was retained in: ' + recoveryDirectories.join(', '),
        { cause: error }
      );
    }

    cleanupPseudoTransaction(entries);
    throw error;
  }

  cleanupPseudoTransaction(entries);
}

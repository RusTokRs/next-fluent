#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { pseudoLocalizeFtl } from '../dist/pseudo.js';
import { checkCatalogs, formatCheckReport } from '../dist/check.js';
import { analyzeUsage, formatUsageReport } from '../dist/usage.js';
import {
  collectCatalogFiles,
  collectSourceFiles,
  readCatalog,
  readCatalogsByLocale,
  watchCatalogs,
  writeTypeDeclarations,
  DEFAULT_CATALOG_DIRS,
} from '../dist/catalog-io.js';

const USAGE = `Usage:
  next-fluent typegen [--input <path>] [--output <path>] [--watch]
  next-fluent check   [--input <path>] [--reference <locale>] [--json]
                      [--usage] [--src <dir>] [--allow-unused] [--strict-usage]
  next-fluent pseudo  --input <path> --output <path>

Commands:
  typegen  Generate TypeScript declarations for message keys and arguments
  check    Compare every locale catalog against a reference locale.
           With --usage also report catalog keys no call site references
  pseudo   Generate pseudo-localized catalogs for layout testing

Options:
  -i, --input       Catalog file or directory (default: ./messages, ./locales or ./src/messages)
  -o, --output      Output .d.ts (typegen) or .ftl file/directory (pseudo)
  -r, --reference   Reference locale for "check" (default: first locale, sorted)
  -w, --watch       Regenerate on catalog changes (typegen)
      --json        Machine-readable output (check)
      --usage       Also analyze source code usage against the catalog (check)
      --src         Source directory to scan for --usage (default: app, src, pages or components)
      --ignore-unused <prefix>  Exempt a namespace from unused-key reporting (repeatable)
      --allow-unused  Do not report unused catalog keys
      --strict-usage  Make unused keys and dynamic call sites fail the command
  -h, --help        Show this help message`;

const DEFAULT_TYPEGEN_OUTPUT = 'next-fluent.d.ts';

/** Runs a step, turning thrown errors into a readable CLI failure. */
function runGuarded(step) {
  try {
    return step();
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}

/** Resolves `--input`, falling back to the conventional catalog directories. */
function resolveInputPath(explicit) {
  if (explicit) {
    const resolved = path.resolve(process.cwd(), explicit);
    if (!fs.existsSync(resolved)) {
      console.error(`Error: Input file or directory not found: ${resolved}`);
      process.exit(1);
    }
    return resolved;
  }
  for (const candidate of DEFAULT_CATALOG_DIRS) {
    const full = path.resolve(process.cwd(), candidate);
    if (fs.existsSync(full)) return full;
  }
  console.error(
    `Error: No catalog directory found. Looked for ${DEFAULT_CATALOG_DIRS.join(', ')} — or pass --input <path>.`
  );
  process.exit(1);
}

const argv = process.argv.slice(2);
const command = argv[0];

if (!command || argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(command ? 0 : 1);
}

if (!['typegen', 'check', 'pseudo'].includes(command)) {
  console.error(`Error: Unknown command "${command}".\n\n${USAGE}`);
  process.exit(1);
}

const options = {
  input: '',
  output: '',
  reference: '',
  watch: false,
  json: false,
  usage: false,
  src: '',
  allowUnused: false,
  strictUsage: false,
  ignoreUnused: [],
};

for (let i = 1; i < argv.length; i++) {
  const arg = argv[i];
  /**
   * Reads a flag's value. Returns `null` when this argument is not the flag, so
   * a flag that *is* known but has no value gets its own error instead of being
   * reported as an unknown option.
   */
  const take = (flag, short) => {
    const equals = arg.startsWith(`${flag}=`) || (short && arg.startsWith(`${short}=`));
    if (equals || arg === flag || (short && arg === short)) {
      const value = equals ? arg.slice(arg.indexOf('=') + 1) : argv[i + 1];
      if (!value || (!equals && value.startsWith('-'))) {
        console.error(`Error: "${arg}" requires a value.\n\n${USAGE}`);
        process.exit(1);
      }
      if (!equals) i++;
      return value;
    }
    return null;
  };

  const input = take('--input', '-i');
  if (input !== null) { options.input = input; continue; }
  const output = take('--output', '-o');
  if (output !== null) { options.output = output; continue; }
  const reference = take('--reference', '-r');
  if (reference !== null) { options.reference = reference; continue; }
  const src = take('--src');
  if (src !== null) { options.src = src; continue; }
  const ignoreUnused = take('--ignore-unused');
  if (ignoreUnused !== null) { options.ignoreUnused.push(ignoreUnused); continue; }
  if (arg === '--watch' || arg === '-w') { options.watch = true; continue; }
  if (arg === '--json') { options.json = true; continue; }
  if (arg === '--usage') { options.usage = true; continue; }
  if (arg === '--allow-unused') { options.allowUnused = true; continue; }
  if (arg === '--strict-usage') { options.strictUsage = true; continue; }
  if (arg === '--help' || arg === '-h') { console.log(USAGE); process.exit(0); }

  console.error(`Error: Unknown option "${arg}".\n\n${USAGE}`);
  process.exit(1);
}

if ((!options.usage || command !== 'check') &&
    (options.strictUsage || options.allowUnused || options.ignoreUnused.length || options.src)) {
  console.error('Error: --strict-usage, --allow-unused, --ignore-unused and --src require "check --usage".');
  process.exit(1);
}

const inputPath = resolveInputPath(options.input);

/**
 * Resolve aliases even when the leaf does not exist yet. A dangling symlink
 * must fail rather than be mistaken for an ordinary missing output path.
 */
function physicalPath(value) {
  const absolute = path.resolve(value);
  try {
    return fs.realpathSync.native(absolute);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (fs.lstatSync(absolute, { throwIfNoEntry: false })) throw error;
    const parent = path.dirname(absolute);
    if (parent === absolute) throw error;
    return path.join(physicalPath(parent), path.basename(absolute));
  }
}

function pathKey(value) {
  // Retain the existing cross-platform conservative case-folding policy.
  return path.normalize(value).toLowerCase();
}

function fileIdentity(value) {
  const stat = fs.statSync(value, { bigint: true, throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) throw new Error(`Expected a regular file: ${value}`);
  return stat.ino === 0n ? null : `${stat.dev}:${stat.ino}`;
}

function isInside(root, target) {
  const relative = path.relative(pathKey(root), pathKey(target));
  return relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

/** Preflight every destination against every input, including hard links. */
function validateOutputs(files, destinations, inputDirectory, label) {
  const sourcePaths = new Set(files.map((file) => pathKey(physicalPath(file))));
  const sourceIds = new Set(files.map(fileIdentity).filter((id) => id !== null));
  const destinationPaths = new Set();
  const destinationIds = new Set();
  const physicalInput = inputDirectory ? physicalPath(inputDirectory) : null;

  for (const dest of destinations) {
    const actual = physicalPath(dest);
    const key = pathKey(actual);
    const identity = fileIdentity(dest);
    if (sourcePaths.has(key) || (identity !== null && sourceIds.has(identity))) {
      const guidance = label === 'pseudo'
        ? inputDirectory
          ? ' Choose a different output directory.'
          : ' Choose a different output path.'
        : '';
      throw new Error(`--output would overwrite an input catalog: ${dest}.${guidance}`);
    }
    if (destinationPaths.has(key) || (identity !== null && destinationIds.has(identity))) {
      throw new Error(`Multiple catalogs map to the same ${label} output: ${dest}`);
    }
    if (physicalInput &&
        (isInside(inputDirectory, path.resolve(dest)) || isInside(physicalInput, actual))) {
      throw new Error(`--output must be outside the input directory: ${inputDirectory}`);
    }
    destinationPaths.add(key);
    if (identity !== null) destinationIds.add(identity);
  }
}

/**
 * Check whether a path currently names a filesystem entry, including a broken
 * symlink. lstat avoids following an output link during rollback.
 */
function pseudoPathExists(value) {
  return Boolean(value && fs.lstatSync(value, { throwIfNoEntry: false }));
}

/** Remove transaction staging directories without masking the original error. */
function cleanupPseudoTransaction(entries) {
  for (const entry of entries) {
    if (!entry.temporaryDirectory) continue;
    try {
      fs.rmSync(entry.temporaryDirectory, { recursive: true, force: true });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn(
        `[next-fluent] Could not clean up pseudo transaction files at ${entry.temporaryDirectory}: ${detail}`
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
function writePseudoOutputsTransactionally(files, inputDirectory, generated) {
  const entries = [];

  try {
    for (const { dest, content } of generated) {
      entries.push({
        requestedDestination: dest,
        destination: physicalPath(dest),
        content,
        temporaryDirectory: null,
        stageFile: null,
        backupFile: null,
        hadPrevious: false,
        previousIdentity: null,
        installAttempted: false,
        installed: false,
      });
    }

    const destinations = entries.map((entry) => entry.destination);
    // Validate physical paths before creating missing parents, so an aliased
    // output cannot cause mkdir to create directories inside an input tree.
    validateOutputs(files, destinations, inputDirectory, 'pseudo');

    for (const entry of entries) {
      fs.mkdirSync(path.dirname(entry.destination), { recursive: true });
      if (physicalPath(entry.requestedDestination) !== entry.destination) {
        throw new Error(
          `Pseudo output path changed while preparing catalogs: ${entry.requestedDestination}`
        );
      }
    }
    validateOutputs(files, destinations, inputDirectory, 'pseudo');

    // Stage all files first. A parse, permission, or disk error here leaves
    // every existing output untouched.
    for (const entry of entries) {
      const previousStats = fs.lstatSync(entry.destination, { throwIfNoEntry: false });
      entry.hadPrevious = Boolean(previousStats);
      entry.previousIdentity = entry.hadPrevious ? fileIdentity(entry.destination) : null;
      entry.temporaryDirectory = fs.mkdtempSync(
        path.join(path.dirname(entry.destination), '.next-fluent-pseudo-')
      );
      entry.stageFile = path.join(entry.temporaryDirectory, 'catalog.tmp');
      entry.backupFile = path.join(entry.temporaryDirectory, 'catalog.backup');

      fs.writeFileSync(entry.stageFile, entry.content, { encoding: 'utf8', flag: 'wx' });
      if (previousStats?.isFile()) {
        fs.chmodSync(entry.stageFile, previousStats.mode & 0o777);
      }
    }

    // Recheck the complete set after staging, then check each destination
    // again immediately before moving its original entry out of the way.
    validateOutputs(files, destinations, inputDirectory, 'pseudo');

    for (const entry of entries) {
      if (physicalPath(entry.requestedDestination) !== entry.destination) {
        throw new Error(
          `Pseudo output path changed before commit: ${entry.requestedDestination}`
        );
      }

      const currentStats = fs.lstatSync(entry.destination, { throwIfNoEntry: false });
      if (Boolean(currentStats) !== entry.hadPrevious) {
        throw new Error(`Pseudo output changed before commit: ${entry.destination}`);
      }
      if (
        entry.hadPrevious &&
        entry.previousIdentity !== null &&
        fileIdentity(entry.destination) !== entry.previousIdentity
      ) {
        throw new Error(`Pseudo output was replaced before commit: ${entry.destination}`);
      }

      if (entry.hadPrevious) {
        try {
          // A hard link keeps the exact original inode and metadata available
          // while rename atomically replaces the destination entry.
          fs.linkSync(entry.destination, entry.backupFile);
        } catch (error) {
          const unsupported = new Set([
            'EACCES',
            'EMLINK',
            'ENOSYS',
            'ENOTSUP',
            'EOPNOTSUPP',
            'EPERM',
            'EXDEV',
          ]);
          if (!unsupported.has(error.code)) throw error;
          fs.copyFileSync(entry.destination, entry.backupFile, fs.constants.COPYFILE_EXCL);
          fs.chmodSync(entry.backupFile, currentStats.mode & 0o777);
        }
      }

      entry.installAttempted = true;
      fs.renameSync(entry.stageFile, entry.destination);
      entry.installed = true;
    }
  } catch (error) {
    const rollbackErrors = [];

    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index];
      try {
        const stageExists = pseudoPathExists(entry.stageFile);
        const destinationExists = pseudoPathExists(entry.destination);
        const backupExists = pseudoPathExists(entry.backupFile);
        const installed =
          entry.installed ||
          (entry.installAttempted && !stageExists && destinationExists);

        if (installed && destinationExists) {
          fs.unlinkSync(entry.destination);
        }

        if (backupExists) {
          if (pseudoPathExists(entry.destination)) {
            if (installed) {
              throw new Error(
                `Cannot restore previous pseudo catalog because the destination is occupied: ${entry.destination}`
              );
            }
            // The staged rename did not happen, so the original destination
            // is still in place; the backup is redundant and will be cleaned.
          } else {
            fs.renameSync(entry.backupFile, entry.destination);
          }
        }
      } catch (rollbackError) {
        rollbackErrors.push(
          rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
        );
      }
    }

    if (rollbackErrors.length > 0) {
      const recoveryDirectories = entries
        .filter((entry) => entry.temporaryDirectory && pseudoPathExists(entry.temporaryDirectory))
        .map((entry) => entry.temporaryDirectory);
      const original = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Pseudo-localization failed: ${original}. Rollback was incomplete: ${rollbackErrors.join('; ')}. Recovery data was retained in: ${recoveryDirectories.join(', ')}`,
        { cause: error }
      );
    }

    cleanupPseudoTransaction(entries);
    throw error;
  }

  cleanupPseudoTransaction(entries);
}

// ---------------------------------------------------------------------------
// typegen
// ---------------------------------------------------------------------------

if (command === 'typegen') {
  const output = path.resolve(process.cwd(), options.output || DEFAULT_TYPEGEN_OUTPUT);
  const files = collectCatalogFiles(inputPath);
  if (files.length === 0) {
    console.error(`Error: No catalogs found in ${inputPath}.`);
    process.exit(1);
  }

  // A declaration is not a catalog, even if a mistyped output path says it is.
  // Never replace an input through a symlink or hard link either.
  runGuarded(() => {
    if (/\.(?:ftl|json)$/i.test(output)) {
      throw new Error('--output must not be a catalog (.ftl or .json) for "typegen".');
    }
    validateOutputs(files, [output], null, 'typegen');
    return undefined;
  });
  const result = runGuarded(() => writeTypeDeclarations(inputPath, output));
  console.log(
    result.changed
      ? `[next-fluent] Generated types for ${result.files.length} catalog(s) at: ${path.relative(process.cwd(), result.output)}`
      : `[next-fluent] Types already up to date: ${path.relative(process.cwd(), result.output)}`
  );

  if (!options.watch) process.exit(0);

  console.log(`[next-fluent] Watching ${path.relative(process.cwd(), inputPath)} for changes…`);
  const stop = watchCatalogs(inputPath, output, {
    onUpdate: (next) =>
      console.log(
        `[next-fluent] Regenerated types for ${next.files.length} catalog(s) at: ${path.relative(process.cwd(), next.output)}`
      ),
    onError: (error) => console.error(`[next-fluent] Type generation failed: ${error.message}`),
  });
  const shutdown = () => {
    stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

// ---------------------------------------------------------------------------
// check
// ---------------------------------------------------------------------------

if (command === 'check') {
  if (!fs.statSync(inputPath).isDirectory()) {
    console.error('Error: "check" needs a directory with one catalog per locale.');
    process.exit(1);
  }

  const catalogs = runGuarded(() => readCatalogsByLocale(inputPath));

  const locales = Object.keys(catalogs);
  // Cross-locale comparison needs a second catalog to compare against, but
  // usage analysis does not: a project that ships one locale so far should
  // still be able to find dead messages.
  if (locales.length < 1) {
    console.error(
      'Error: "check" found no catalogs. Expected e.g. messages/en.ftl, or messages/en/.'
    );
    process.exit(1);
  }
  if (locales.length < 2 && !options.usage) {
    console.error(
      `Error: "check" needs at least two locales, found ${locales.length}. ` +
        'Expected e.g. messages/en.ftl and messages/ru.ftl, or messages/en/ and messages/ru/.'
    );
    process.exit(1);
  }

  const report = runGuarded(() =>
    checkCatalogs(catalogs, { referenceLocale: options.reference || undefined })
  );

  let usageReport = null;
  if (options.usage) {
    const sourceDirs = (options.src ? [options.src] : ['app', 'src', 'pages', 'components'])
      .map((candidate) => path.resolve(process.cwd(), candidate))
      .filter((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isDirectory());
    if (sourceDirs.length === 0) {
      console.error(
        'Error: --usage needs a source directory to scan. Pass --src <dir> ' +
          '(looked for app, src, pages, components).'
      );
      process.exit(1);
    }
    const files = sourceDirs.flatMap((dir) => collectSourceFiles(dir));
    const sources = files.map((file) => {
      const relative = path.relative(process.cwd(), file);
      return {
        // Outside the working directory a relative path would be all `..`;
        // the absolute one is more readable in a report.
        path: relative.startsWith('..') ? file : relative,
        content: fs.readFileSync(file, 'utf8'),
      };
    });
    usageReport = runGuarded(() =>
      analyzeUsage(catalogs, sources, {
        referenceLocale: options.reference || undefined,
        reportUnused: !options.allowUnused,
        ignore: options.ignoreUnused,
      })
    );
  }

  if (options.json) {
    console.log(JSON.stringify(usageReport ? { ...report, usage: usageReport } : report, null, 2));
  } else {
    console.log(formatCheckReport(report));
    if (usageReport) {
      console.log('');
      console.log(formatUsageReport(usageReport));
    }
  }

  // Locale drift always fails. Usage findings are graded: a key that is used
  // but absent, or an attrs call on a message without attributes, is a defect;
  // unused keys and dynamic call sites are advisories unless --strict-usage.
  const hardUsageIssues = usageReport
    ? usageReport.issues.filter((issue) => issue.kind === 'missing' || issue.kind === 'missing-attributes')
    : [];
  const softUsageIssues = usageReport
    ? usageReport.issues.filter((issue) => issue.kind === 'unused' || issue.kind === 'dynamic')
    : [];
  const failed =
    report.issues.length > 0 ||
    hardUsageIssues.length > 0 ||
    (options.strictUsage && softUsageIssues.length > 0);

  process.exit(failed ? 1 : 0);
}

// ---------------------------------------------------------------------------
// pseudo
// ---------------------------------------------------------------------------

if (command === 'pseudo') {
  const outputArg = options.output;
  if (!outputArg) {
    console.error('Error: --output is required for "pseudo".');
    process.exit(1);
  }

  const resolvedOutput = path.resolve(process.cwd(), outputArg);
  const files = collectCatalogFiles(inputPath);
  if (files.length === 0) {
    console.error(`Error: No catalogs found in ${inputPath}.`);
    process.exit(1);
  }

  // Generate every catalog before touching outputs, then stage the full set.
  // The commit phase keeps backups and rolls back earlier replacements if a
  // later filesystem operation fails.
  const isDirectoryInput = fs.statSync(inputPath).isDirectory();
  if (isDirectoryInput && resolvedOutput.endsWith('.ftl')) {
    console.error('Error: --output must be a directory when --input is a directory.');
    process.exit(1);
  }

  const destinations = isDirectoryInput
    ? files.map((file) => ({
        source: file,
        dest: path.join(resolvedOutput, path.relative(inputPath, file).replace(/\.json$/i, '.ftl')),
      }))
    : [{ source: files[0], dest: resolvedOutput }];

  runGuarded(() => validateOutputs(
    files,
    destinations.map(({ dest }) => dest),
    isDirectoryInput ? inputPath : null,
    'pseudo'
  ));

  const generated = destinations.map(({ source, dest }) => ({
    dest,
    content: runGuarded(() => pseudoLocalizeFtl(readCatalog(source))),
  }));

  runGuarded(() =>
    writePseudoOutputsTransactionally(
      files,
      isDirectoryInput ? inputPath : null,
      generated
    )
  );

  console.log(
    isDirectoryInput
      ? `[next-fluent] Generated pseudo-locales for ${files.length} file(s) at: ${outputArg}`
      : `[next-fluent] Generated pseudo-locale at: ${outputArg}`
  );
}

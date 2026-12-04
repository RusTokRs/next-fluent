import fs from 'node:fs';
import path from 'node:path';
import { jsonToFluent, stripCatalogBom } from './catalog';
import { generateTypeDeclarations } from './typegen';
import { canonicalizeLocale } from './utils';

/**
 * Node-side catalog I/O shared by the CLI and the Next.js plugin.
 *
 * Kept separate from `typegen.ts` on purpose: that module is re-exported from
 * the browser entry, and pulling `node:fs` into it would ship a Node dependency
 * to every client bundle.
 */

export const CATALOG_EXTENSIONS = ['.ftl', '.json'];

/** Directories probed when a command runs without `--input`. */
export const DEFAULT_CATALOG_DIRS = ['messages', 'locales', 'src/messages', 'src/locales'];

export function isCatalogFile(name: string): boolean {
  return CATALOG_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext));
}

/**
 * Recursively collects catalog files, sorted for deterministic output.
 *
 * The sort is the plain code-unit one, and it is load-bearing: Fluent resolves
 * a duplicate message id last-wins, so this order decides *which* of two
 * definitions survives. `localeCompare` would not do — it collates by the
 * process's ICU locale, so the winner changed between machines. `check` sorted
 * that way while this walk sorted by code units, and the two disagreed about
 * which catalog was "last" for the very message `check` tells the developer
 * Fluent keeps. Every consumer now derives its order from this walk instead of
 * sorting again; see `readCatalogsByLocale`.
 */
export function collectCatalogFiles(target: string): string[] {
  if (!fs.existsSync(target)) return [];
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) return isCatalogFile(path.basename(target)) ? [target] : [];

  const files: string[] = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      // A symlink is neither isFile() nor isDirectory(), so linked catalogs
      // were silently dropped. Follow the link to classify it — but only ever
      // treat it as a file, so a directory symlink cannot create a cycle.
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

/** Reads a catalog file, converting JSON catalogs into FTL source. */
export function readCatalog(file: string): string {
  // `JSON.parse` throws on a byte-order mark ("Unexpected token") and neither
  // Fluent parser treats it as whitespace, so a BOM left in place by the editor
  // that saved the file turns a healthy catalog into a broken one.
  const raw = stripCatalogBom(fs.readFileSync(file, 'utf8'));
  if (!file.toLowerCase().endsWith('.json')) return raw;
  try {
    const parsed: unknown = JSON.parse(raw);
    return jsonToFluent(parsed);
  } catch (error) {
    // A bare "Unexpected end of JSON input" says nothing about which of the
    // project's many locale files is broken.
    throw new Error(
      `[next-fluent] Cannot read the catalog ${file}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}

/**
 * Locale a catalog name belongs to: `en` → `en`, `en-app` → `en`.
 *
 * A flat `en-app.json` is a namespaced catalog for `en`, not a locale called
 * `en-app` (`Intl` rejects that tag), and treating it as one made `check`
 * compare the FTL catalogs against a JSON namespace file — and even elect it as
 * the reference locale, because `en-app` sorts before `en`/`ru`. The locale is
 * the longest valid tag prefix of the name; the remainder is a namespace label
 * that only decides which files are merged.
 *
 * Names that are not locale-like at all keep their raw stem, so a catalog such
 * as `__proto__.ftl` is still reported instead of being dropped or crashing.
 */
export function localeFromCatalogName(name: string): string {
  const direct = canonicalizeLocale(name);
  if (direct) return direct;
  for (let index = name.length - 1; index > 0; index--) {
    const separator = name[index];
    if (separator !== '-' && separator !== '_' && separator !== '.') continue;
    const candidate = canonicalizeLocale(name.slice(0, index));
    if (candidate) return candidate;
  }
  return name;
}

/**
 * Groups catalogs by locale: `messages/en.ftl` or `messages/en/app.ftl` → `en`.
 *
 * The file list comes from `collectCatalogFiles` rather than from a second,
 * independent directory walk. This function used to read the directory itself,
 * which diverged from the walk every other consumer uses in two ways:
 *
 * - **Symlinked catalogs were dropped.** A `Dirent` for a symlink is neither
 *   `isFile()` nor `isDirectory()`, so `messages/en.ftl → ../shared/en.ftl` —
 *   how a monorepo shares one catalog with several apps — never became a
 *   locale at all. `check` then elected a different reference locale, compared
 *   the rest against a smaller key set, and answered "No issues found" for
 *   translations that really were missing. `typegen`, in the same package and
 *   the same CLI invocation, read the same file without blinking.
 * - **The merge order followed `localeCompare`**, i.e. the process's ICU
 *   locale, while the runtime and `typegen` sort by code units. Fluent resolves
 *   a duplicate id last-wins, so the two disagreed about *which* definition
 *   survived: the validator pointed the developer at one entry to delete while
 *   the app shipped the other.
 *
 * Deriving the grouping from the same walk makes agreement structural instead
 * of something two implementations have to keep remembering. The locale of a
 * file is decided by its first path segment under `dir`: a segment that is a
 * directory names the locale (`en/app.ftl`), a segment that is the file itself
 * is a namespaced flat catalog (`en-app.ftl`).
 *
 * Directory symlinks stay out of both walks, exactly as in `collectCatalogFiles`:
 * following them recursively would let `messages/en → ..` loop forever.
 */
export function readCatalogsByLocale(dir: string): Record<string, string[]> {
  // Null prototype: a catalog named `__proto__.ftl` must be a normal key, not a
  // prototype assignment (which crashed the check command outright).
  const catalogs = Object.create(null) as Record<string, string[]>;
  const root = path.resolve(dir);

  for (const file of collectCatalogFiles(dir)) {
    const relative = path.relative(root, path.resolve(file));
    const segments = relative.split(path.sep);
    // `collectCatalogFiles` only ever returns files under `dir`, so there is
    // always at least one segment; no defensive fallback to leave uncovered.
    const top = segments[0];
    const locale =
      segments.length > 1
        ? localeFromCatalogName(top)
        : localeFromCatalogName(path.basename(top, path.extname(top)));
    (catalogs[locale] ??= []).push(readCatalog(file));
  }

  return catalogs;
}

/** Directories never worth scanning for translator call sites. */
const SKIPPED_SOURCE_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'out',
  'build',
  'coverage',
  '.turbo',
]);

// `.mts`/`.cts` are the ESM/CJS TypeScript extensions a monorepo with
// `"type": "module"` ends up with, and `.mdx` is a first-party Next plugin whose
// pages run code like any other. Leaving them out did not make those call sites
// unknown — it made every message used only there look dead.
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.mdx'];

/** Declaration files hold types, never call sites — in every TypeScript flavour. */
const DECLARATION_FILE = /\.d\.[cm]?ts$/;

/** The real path of `target`, or `null` when it cannot be resolved. */
function realPathOrNull(target: string): string | null {
  try {
    return fs.realpathSync(target);
  } catch {
    return null;
  }
}

/**
 * Collects source files worth scanning for message usage.
 *
 * Deliberately shallow about file *types*: `.d.ts` files are skipped because
 * they contain no call sites, only declarations.
 *
 * Symlinks are followed, which `collectCatalogFiles` deliberately does not do
 * for directories: a linked *directory* is a monorepo's `app/components →
 * packages/ui`, and every message used only there was reported as dead —
 * a false accusation that `check --usage` is expected to lead people to act
 * on. The cost is that a cycle becomes possible (`app/components → .. → app`),
 * so the real path of every visited directory and every collected file is
 * remembered: a repeat is skipped rather than walked or counted twice.
 */
export function collectSourceFiles(dir: string): string[] {
  const found: string[] = [];
  const visitedDirs = new Set<string>();
  const seenFiles = new Set<string>();
  const walk = (current: string): void => {
    let entries: fs.Dirent[];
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
        // A symlink is neither isFile() nor isDirectory(); classify it through
        // the link. A broken link throws, and there is nothing to collect.
        try {
          const linked = fs.statSync(full);
          isFile = linked.isFile();
          isDir = linked.isDirectory();
        } catch {
          continue;
        }
      }
      if (isDir) {
        if (SKIPPED_SOURCE_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
        const real = realPathOrNull(full);
        if (real === null || visitedDirs.has(real)) continue;
        visitedDirs.add(real);
        walk(full);
        continue;
      }
      if (!isFile) continue;
      if (DECLARATION_FILE.test(entry.name)) continue;
      if (!SOURCE_EXTENSIONS.includes(path.extname(entry.name))) continue;
      // The same file behind two links is still one file: reporting it twice
      // would count its call sites twice.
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

/**
 * Resolve a path through existing symlinks, including symlinked parents.
 * For a new destination, resolve the nearest existing parent and append the
 * missing path components. A dangling symlink is an error, not a new file.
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
function fileIdentity(value: string): string | null {
  const stats = fs.statSync(value, { bigint: true, throwIfNoEntry: false });
  if (!stats) return null;
  if (!stats.isFile()) {
    throw new Error('[next-fluent] Type generation output must be a regular file: ' + value);
  }
  return stats.ino === 0n ? null : `${stats.dev}:${stats.ino}`;
}

/**
 * Protect the public writer and every watcher regeneration, not only the CLI.
 * A lexical path comparison misses symlinks and hard links; resolve physical
 * paths and compare both physical paths and file identities before each write.
 */
function validateTypegenOutput(inputFiles: string[], output: string): void {
  if (/\.(?:ftl|json)$/i.test(output)) {
    throw new Error(
      '[next-fluent] Type generation output must not be a catalog (.ftl or .json): ' + output
    );
  }

  const sourcePaths = new Set(inputFiles.map((file) => pathKey(physicalPath(file))));
  const sourceIds = new Set<string>();
  for (const file of inputFiles) {
    const identity = fileIdentity(file);
    if (identity !== null) sourceIds.add(identity);
  }

  const destinationPath = physicalPath(output);
  const destinationKey = pathKey(destinationPath);
  const destinationId = fileIdentity(output);
  if (
    sourcePaths.has(destinationKey) ||
    (destinationId !== null && sourceIds.has(destinationId))
  ) {
    throw new Error(
      '[next-fluent] Type generation output would overwrite an input catalog: ' + output
    );
  }
}

/**
 * Replace the generated declaration file atomically. Writing directly to an
 * existing hard link can truncate a catalog if the path is swapped after the
 * last validation. A same-directory temporary file plus rename replaces the
 * directory entry instead of following a late symlink/hard-link substitution.
 */
function writeTypegenAtomically(inputFiles: string[], output: string, content: string): void {
  const destination = physicalPath(output);
  validateTypegenOutput(inputFiles, destination);
  const directory = path.dirname(destination);
  const temporaryDirectory = fs.mkdtempSync(path.join(directory, '.next-fluent-typegen-'));
  const temporaryFile = path.join(temporaryDirectory, 'declarations.tmp');

  try {
    fs.writeFileSync(temporaryFile, content, { encoding: 'utf8', flag: 'wx' });
    if (fs.existsSync(destination)) {
      const previousStats = fs.statSync(destination);
      fs.chmodSync(temporaryFile, previousStats.mode & 0o777);
    }
    fs.renameSync(temporaryFile, destination);
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

export interface TypegenResult {
  files: string[];
  changed: boolean;
  output: string;
}

function assertCatalogInput(input: string): void {
  try {
    const stats = fs.statSync(input);
    if (stats.isDirectory() || (stats.isFile() && isCatalogFile(path.basename(input)))) return;
  } catch (error) {
    throw new Error('[next-fluent] Catalog input is missing or unreadable: ' + input, { cause: error });
  }
  throw new Error('[next-fluent] Catalog input must be a directory or a .ftl/.json file: ' + input);
}

/**
 * Generates and writes the message declarations for `input`.
 *
 * The write is skipped when the content is unchanged, so watchers and editors
 * are not woken up by no-op regenerations.
 */
export function writeTypeDeclarations(input: string, output: string): TypegenResult {
  assertCatalogInput(input);
  const files = collectCatalogFiles(input);
  // A path can disappear after the initial stat and before the directory walk.
  // Do not mistake that race for a valid empty catalog directory.
  assertCatalogInput(input);
  // This guard is deliberately inside the shared writer: CLI, direct API calls,
  // Next config startup and every watcher regeneration must share the same rule.
  validateTypegenOutput(files, output);
  const content = generateTypeDeclarations(files.map(readCatalog));

  const previous = fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : null;
  if (previous === content) return { files, changed: false, output };

  fs.mkdirSync(path.dirname(output), { recursive: true });
  // Recheck at the write boundary too: declaration generation and directory
  // creation can take time, during which an output alias may have appeared.
  writeTypegenAtomically(files, output, content);
  return { files, changed: true, output };
}

export interface WatchCatalogsOptions {
  onUpdate?: (result: TypegenResult) => void;
  onError?: (error: Error) => void;
  /**
   * Poll on an unref'd timer instead of using `fs.watch`, so the watcher never
   * keeps a process alive. Set by the Next.js plugin: `next build` must be able
   * to exit even though the config evaluated a watcher.
   */
  unref?: boolean;
  /**
   * Polling interval in ms when polling is used. Defaults to 300.
   * Must be an integer from 1 through 2_147_483_647 (Node's timer limit).
   */
  intervalMs?: number;
}

/** Signature of every catalog file, or null when the watched directory is unavailable. */
function catalogSnapshot(input: string): string | null {
  try {
    const targetStats = fs.statSync(input);
    const isDirectory = targetStats.isDirectory();
    if (!isDirectory && !(targetStats.isFile() && isCatalogFile(path.basename(input)))) {
      return null;
    }
    const files = isDirectory ? collectCatalogFiles(input) : [input];
    const root = isDirectory ? input : path.dirname(input);
    return files
      .map((file) => {
        const stats = fs.statSync(file);
        return path.relative(root, file) + ':' + stats.mtimeMs + ':' + stats.ctimeMs + ':' + stats.size + ':' + stats.ino;
      })
      .sort()
      .join('|');
  } catch {
    return null;
  }
}

/**
 * Regenerates on every catalog change (debounced). Returns a stop function.
 * Errors are reported through onError instead of killing the watcher.
 *
 * With unref the watcher polls on an unref'd timer instead of using fs.watch:
 * a recursive fs.watch keeps the event loop alive even after unref() on Linux,
 * which would stop next build from ever exiting. Polling is also used for a
 * single catalog file and for an input path that has not been created yet.
 */
function normalizeWatcherError(error: unknown): Error {
  if (error instanceof Error) return error;
  return new Error(typeof error === 'string' ? error : 'Unknown catalog watcher error');
}

export function watchCatalogs(
  input: string,
  output: string,
  handlers: WatchCatalogsOptions = {}
): () => void {
  const intervalMs = handlers.intervalMs ?? 300;
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1 || intervalMs > 2_147_483_647) {
    throw new RangeError(
      '[next-fluent] watchCatalogs intervalMs must be an integer between 1 and 2147483647.'
    );
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let poller: ReturnType<typeof setInterval> | undefined;
  let watcher: fs.FSWatcher | undefined;
  let targetUnavailable = false;
  let stopped = false;

  const reportUnavailable = () => {
    if (targetUnavailable) return;
    targetUnavailable = true;
    handlers.onError?.(
      new Error(
        '[next-fluent] Cannot watch ' + input +
          ': directory is missing or unreadable, or catalog file is not yet available.'
      )
    );
  };

  const ensureWatchTarget = (): boolean => {
    try {
      const stats = fs.statSync(input);
      if (stats.isDirectory() || (stats.isFile() && isCatalogFile(path.basename(input)))) {
        targetUnavailable = false;
        return true;
      }
    } catch {
      // Report below; a removed or unreadable watch target must not be treated
      // as an empty catalog directory.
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

  const startPolling = (initialSignature: string | null) => {
    if (poller || stopped) return;
    let signature = initialSignature;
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

  let stats: fs.Stats | undefined;
  try {
    stats = fs.statSync(input);
  } catch {
    stats = undefined;
  }
  if (
    stats &&
    !stats.isDirectory() &&
    !(stats.isFile() && isCatalogFile(path.basename(input)))
  ) {
    handlers.onError?.(
      new Error('[next-fluent] Cannot watch ' + input + ': input must be a directory or a .ftl/.json file.')
    );
    return stop;
  }

  const initialSignature = catalogSnapshot(input);
  if (initialSignature === null) reportUnavailable();

  // The Next.js plugin uses unref polling so it cannot keep next build alive.
  // Files and not-yet-created paths also need polling: fs.watch cannot observe
  // a file's replacement reliably or attach to a directory that does not exist.
  if (handlers.unref || !stats?.isDirectory() || initialSignature === null) {
    startPolling(initialSignature);
    return stop;
  }

  try {
    watcher = fs.watch(input, { recursive: true }, (eventType) => {
      if (stopped) return;
      // A rename may mean the watched directory itself was replaced. Switch
      // to polling so we follow the new inode and do not stay attached to the old one.
      if (eventType === 'rename') {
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

  // Errors raised after the watcher exists (the directory disappears, the
  // inotify limit is reached) are emitted asynchronously; without a listener
  // Node treats them as uncaught exceptions. Fall back to polling so a removed
  // directory can be recreated without restarting the process.
  watcher.on('error', (error) => {
    if (stopped) return;
    handlers.onError?.(error);
    watcher?.close();
    startPolling(catalogSnapshot(input));
  });

  return stop;
}

import fs from 'node:fs';
import path from 'node:path';
import { jsonToFluent, stripCatalogBom } from './catalog';

const CATALOG_EXTENSIONS = ['.ftl', '.json'];

/**
 * Shared Node-side catalog readers. This entry deliberately avoids typegen,
 * CLI and plugin dependencies so server request loaders can import it without
 * pulling build-time tooling into their runtime graph.
 */

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function parseCatalogContent(file: string, content: string): string {
  // JSON.parse throws on a byte-order mark and neither Fluent parser treats it
  // as whitespace, so strip a BOM before parsing either catalog format.
  const raw = stripCatalogBom(content);
  if (!file.toLowerCase().endsWith('.json')) return raw;
  try {
    const parsed: unknown = JSON.parse(raw);
    return jsonToFluent(parsed);
  } catch (error) {
    throw new Error(
      '[next-fluent] Cannot read the catalog ' + file + ': ' +
        (error instanceof Error ? error.message : String(error))
    );
  }
}

/** Reads a catalog file, converting JSON catalogs into FTL source. */
export function readCatalog(file: string): string {
  return parseCatalogContent(file, fs.readFileSync(file, 'utf8'));
}

/**
 * Reads one .ftl or .json catalog beneath a trusted root directory.
 *
 * Pass each path component separately so traversal segments cannot be erased
 * by an earlier path.join(). Symlinks are supported only when their resolved
 * target remains inside the root; external symlinks are rejected.
 */
export async function readCatalogFromRoot(root: string, ...segments: string[]): Promise<string> {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new TypeError('[next-fluent] Catalog root must be a non-empty directory path.');
  }
  if (segments.length === 0 || segments.some((segment) =>
    typeof segment !== 'string' ||
    segment.length === 0 ||
    segment === '.' ||
    segment === '..' ||
    segment.includes('/') ||
    segment.includes('\\') ||
    segment.includes(':') ||
    segment.endsWith('.') ||
    segment.endsWith(' ') ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment) ||
    path.isAbsolute(segment) ||
    path.win32.isAbsolute(segment) ||
    path.win32.parse(segment).root !== '' ||
    hasControlCharacters(segment)
  )) {
    throw new TypeError(
      '[next-fluent] Catalog path components must be non-empty, path-safe single segments.'
    );
  }

  const extension = path.extname(segments[segments.length - 1]).toLowerCase();
  if (!CATALOG_EXTENSIONS.includes(extension)) {
    throw new TypeError('[next-fluent] Catalog files must use the .ftl or .json extension.');
  }

  let rootRealPath: string;
  try {
    rootRealPath = await fs.promises.realpath(root);
    if (!(await fs.promises.stat(rootRealPath)).isDirectory()) throw new Error('not a directory');
  } catch (error) {
    throw new Error('[next-fluent] Catalog root is missing, unreadable or not a directory: ' + root, {
      cause: error,
    });
  }

  const candidate = path.resolve(rootRealPath, ...segments);
  const isWithinRoot = (target: string): boolean => {
    const relative = path.relative(rootRealPath, target);
    return relative !== '' &&
      relative !== '..' &&
      !relative.startsWith('..' + path.sep) &&
      !path.isAbsolute(relative);
  };
  if (!isWithinRoot(candidate)) {
    throw new Error('[next-fluent] Catalog path resolves outside the catalog root.');
  }

  let realPath: string;
  try {
    realPath = await fs.promises.realpath(candidate);
  } catch (error) {
    throw new Error(
      '[next-fluent] Cannot resolve catalog file "' + segments.join('/') + '" under "' + root + '".',
      { cause: error }
    );
  }
  if (!isWithinRoot(realPath)) {
    throw new Error('[next-fluent] Catalog symlink resolves outside the catalog root: ' + segments.join('/'));
  }

  let descriptor: Awaited<ReturnType<typeof fs.promises.open>> | undefined;
  try {
    // Reject special files before opening them: opening a FIFO for blocking
    // reads can hang indefinitely before descriptor.stat() ever runs.
    if (!(await fs.promises.stat(realPath)).isFile()) throw new Error('not a regular file');
    // Open the resolved target, not the original symlink. O_NOFOLLOW closes
    // the final-component symlink swap window on platforms that support it.
    // O_NONBLOCK also prevents a FIFO substituted after stat() from hanging.
    const noFollow = process.platform === 'win32' ? 0 : (fs.constants.O_NOFOLLOW ?? 0);
    const nonBlock = process.platform === 'win32' ? 0 : (fs.constants.O_NONBLOCK ?? 0);
    descriptor = await fs.promises.open(realPath, fs.constants.O_RDONLY | noFollow | nonBlock);
    if (!(await descriptor.stat()).isFile()) throw new Error('not a regular file');
    const content = await descriptor.readFile({ encoding: 'utf8' });
    // Match readCatalog(): the requested path extension determines whether
    // content is FTL or JSON, even when an in-root symlink has another name.
    return parseCatalogContent(candidate, content);
  } catch (error) {
    throw new Error(
      '[next-fluent] Cannot read catalog file "' + segments.join('/') + '" safely beneath "' + root + '".',
      { cause: error }
    );
  } finally {
    if (descriptor !== undefined) await descriptor.close();
  }
}

import { readFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';

/**
 * Finds relative module edges in source and emitted code, including every
 * module form used by the CommonJS plugin build.
 */
function moduleSpecifierPattern() {
  return /\b(from\s+|import\s*(?:\(\s*)?|require\s*\(\s*)(['"])(\.\.?\/[^'"]+)\2/g;
}

export function relativeModuleSpecifiers(code) {
  return [...new Set([...code.matchAll(moduleSpecifierPattern())].map(([, , , specifier]) => specifier))];
}

/** Rewrite the same module edges that the build closure and validator scan. */
export function rewriteRelativeModuleSpecifiers(code, extension) {
  return code.replace(moduleSpecifierPattern(), (match, keyword, quote, specifier) => {
    if (/\.(?:json|css)$/.test(specifier)) return match;
    const stem = specifier.replace(/\.(?:mjs|cjs|js|ts)$/, '');
    return keyword + quote + stem + extension + quote;
  });
}

function sourceModuleName(sourceFile, sourceDirectory) {
  const relativePath = relative(sourceDirectory, sourceFile);
  if (relativePath === '..' || relativePath.startsWith(`..${sep}`)) {
    throw new Error(
      `[next-fluent] CommonJS plugin dependency escapes src/: ${relativePath}. ` +
        'Keep the plugin dependency graph inside src/ so the CJS build can emit it safely.'
    );
  }
  return relativePath.replace(/\.ts$/, '').split(sep).join('/');
}

/** Recursively collect every local TypeScript module reachable from an entry. */
export async function collectLocalClosure(entry, sourceDirectory, seen = new Set()) {
  const sourceFile = resolve(sourceDirectory, `${entry}.ts`);
  const sourceName = sourceModuleName(sourceFile, sourceDirectory);
  if (seen.has(sourceName)) return seen;
  seen.add(sourceName);

  const source = await readFile(sourceFile, 'utf8');
  for (const specifier of relativeModuleSpecifiers(source)) {
    const sourceSpecifier = specifier.replace(/\.(?:mjs|cjs|js|ts)$/, '');
    const targetFile = resolve(dirname(sourceFile), `${sourceSpecifier}.ts`);
    const targetName = sourceModuleName(targetFile, sourceDirectory);
    await collectLocalClosure(targetName, sourceDirectory, seen);
  }
  return seen;
}

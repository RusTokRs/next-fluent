import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/**
 * Finds relative module edges in source and emitted code, including every
 * module form used by the CommonJS plugin build.
 */
export function relativeModuleSpecifiers(code) {
  const pattern = /\b(?:from\s+|import\s*(?:\(\s*)?|require\s*\(\s*)(['"])(\.\/[^'"]+)\1/g;
  return [...new Set([...code.matchAll(pattern)].map(([, , specifier]) => specifier))];
}

/** Recursively collect every local TypeScript module reachable from an entry. */
export async function collectLocalClosure(entry, sourceDirectory, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const source = await readFile(resolve(sourceDirectory, `${entry}.ts`), 'utf8');
  for (const specifier of relativeModuleSpecifiers(source)) {
    await collectLocalClosure(specifier.slice(2), sourceDirectory, seen);
  }
  return seen;
}

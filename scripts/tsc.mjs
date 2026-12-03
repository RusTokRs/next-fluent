/**
 * Use the pinned native compiler explicitly, never npm's ambiguous tsc shim.
 * The classic TypeScript installation is only for typescript-eslint's peer/API.
 */
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = fileURLToPath(new URL('../node_modules/@typescript/native/', import.meta.url));
const manifest = JSON.parse(await readFile(resolve(packageDir, 'package.json'), 'utf8'));
const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.tsc;
if (!bin || !manifest.version.startsWith('7.')) {
  throw new Error('[next-fluent] Expected the native TypeScript 7 compiler.');
}

const result = spawnSync(process.execPath, [resolve(packageDir, bin), ...process.argv.slice(2)], {
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

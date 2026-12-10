/**
 * Consumer contract test.
 *
 * Everything else in this suite runs against the repository: `dist/` files by
 * relative path, or an app living inside the repo. None of that proves a real
 * project can *install and use* the package — that only `exports`, the file
 * layout and the shipped types can decide. This script builds a throwaway
 * consumer, installs next-fluent into it the way npm would, and checks:
 *
 *   1. every documented entry point resolves and exports what the README claims
 *   2. every bare import in `dist/` is a declared dependency
 *   3. a CommonJS `next.config.js` works — Next.js configs are CJS by default,
 *      and `require()` of an ESM module returns a namespace, not the factory
 *   4. an ESM `next.config.mjs` works
 *   5. both module systems typecheck, including the `.d.cts` for the CJS entry
 *   6. the root `react-server` condition exposes server APIs while the default
 *      root remains browser-safe
 *
 * Run with `npm run test:consumer`; wired into `npm run ci`.
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cleanNpmEnv } from './npm-env.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

let failures = 0;
const ok = (label, detail = '') => console.log(`  \u2713 ${label}${detail ? ` — ${detail}` : ''}`);
const bad = (label, detail) => {
  failures += 1;
  console.log(`  \u2717 ${label}${detail ? `\n      ${detail}` : ''}`);
};

/** Entry points a consumer can import, as package specifiers. */
const entrySpecifiers = Object.keys(pkg.exports)
  .filter((key) => key !== './package.json')
  .map((key) => (key === '.' ? pkg.name : `${pkg.name}/${key.slice(2)}`));

// ---------------------------------------------------------------------------
// 1. Every bare import in dist/ must be a declared dependency
// ---------------------------------------------------------------------------
console.log('\n[next-fluent] declared dependencies');
{
  const declared = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}),
  ]);
  const bare = new Map();
  const files = [];
  for (const name of await readdir(path.join(root, 'dist'))) {
    const full = path.join(root, 'dist', name);
    if (name.endsWith('.js')) files.push(full);
    else if (name === 'cjs') {
      for (const cjs of await readdir(full)) {
        if (cjs.endsWith('.cjs')) files.push(path.join(full, cjs));
      }
    }
  }
  for (const file of files) {
    // Strip whole-line and block comments first: prose such as
    // "a `next.config.js` calls `require('@rustokrs/next-fluent/plugin')`" is not an
    // import. Only full-line comments are removed, so strings stay intact.
    const code = (await readFile(file, 'utf8'))
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((line) => !/^\s*\/\//.test(line))
      .join('\n');
    for (const [, spec] of code.matchAll(
      /(?:from\s+|import\s*\(\s*|require\(\s*)['"]([^'"./][^'"]*)['"]/g
    )) {
      if (spec.startsWith('node:')) continue;
      // Keep the full specifier for self-references so an unexpected one shows up.
      const isSelf = spec === pkg.name || spec.startsWith(`${pkg.name}/`);
      const name = isSelf
        ? spec
        : spec.startsWith('@')
          ? spec.split('/').slice(0, 2).join('/')
          : spec.split('/')[0];
      if (!bare.has(name)) bare.set(name, new Set());
      bare.get(name).add(path.basename(file));
    }
  }
  // The package refers to itself through `@rustokrs/next-fluent/config`, a virtual module
  // the plugin aliases to the app's request config. Anything else self-imported
  // would be a mistake, so only that one specifier is allowed.
  for (const key of [...bare.keys()].filter((k) => k === pkg.name || k.startsWith(`${pkg.name}/`))) {
    const where = bare.get(key);
    bare.delete(key);
    if (key === `${pkg.name}/config`) {
      ok(`${key} (virtual)`, `aliased by the plugin; used by ${[...where].join(', ')}`);
    } else {
      bad(key, `self-import by ${[...where].join(', ')}; only ${pkg.name}/config is virtual`);
    }
  }
  for (const [name, where] of [...bare].sort()) {
    if (declared.has(name)) ok(name, `used by ${[...where].slice(0, 3).join(', ')}`);
    else bad(name, `imported by ${[...where].join(', ')} but absent from dependencies`);
  }
}

// ---------------------------------------------------------------------------
// Build the throwaway consumer
// ---------------------------------------------------------------------------
const consumer = await mkdtemp(path.join(tmpdir(), 'next-fluent-consumer-'));
const modules = path.join(consumer, 'node_modules');

function runNpm(args, cwd) {
  const npmEntry = process.env.npm_execpath;
  if (!npmEntry) throw new Error('Run the consumer contract through npm run test:consumer.');
  const result = spawnSync(process.execPath, [npmEntry, ...args], {
    cwd,
    env: cleanNpmEnv(),
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`npm ${args[0]} failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

try {
  await writeFile(
    path.join(consumer, 'package.json'),
    JSON.stringify({ name: 'consumer', private: true }, null, 2)
  );

  // Verify the exact npm file-selection rules, not a symlink to the source
  // checkout. The caller has already built dist; only this test's local pack
  // skips lifecycle scripts. Actual publish/prepack gates remain unchanged.
  const [packed] = JSON.parse(runNpm(
    ['pack', '--json', '--ignore-scripts', '--pack-destination', consumer],
    root
  ));

  // Node's default resolver exercises only the default/import/require targets.
  // Browser and React-server conditions can point at different files, so prove
  // every conditional target and side-effect declaration is actually packed.
  function collectPackageTargets(value, targets = new Set()) {
    if (typeof value === 'string') {
      if (value.startsWith('./')) targets.add(value.slice(2));
    } else if (Array.isArray(value)) {
      for (const entry of value) collectPackageTargets(entry, targets);
    } else if (value && typeof value === 'object') {
      for (const entry of Object.values(value)) collectPackageTargets(entry, targets);
    }
    return targets;
  }
  const packageTargets = collectPackageTargets(pkg.exports);
  for (const target of [pkg.main, pkg.types, ...Object.values(pkg.bin ?? {}), ...(Array.isArray(pkg.sideEffects) ? pkg.sideEffects : [])]) {
    if (typeof target === 'string') packageTargets.add(target.replace(/^\.\//, ''));
  }
  const packedFiles = new Set((packed.files ?? []).map((file) => file.path));
  const missingPackageTargets = [...packageTargets].filter((target) => !packedFiles.has(target)).sort();
  if (missingPackageTargets.length > 0) {
    bad('all package entry targets are present in the npm tarball', missingPackageTargets.join(', '));
  } else {
    ok('all package entry targets are present in the npm tarball', `${packageTargets.size} targets`);
  }

  runNpm([
    'install', path.join(consumer, packed.filename), 'typescript@5.1.6', '@types/node@22.13.14',
    '--ignore-scripts', '--legacy-peer-deps', '--no-save', '--no-package-lock', '--no-audit', '--no-fund',
  ], consumer);

  // Exercise the shipped executable from the packed package, not the repository's
  // bin/ path. This catches a missing bin target or a broken relative dist import.
  for (const [command, entry] of Object.entries(pkg.bin ?? {})) {
    const executable = path.join(modules, pkg.name, entry);
    const result = spawnSync(process.execPath, [executable, '--help'], {
      cwd: consumer,
      env: cleanNpmEnv(),
      encoding: 'utf8',
    });
    if (result.status === 0 && result.stdout.includes('Usage:')) {
      ok(`installed ${command} executable`, 'help command');
    } else {
      bad(`installed ${command} executable`, (result.stderr || result.stdout || 'no output').trim().split('\n').slice(0, 4).join(' | '));
    }
  }

  // Use the matrix's exact peer versions instead of letting npm pick a
  // different Next.js major. Junctions also work on Windows without requiring
  // permission to create directory symlinks.
  for (const dep of ['next', 'react', 'react-dom', '@types/react']) {
    const from = path.join(root, 'node_modules', dep);
    await mkdir(path.dirname(path.join(modules, dep)), { recursive: true });
    await symlink(from, path.join(modules, dep), process.platform === 'win32' ? 'junction' : 'dir');
  }

  await mkdir(path.join(consumer, 'src/i18n'), { recursive: true });
  await writeFile(
    path.join(consumer, 'src/i18n/request.ts'),
    `export const locales = ['en', 'ru'] as const;\n`
  );

  // Dynamic imports resolve relative to the importing module, not cwd.
  // Import from an actual consumer file to avoid resolving this repository's
  // own package through Node's self-reference mechanism.
  const loader = path.join(consumer, 'load-entry.mjs');
  await writeFile(loader, 'export const load = (specifier) => import(specifier);\n');
  const { load } = await import(pathToFileURL(loader).href);

  // -------------------------------------------------------------------------
  // 2. Entry points resolve at runtime, from a consumer's perspective
  // -------------------------------------------------------------------------
  console.log('\n[next-fluent] entry points (ESM, from a consumer)');
  const expected = {
    [pkg.name]: ['FluentProvider', 'useTranslations', 'defineRouting', 'createNavigation', 'createTranslator'],
    [`${pkg.name}/client`]: ['FluentProvider'],
    [`${pkg.name}/server`]: ['getTranslations', 'configureServerI18n'],
    [`${pkg.name}/middleware`]: ['createI18nMiddleware'],
    [`${pkg.name}/navigation`]: ['createNavigation'],
    [`${pkg.name}/routing`]: ['defineRouting'],
    [`${pkg.name}/plugin`]: ['createNextFluentPlugin'],
    [`${pkg.name}/usage`]: ['analyzeUsage'],
    [`${pkg.name}/check`]: ['checkCatalogs'],
    [`${pkg.name}/catalog-io`]: ['readCatalogFromRoot'],
    [`${pkg.name}/catalog-reader`]: ['readCatalog', 'readCatalogFromRoot'],
  };
  for (const spec of entrySpecifiers) {
    // A query string would become part of the subpath and fail `exports`
    // resolution, so each specifier is imported exactly as a consumer writes it.
    try {
      const mod = await load(spec);
      const names = expected[spec];
      if (!names) {
        ok(spec, `${Object.keys(mod).length} exports`);
        continue;
      }
      const missing = names.filter((name) => typeof mod[name] === 'undefined');
      if (missing.length) bad(spec, `missing exports: ${missing.join(', ')}`);
      else ok(spec, names.join(', '));
    } catch (error) {
      bad(spec, `${error.code ?? error.name}: ${String(error.message).split('\n')[0]}`);
    }
  }

  // -------------------------------------------------------------------------
  // 3. CommonJS next.config.js — the default Next.js config format
  // -------------------------------------------------------------------------
  console.log('\n[next-fluent] next.config.js (CommonJS)');
  {
    const configPath = path.join(consumer, 'next.config.js');
    await writeFile(
      configPath,
      `const createNextFluentPlugin = require('@rustokrs/next-fluent/plugin');\n` +
        `const withNextFluent = createNextFluentPlugin();\n` +
        `module.exports = withNextFluent({ reactStrictMode: true });\n`
    );
    const result = spawnSync(
      process.execPath,
      ['-e', `const c = require(${JSON.stringify(configPath)});
const out = c.webpack({ resolve: { alias: {} }, plugins: [] }, { isServer: true, dev: false, dir: ${JSON.stringify(consumer)}, nextRuntime: 'nodejs' });
console.log(JSON.stringify({ keys: Object.keys(c), alias: out.resolve.alias['@rustokrs/next-fluent/config'] }));`],
      { cwd: consumer, encoding: 'utf8' }
    );
    if (result.status !== 0) {
      bad('require(\'@rustokrs/next-fluent/plugin\') is callable', result.stderr.trim().split('\n').slice(0, 4).join(' | '));
    } else {
      const parsed = JSON.parse(result.stdout.trim());
      if (!parsed.keys.includes('webpack') || !parsed.keys.includes('turbopack')) {
        bad('plugin wired both bundlers', `config keys: ${parsed.keys.join(', ')}`);
      } else if (parsed.alias !== path.join(consumer, 'src/i18n/request.ts')) {
        // The CJS build has to resolve the *consumer's* request config, which is
        // what the `import.meta.url` -> `__filename` shim is for.
        bad('alias points at the consumer project', `got ${parsed.alias}`);
      } else {
        ok('require(\'@rustokrs/next-fluent/plugin\') is callable');
        ok('webpack + turbopack wired', parsed.keys.join(', '));
        ok('alias resolves inside the consumer', parsed.alias);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. ESM next.config.mjs must keep working
  // -------------------------------------------------------------------------
  console.log('\n[next-fluent] next.config.mjs (ESM)');
  {
    const configPath = path.join(consumer, 'next.config.mjs');
    await writeFile(
      configPath,
      `import createNextFluentPlugin from '@rustokrs/next-fluent/plugin';\n` +
        `export default createNextFluentPlugin()({ reactStrictMode: true });\n`
    );
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `const c = (await import(${JSON.stringify(pathToFileURL(configPath).href)})).default;
console.log(JSON.stringify(Object.keys(c)));`],
      { cwd: consumer, encoding: 'utf8' }
    );
    if (result.status !== 0) {
      bad('ESM default import', result.stderr.trim().split('\n').slice(0, 3).join(' | '));
    } else {
      const keys = JSON.parse(result.stdout.trim());
      if (keys.includes('webpack') && keys.includes('turbopack')) ok('ESM default import', keys.join(', '));
      else bad('plugin wired both bundlers', `config keys: ${keys.join(', ')}`);
    }
  }

  // -------------------------------------------------------------------------
  // 5. Types, under NodeNext, for both module systems
  // -------------------------------------------------------------------------
  console.log('\n[next-fluent] shipped types (bundler and nodenext resolution)');
  {
    await writeFile(
      path.join(consumer, 'app.mts'),
      `import createNextFluentPlugin from '@rustokrs/next-fluent/plugin';\n` +
        `import { defineRouting } from '@rustokrs/next-fluent/routing';\n` +
        `import { createNavigation } from '@rustokrs/next-fluent/navigation';\n` +
        `import { createI18nMiddleware } from '@rustokrs/next-fluent/middleware';\n` +
        `import { getTranslations } from '@rustokrs/next-fluent/server';\n` +
        `import { readCatalogFromRoot } from '@rustokrs/next-fluent/catalog-reader';\n` +
        `// @ts-expect-error The default root entry must not expose server-only APIs.\n` +
        `import { getMessages as getMessagesFromDefaultRoot } from '@rustokrs/next-fluent';\n\n` +
        `const routing = defineRouting({ locales: ['en', 'ru'], defaultLocale: 'en' });\n` +
        `const middleware = createI18nMiddleware(routing);\n` +
        `export { readCatalogFromRoot };\n` +
        `const withNextFluent: ReturnType<typeof createNextFluentPlugin> = createNextFluentPlugin();\n\n` +
        `export default withNextFluent({ reactStrictMode: true });\n` +
        `export { middleware };\n` +
        `const nav = createNavigation(defineRouting({ locales: ['en', 'ru'], defaultLocale: 'en', pathnames: { '/item/[id]': '/item/[id]', '/docs/[[...slug]]': '/docs/[[...slug]]', '/files/[...path]': '/files/[...path]' } }));\n` +
        `nav.getPathname({ href: { pathname: '/docs/[[...slug]]' } });\n` +
        `nav.getPathname({ href: { pathname: '/item/[id]', query: { id: 42 } } });\n` +
        `// @ts-expect-error Single path segment is not an array.\n` +
        `nav.getPathname({ href: { pathname: '/item/[id]', query: { id: ['x'] } } });\n` +
        `// @ts-expect-error Required catch-all cannot be empty.\n` +
        `nav.getPathname({ href: { pathname: '/files/[...path]', query: { path: [] } } });\n` +
        `export function routeRedirect() {\n` +
        `  // @ts-expect-error Wrapped redirect must reject unknown routes.\n` +
        `  nav.redirect({ href: '/unknown' });\n` +
        `  nav.redirect({ href: { pathname: '/item/[id]', query: { id: 42 } }, locale: 'ru' });\n` +
        `}\n` +
        `export async function render(locale: 'en' | 'ru') {\n` +
        `  const t = await getTranslations({ locale });\n` +
        `  return t('greeting');\n` +
        `}\n`
    );
    // `import x = require(...)` is the CJS form; it only typechecks if
    // plugin.d.cts is present and uses `export =`.
    await writeFile(
      path.join(consumer, 'config.cts'),
      `import createNextFluentPlugin = require('@rustokrs/next-fluent/plugin');\n\n` +
        `const withNextFluent = createNextFluentPlugin('./src/i18n/request.ts', {\n` +
        `  typegen: { watch: false },\n` +
        `});\n\n` +
        `module.exports = withNextFluent({ reactStrictMode: true });\n`
    );
    const tsc = path.join(root, 'scripts/tsc.mjs');
    // Both resolution modes real consumers use. `bundler` is what
    // create-next-app generates and what this repository's own tsconfig uses;
    // `nodenext` is what a plain Node package uses and the only mode in which
    // the `.cts` config is meaningful. Checking one and not the other would
    // leave the published `exports` map half verified.
    const modes = [
      {
        name: 'moduleResolution: bundler',
        file: 'tsconfig.bundler.json',
        compilerOptions: { module: 'preserve', moduleResolution: 'bundler' },
        // `.cts` is not valid under bundler resolution — CJS needs node16/nodenext.
        include: ['app.mts'],
      },
      {
        name: 'moduleResolution: nodenext',
        file: 'tsconfig.nodenext.json',
        compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext' },
        include: ['app.mts', 'config.cts'],
      },
    ];
    for (const mode of modes) {
      const tsconfig = {
        compilerOptions: {
          strict: true,
          target: 'es2022',
          jsx: 'preserve',
          noEmit: true,
          skipLibCheck: true,
          types: ['node'],
          ...mode.compilerOptions,
        },
        include: mode.include,
      };
      await writeFile(path.join(consumer, mode.file), JSON.stringify(tsconfig, null, 2));
      const result = spawnSync(process.execPath, [tsc, '-p', mode.file], {
        cwd: consumer,
        encoding: 'utf8',
      });
      if (result.status === 0) ok(`types resolve under ${mode.name}`, mode.include.join(' + '));
      else
        bad(
          `consumer typecheck (${mode.name})`,
          (result.stdout + result.stderr).trim().split('\n').slice(0, 6).join('\n      ')
        );
    }

    await writeFile(path.join(consumer, 'server-condition.mts'), "import {\n  FluentServerProvider,\n  getMessages,\n  getTranslations,\n} from '@rustokrs/next-fluent';\n\nexport async function renderOnServer() {\n  const [t, messages] = await Promise.all([getTranslations(), getMessages()]);\n  return { greeting: t('greeting'), messages };\n}\n\nvoid FluentServerProvider;\n");
    const reactServerMode = {
      compilerOptions: {
        strict: true,
        target: 'es2022',
        jsx: 'preserve',
        noEmit: true,
        skipLibCheck: true,
        types: ['node'],
        module: 'esnext',
        moduleResolution: 'bundler',
        customConditions: ['react-server'],
      },
      include: ['server-condition.mts'],
    };
    await writeFile(
      path.join(consumer, 'tsconfig.react-server.json'),
      JSON.stringify(reactServerMode, null, 2)
    );
    const serverCondition = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.react-server.json'], {
      cwd: consumer,
      encoding: 'utf8',
    });
    if (serverCondition.status === 0) ok('root react-server condition exposes server APIs');
    else bad('root react-server condition', (serverCondition.stdout + serverCondition.stderr).trim().split('\n').slice(0, 6).join('\n      '));


    // The documented public compiler floor is TypeScript 5.1, not the
    // repository's pinned TypeScript 7 compiler. Check the packed declarations
    // with an actual 5.1 consumer under each supported module-resolution mode.
    const ts51 = path.join(consumer, 'node_modules', 'typescript', 'bin', 'tsc');
    const ts51Modes = [
      {
        name: 'TypeScript 5.1 / bundler',
        file: 'tsconfig.ts51-bundler.json',
        compilerOptions: { module: 'esnext', moduleResolution: 'bundler' },
        include: ['app.mts'],
      },
      {
        name: 'TypeScript 5.1 / nodenext',
        file: 'tsconfig.ts51-nodenext.json',
        compilerOptions: { module: 'nodenext', moduleResolution: 'nodenext' },
        include: ['app.mts', 'config.cts'],
      },
      {
        name: 'TypeScript 5.1 / react-server',
        file: 'tsconfig.ts51-react-server.json',
        compilerOptions: {
          module: 'esnext',
          moduleResolution: 'bundler',
          customConditions: ['react-server'],
        },
        include: ['server-condition.mts'],
      },
    ];
    for (const mode of ts51Modes) {
      const config = {
        compilerOptions: {
          strict: true,
          target: 'es2022',
          jsx: 'preserve',
          noEmit: true,
          skipLibCheck: true,
          types: ['node'],
          ...mode.compilerOptions,
        },
        include: mode.include,
      };
      await writeFile(path.join(consumer, mode.file), JSON.stringify(config, null, 2));
      const result = spawnSync(process.execPath, [ts51, '-p', mode.file], {
        cwd: consumer,
        encoding: 'utf8',
      });
      if (result.status === 0) ok(mode.name, mode.include.join(' + '));
      else bad(mode.name, (result.stdout + result.stderr).trim().split('\n').slice(0, 6).join('\n      '));
    }

    // Negative control: the harness above must actually be able to fail, or a
    // green run proves nothing.
    await writeFile(
      path.join(consumer, 'broken.mts'),
      `import { defineRouting } from '@rustokrs/next-fluent/routing';\n` +
        `defineRouting({ locales: ['en'], defaultLocale: 'de' });\n`
    );
    const negative = spawnSync(
      process.execPath,
      [tsc, '--strict', '--module', 'nodenext', '--moduleResolution', 'nodenext', '--noEmit', '--skipLibCheck', 'broken.mts'],
      { cwd: consumer, encoding: 'utf8' }
    );
    if (negative.status !== 0) ok('negative control still fails', 'defaultLocale outside locales');
    else bad('negative control', 'an invalid config typechecked, so the checks above are vacuous');
  }
} finally {
  await rm(consumer, { recursive: true, force: true });
}

console.log(
  failures === 0
    ? '\n[next-fluent] Consumer contract verified.\n'
    : `\n[next-fluent] ${failures} consumer check(s) failed.\n`
);
process.exit(failures === 0 ? 0 : 1);

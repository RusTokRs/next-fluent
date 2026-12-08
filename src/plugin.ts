import path from 'node:path';
import type { NextConfig } from 'next';
import { watchCatalogs, writeTypeDeclarations } from './catalog-io';

/** Automatic `next-fluent typegen` wiring for `next dev` / `next build`. */
export interface TypegenPluginOptions {
  /** Catalog file or directory. Defaults to `./messages`. */
  input?: string;
  /** Generated `.d.ts` path. Defaults to `./next-fluent.d.ts`. */
  output?: string;
  /** Regenerate on every catalog change. Defaults to `true`. */
  watch?: boolean;
}

export interface NextFluentPluginOptions {
  typegen?: TypegenPluginOptions;
}

export type NextConfigLike = NextConfig;

interface WebpackResolveConfig {
  alias?: Record<string, unknown> | unknown[] | false;
  [key: string]: unknown;
}

interface WebpackConfigLike {
  resolve?: WebpackResolveConfig | false;
  [key: string]: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWebpackConfig(value: unknown): value is WebpackConfigLike {
  return isRecord(value);
}

function isWebpackResolveConfig(value: unknown): value is WebpackResolveConfig {
  return isRecord(value);
}

function addWebpackAlias(config: WebpackConfigLike, name: string, target: string): void {
  const resolve = isWebpackResolveConfig(config.resolve) ? config.resolve : {};
  config.resolve = resolve;

  if (Array.isArray(resolve.alias)) {
    const aliases: unknown[] = resolve.alias;
    const existing = aliases.find(
      (entry): entry is Record<string, unknown> => isRecord(entry) && entry.name === name
    );
    if (existing) {
      existing.alias = target;
    } else {
      aliases.push({ name, alias: target });
    }
    resolve.alias = aliases;
    return;
  }

  resolve.alias = {
    ...(isRecord(resolve.alias) ? resolve.alias : {}),
    [name]: target,
  };
}

/**
 * Creates a Next.js plugin for next-fluent that automatically binds
 * your `src/i18n/request.ts` configuration into Webpack and Turbopack.
 *
 * @param i18nRequestPath Path to your request configuration file. Defaults to `./src/i18n/request.ts`.
 */
export function createNextFluentPlugin(
  i18nRequestPath: string = './src/i18n/request.ts',
  options: NextFluentPluginOptions = {}
) {
  return function withNextFluent(nextConfig: NextConfigLike = {}): NextConfigLike {
    // Message types must exist before TypeScript compiles the app, so generation
    // happens while the config is evaluated rather than in a loader.
    if (options.typegen) {
      const input = path.resolve(process.cwd(), options.typegen.input ?? './messages');
      const output = path.resolve(process.cwd(), options.typegen.output ?? './next-fluent.d.ts');
      const isProduction = process.env.NODE_ENV === 'production';
      const shouldWatch = options.typegen.watch !== false && !isProduction;
      let initialError: Error | undefined;
      try {
        const result = writeTypeDeclarations(input, output);
        if (result.changed) {
          console.log(
            `[next-fluent] Generated message types at ${path.relative(process.cwd(), output)}`
          );
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error';
        if (isProduction) {
          throw new Error(`[next-fluent] Type generation failed: ${message}`, { cause: error });
        }
        initialError = error instanceof Error ? error : new Error(message);
      }

      // Start the watcher even when the first generation failed. A missing
      // messages directory is common during scaffolding; the unref'd poller
      // will pick it up as soon as it appears without restarting next dev.
      if (shouldWatch) {
        watchCatalogs(input, output, {
          unref: true,
          onUpdate: () => console.log('[next-fluent] Regenerated message types.'),
          onError: (error) =>
            console.error(`[next-fluent] Type generation failed: ${error.message}`),
        });

        // Close the small race where the input appears after the first failed
        // generation but before watchCatalogs takes its initial snapshot.
        if (initialError && initialError.message.startsWith('[next-fluent] Catalog input')) {
          try {
            const result = writeTypeDeclarations(input, output);
            if (result.changed) {
              console.log(
                `[next-fluent] Generated message types at ${path.relative(process.cwd(), output)}`
              );
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (!message.startsWith('[next-fluent] Catalog input')) {
              console.error(`[next-fluent] Type generation failed: ${message}`);
            }
          }
        }
      }

      if (
        initialError &&
        (!shouldWatch || !initialError.message.startsWith('[next-fluent] Catalog input'))
      ) {
        console.error(`[next-fluent] Type generation failed: ${initialError.message}`);
      }
    }

    const resolvedPath = path.resolve(process.cwd(), i18nRequestPath);
    const relativePath = path.relative(process.cwd(), resolvedPath).split(path.sep).join('/');
    const turbopackPath = relativePath.startsWith('.') ? relativePath : `./${relativePath}`;

    return {
      ...nextConfig,
      webpack(config, context) {
        const initialConfig: unknown = config;
        if (!isWebpackConfig(initialConfig)) {
          throw new TypeError('[next-fluent] Next.js supplied an invalid Webpack configuration.');
        }

        let finalConfig = initialConfig;
        if (typeof nextConfig.webpack === 'function') {
          const customized: unknown = nextConfig.webpack(initialConfig, context);
          if (customized !== undefined && customized !== null) {
            if (!isWebpackConfig(customized)) {
              throw new TypeError('[next-fluent] The custom Webpack hook must return a configuration object.');
            }
            finalConfig = customized;
          }
        }

        // Apply the internal alias after the user's hook so returning a fresh
        // config cannot accidentally remove it. Both Webpack alias shapes are
        // supported: an object map and an ordered array of alias entries.
        addWebpackAlias(finalConfig, '@rustokrs/next-fluent/config', resolvedPath);
        return finalConfig;
      },
      // Top-level `turbopack` is the supported location since Next 15.3; the
      // old `experimental.turbo` spelling is an alias Next keeps for 13.0-15.2,
      // which the peer range no longer covers.
      turbopack: {
        ...nextConfig.turbopack,
        resolveAlias: {
          ...nextConfig.turbopack?.resolveAlias,
          '@rustokrs/next-fluent/config': turbopackPath,
        },
      },
    };
  };
}

export default createNextFluentPlugin;

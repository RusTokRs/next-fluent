import path from "node:path";
import { watchCatalogs, writeTypeDeclarations } from "./catalog-io.js";
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isWebpackConfig(value) {
  return isRecord(value);
}
function isWebpackResolveConfig(value) {
  return isRecord(value);
}
function addWebpackAlias(config, name, target) {
  const resolve = isWebpackResolveConfig(config.resolve) ? config.resolve : {};
  config.resolve = resolve;
  if (Array.isArray(resolve.alias)) {
    const aliases = resolve.alias;
    const existing = aliases.find(
      (entry) => isRecord(entry) && entry.name === name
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
    ...isRecord(resolve.alias) ? resolve.alias : {},
    [name]: target
  };
}
function createNextFluentPlugin(i18nRequestPath = "./src/i18n/request.ts", options = {}) {
  return function withNextFluent(nextConfig = {}) {
    if (options.typegen) {
      const input = path.resolve(process.cwd(), options.typegen.input ?? "./messages");
      const output = path.resolve(process.cwd(), options.typegen.output ?? "./next-fluent.d.ts");
      const isProduction = process.env.NODE_ENV === "production";
      const shouldWatch = options.typegen.watch !== false && !isProduction;
      let initialError;
      try {
        const result = writeTypeDeclarations(input, output);
        if (result.changed) {
          console.log(
            `[next-fluent] Generated message types at ${path.relative(process.cwd(), output)}`
          );
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error";
        if (isProduction) {
          throw new Error(`[next-fluent] Type generation failed: ${message}`, { cause: error });
        }
        initialError = error instanceof Error ? error : new Error(message);
      }
      if (shouldWatch) {
        watchCatalogs(input, output, {
          unref: true,
          onUpdate: () => console.log("[next-fluent] Regenerated message types."),
          onError: (error) => console.error(`[next-fluent] Type generation failed: ${error.message}`)
        });
        if (initialError && initialError.message.startsWith("[next-fluent] Catalog input")) {
          try {
            const result = writeTypeDeclarations(input, output);
            if (result.changed) {
              console.log(
                `[next-fluent] Generated message types at ${path.relative(process.cwd(), output)}`
              );
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (!message.startsWith("[next-fluent] Catalog input")) {
              console.error(`[next-fluent] Type generation failed: ${message}`);
            }
          }
        }
      }
      if (initialError && (!shouldWatch || !initialError.message.startsWith("[next-fluent] Catalog input"))) {
        console.error(`[next-fluent] Type generation failed: ${initialError.message}`);
      }
    }
    const resolvedPath = path.resolve(process.cwd(), i18nRequestPath);
    const relativePath = path.relative(process.cwd(), resolvedPath).split(path.sep).join("/");
    const turbopackPath = relativePath.startsWith(".") ? relativePath : `./${relativePath}`;
    return {
      ...nextConfig,
      webpack(config, context) {
        const initialConfig = config;
        if (!isWebpackConfig(initialConfig)) {
          throw new TypeError("[next-fluent] Next.js supplied an invalid Webpack configuration.");
        }
        let finalConfig = initialConfig;
        if (typeof nextConfig.webpack === "function") {
          const customized = nextConfig.webpack(initialConfig, context);
          if (customized !== void 0 && customized !== null) {
            if (!isWebpackConfig(customized)) {
              throw new TypeError("[next-fluent] The custom Webpack hook must return a configuration object.");
            }
            finalConfig = customized;
          }
        }
        addWebpackAlias(finalConfig, "@rustokrs/next-fluent/config", resolvedPath);
        return finalConfig;
      },
      // Top-level `turbopack` is the supported location since Next 15.3; the
      // old `experimental.turbo` spelling is an alias Next keeps for 13.0-15.2,
      // which the peer range no longer covers.
      turbopack: {
        ...nextConfig.turbopack,
        resolveAlias: {
          ...nextConfig.turbopack?.resolveAlias,
          "@rustokrs/next-fluent/config": turbopackPath
        }
      }
    };
  };
}
var plugin_default = createNextFluentPlugin;
export {
  createNextFluentPlugin,
  plugin_default as default
};

"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var plugin_exports = {};
__export(plugin_exports, {
  createNextFluentPlugin: () => createNextFluentPlugin,
  default: () => plugin_default
});
module.exports = __toCommonJS(plugin_exports);
var import_node_path = __toESM(require("node:path"), 1);
var import_catalog_io = require("./catalog-io.cjs");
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
      const input = import_node_path.default.resolve(process.cwd(), options.typegen.input ?? "./messages");
      const output = import_node_path.default.resolve(process.cwd(), options.typegen.output ?? "./next-fluent.d.ts");
      const isProduction = process.env.NODE_ENV === "production";
      const shouldWatch = options.typegen.watch !== false && !isProduction;
      let initialError;
      try {
        const result = (0, import_catalog_io.writeTypeDeclarations)(input, output);
        if (result.changed) {
          console.log(
            `[next-fluent] Generated message types at ${import_node_path.default.relative(process.cwd(), output)}`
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
        (0, import_catalog_io.watchCatalogs)(input, output, {
          unref: true,
          onUpdate: () => console.log("[next-fluent] Regenerated message types."),
          onError: (error) => console.error(`[next-fluent] Type generation failed: ${error.message}`)
        });
        if (initialError && initialError.message.startsWith("[next-fluent] Catalog input")) {
          try {
            const result = (0, import_catalog_io.writeTypeDeclarations)(input, output);
            if (result.changed) {
              console.log(
                `[next-fluent] Generated message types at ${import_node_path.default.relative(process.cwd(), output)}`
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
    const resolvedPath = import_node_path.default.resolve(process.cwd(), i18nRequestPath);
    const relativePath = import_node_path.default.relative(process.cwd(), resolvedPath).split(import_node_path.default.sep).join("/");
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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  createNextFluentPlugin
});

// A CommonJS `next.config.js` calls `require('@rustokrs/next-fluent/plugin')(config)`, so
// the module has to *be* the factory rather than a namespace holding it. Read
// through `module.exports`: esbuild already reassigned it, and the `exports`
// binding still points at the original empty object.
module.exports = Object.assign(module.exports.default, module.exports);

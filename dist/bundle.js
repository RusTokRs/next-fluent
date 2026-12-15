import { FluentNumber, FluentType } from "@fluent/bundle";
import React from "react";
import { buildKeyCandidates, canonicalizeLocale, withKebabKey } from "./utils.js";
import { toFluentSource } from "./catalog.js";
import {
  parseRichText,
  createRichMarkupContext,
  createReactElementToken,
  REACT_ELEMENT_TOKEN_PREFIX
} from "./rich.js";
import {
  getCachedFluentBundle,
  clearBundleCache as clearInternalBundleCache,
  getBundleCacheStats,
  LRUCache
} from "./cache.js";
import { clearFunctionsCache } from "./functions.js";
import { snapshotRichTranslationValues } from "./translation-options.js";
import {
  FluentErrorCode,
  FluentError,
  createErrorReporter
} from "./errors.js";
function clearBundleCache() {
  clearInternalBundleCache();
  clearFunctionsCache();
}
function fluentBundleLocaleDiagnostic(locale) {
  if (typeof locale !== "string") {
    const kind = locale === null ? "null" : typeof locale;
    return `<non-string locale: ${kind}>`;
  }
  if (locale.length > 64) {
    return `<oversized locale: ${locale.length} code units>`;
  }
  return locale;
}
function createFluentBundle(locale, ftlSource, options = {}) {
  const canonicalLocale = canonicalizeLocale(locale);
  if (!canonicalLocale) {
    throw new Error(
      `[next-fluent] Invalid Fluent bundle locale: "${fluentBundleLocaleDiagnostic(locale)}"`
    );
  }
  return getCachedFluentBundle(canonicalLocale, toFluentSource(ftlSource), options);
}
function isFluentBundleArray(value) {
  return Array.isArray(value);
}
function stripBidiIsolates(value) {
  return value.replace(/[\u2068\u2069]/g, "");
}
function unwrapFluentValueObject(value) {
  if (!("value" in value)) return void 0;
  const valueOf = Reflect.get(value, "valueOf");
  if (typeof valueOf !== "function" || valueOf === Object.prototype.valueOf) {
    return void 0;
  }
  try {
    return Reflect.apply(valueOf, value, []);
  } catch {
    return void 0;
  }
}
class OutOfRangeFluentInteger extends FluentNumber {
  toString() {
    return String(this.valueOf());
  }
}
function toFluentArgument(value) {
  if (typeof value === "string" || typeof value === "number" || value instanceof Date) {
    return value;
  }
  if (typeof value === "boolean") return String(value);
  if (typeof value === "bigint") {
    const digits = value.toString();
    const safe = Number(value);
    if (Number.isSafeInteger(safe)) return safe;
    return Number.isFinite(safe) ? new FluentNumber(digits) : new OutOfRangeFluentInteger(digits);
  }
  return void 0;
}
function buildFluentArgs(values, markup) {
  const args = /* @__PURE__ */ Object.create(null);
  const rejected = [];
  if (!values) return { args, rejected };
  for (const [k, v] of Object.entries(values)) {
    if (React.isValidElement(v)) {
      args[k] = markup ? markup.markElement(v) : createReactElementToken(k);
      continue;
    }
    if (v === null || v === void 0) {
      rejected.push(k);
      continue;
    }
    const primitive = toFluentArgument(v);
    if (primitive !== void 0) {
      args[k] = primitive;
      continue;
    }
    if (v instanceof FluentType) {
      args[k] = v;
      continue;
    }
    if (typeof v === "object") {
      const unwrapped = unwrapFluentValueObject(v);
      const argument = toFluentArgument(unwrapped);
      if (argument !== void 0) {
        args[k] = argument;
        continue;
      }
      if (unwrapped instanceof FluentType) {
        args[k] = unwrapped;
        continue;
      }
    }
    rejected.push(k);
  }
  return { args, rejected };
}
function createTranslator(bundle, namespaceOrFallbackOrOpts, maybeNamespace) {
  const allBundles = [];
  if (bundle) allBundles.push(bundle);
  let namespace;
  let debug = false;
  let defaultTranslationValues;
  let strictNamespace;
  let onError;
  let getMessageFallback;
  if (typeof namespaceOrFallbackOrOpts === "string") {
    namespace = namespaceOrFallbackOrOpts;
  } else if (namespaceOrFallbackOrOpts && typeof namespaceOrFallbackOrOpts === "object") {
    if ("locales" in namespaceOrFallbackOrOpts) {
      const fb = namespaceOrFallbackOrOpts;
      if (!allBundles.includes(fb)) allBundles.push(fb);
      namespace = maybeNamespace;
    } else {
      const opts = namespaceOrFallbackOrOpts;
      if (opts.fallbackBundle && !allBundles.includes(opts.fallbackBundle)) {
        allBundles.push(opts.fallbackBundle);
      }
      if (opts.fallbackBundles) {
        const list = isFluentBundleArray(opts.fallbackBundles) ? opts.fallbackBundles : [opts.fallbackBundles];
        for (const fb of list) {
          if (fb && !allBundles.includes(fb)) allBundles.push(fb);
        }
      }
      namespace = opts.namespace ?? maybeNamespace;
      debug = opts.debug ?? false;
      defaultTranslationValues = opts.defaultTranslationValues;
      strictNamespace = opts.strictNamespace;
      onError = opts.onError;
      getMessageFallback = opts.getMessageFallback;
    }
  } else {
    namespace = maybeNamespace;
  }
  const report = createErrorReporter({ onError, getMessageFallback, debug });
  const defaults = snapshotRichTranslationValues(defaultTranslationValues);
  const mergeValues = (values) => defaults || values ? { ...defaults, ...values } : void 0;
  const bundleLocale = (targetBundle) => targetBundle.locales?.[0];
  const formatStrictPattern = (bundle2, pattern, args) => {
    try {
      return { kind: "ok", value: bundle2.formatPattern(pattern, args, null) };
    } catch (cause) {
      return { kind: "error", errors: [cause instanceof Error ? cause : new Error("Fluent resolution failed", { cause })] };
    }
  };
  const formatCandidate = (targetBundle, candidate, args, markup) => {
    const formatter = markup ? Object.create(targetBundle, {
      _transform: { value: (text) => markup.markCatalogText(targetBundle._transform(text)) }
    }) : targetBundle;
    const msg = targetBundle.getMessage(candidate);
    if (msg?.value) {
      return formatStrictPattern(formatter, msg.value, args);
    }
    const lastDot = candidate.lastIndexOf(".");
    if (lastDot !== -1) {
      const msgId = candidate.slice(0, lastDot);
      const attrName = candidate.slice(lastDot + 1);
      const parentMsg = targetBundle.getMessage(msgId) ?? targetBundle.getMessage(withKebabKey(msgId));
      if (parentMsg?.attributes) {
        const pattern = parentMsg.attributes[attrName] ?? parentMsg.attributes[withKebabKey(attrName)];
        if (pattern) {
          return formatStrictPattern(formatter, pattern, args);
        }
      }
    }
    return { kind: "missing" };
  };
  const formatKey = (key, args, rejectedArgs, markup) => {
    const rejected = rejectedArgs.length > 0 ? rejectedArgs : void 0;
    const candidates = buildKeyCandidates(namespace, key, { strictNamespace });
    for (const b of allBundles) {
      for (const candidate of candidates) {
        const formatted = formatCandidate(b, candidate, args, markup);
        if (formatted.kind === "error") {
          const details = rejected ? {
            code: FluentErrorCode.INVALID_ARGUMENT,
            key,
            namespace,
            locale: bundleLocale(b),
            cause: { unsupportedArguments: rejected, errors: formatted.errors }
          } : {
            code: FluentErrorCode.FORMATTING_ERROR,
            key,
            namespace,
            locale: bundleLocale(b),
            cause: formatted.errors
          };
          return report(details);
        }
        if (formatted.kind === "ok") return formatted.value;
      }
    }
    return report({ code: FluentErrorCode.MISSING_MESSAGE, key, namespace });
  };
  const tFn = ((key, args) => {
    const built = buildFluentArgs(mergeValues(args));
    const formatted = formatKey(key, built.args, built.rejected);
    if (formatted.includes(REACT_ELEMENT_TOKEN_PREFIX)) {
      const fallbackKey = namespace ? `${namespace}.${key}` : key;
      throw new FluentError({
        code: FluentErrorCode.UNSUPPORTED_VALUE,
        key,
        namespace,
        message: `[next-fluent] Message "${fallbackKey}" interpolates a React element. Use t.rich() or <FormattedMessage> for rich content.`
      });
    }
    return formatted;
  });
  const formatRawPattern = (targetBundle, pattern, args) => {
    const formatted = targetBundle.formatPattern(pattern, args, []);
    return stripBidiIsolates(formatted);
  };
  const getRawValue = (targetBundle, candidate, args) => {
    const msg = targetBundle.getMessage(candidate);
    if (!msg) {
      const lastDot = candidate.lastIndexOf(".");
      if (lastDot !== -1) {
        const msgId = candidate.slice(0, lastDot);
        const attrName = candidate.slice(lastDot + 1);
        const parentMsg = targetBundle.getMessage(msgId) ?? targetBundle.getMessage(withKebabKey(msgId));
        if (parentMsg?.attributes) {
          const pattern = parentMsg.attributes[attrName] ?? parentMsg.attributes[withKebabKey(attrName)];
          if (pattern) {
            return formatRawPattern(targetBundle, pattern, args);
          }
        }
      }
      return null;
    }
    if (msg.value) {
      const rawText = formatRawPattern(targetBundle, msg.value, args);
      const trimmed = rawText.trim();
      if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            return parsed.map(String);
          }
        } catch {
        }
      }
      return rawText;
    }
    if (msg.attributes && Object.keys(msg.attributes).length > 0) {
      return Object.keys(msg.attributes).map(
        (attrKey) => formatRawPattern(targetBundle, msg.attributes[attrKey], args)
      );
    }
    return null;
  };
  tFn.raw = ((key, args) => {
    const built = buildFluentArgs(mergeValues(args));
    const candidates = buildKeyCandidates(namespace, key, { strictNamespace });
    for (const b of allBundles) {
      for (const candidate of candidates) {
        const res = getRawValue(b, candidate, built.args);
        if (res !== null && res !== void 0) return res;
      }
    }
    return report({ code: FluentErrorCode.MISSING_MESSAGE, key, namespace });
  });
  tFn.rich = (key, values) => {
    const mergedValues = mergeValues(values);
    const markup = createRichMarkupContext();
    const built = buildFluentArgs(mergedValues, markup);
    const formattedText = formatKey(key, built.args, built.rejected, markup);
    return parseRichText(formattedText, mergedValues, markup);
  };
  tFn.attrs = ((key, args) => {
    const built = buildFluentArgs(mergeValues(args));
    const candidates = buildKeyCandidates(namespace, key, { strictNamespace });
    const seenAttributes = /* @__PURE__ */ new Set();
    const result = [];
    const errors = [];
    let errorBundle;
    attributeScan: for (const b of allBundles) {
      for (const candidate of candidates) {
        const msg = b.getMessage(candidate) ?? b.getMessage(withKebabKey(candidate));
        if (!msg?.attributes) continue;
        for (const [attrKey, pattern] of Object.entries(msg.attributes)) {
          if (seenAttributes.has(attrKey)) continue;
          seenAttributes.add(attrKey);
          const formatted = formatStrictPattern(b, pattern, built.args);
          if (formatted.kind === "error") {
            errorBundle = b;
            errors.push(...formatted.errors);
            break attributeScan;
          } else if (formatted.value.includes(REACT_ELEMENT_TOKEN_PREFIX)) {
            report({
              code: FluentErrorCode.UNSUPPORTED_VALUE,
              key,
              namespace,
              locale: bundleLocale(b)
            });
            return {};
          } else {
            result.push([attrKey, stripBidiIsolates(formatted.value)]);
          }
        }
      }
    }
    if (errors.length > 0) {
      const unsupported = built.rejected;
      report(
        unsupported.length > 0 ? {
          code: FluentErrorCode.INVALID_ARGUMENT,
          key,
          namespace,
          locale: errorBundle ? bundleLocale(errorBundle) : void 0,
          cause: { unsupportedArguments: unsupported, errors }
        } : {
          code: FluentErrorCode.FORMATTING_ERROR,
          key,
          namespace,
          locale: errorBundle ? bundleLocale(errorBundle) : void 0,
          cause: errors
        }
      );
      return {};
    }
    if (result.length === 0) {
      report({ code: FluentErrorCode.MISSING_MESSAGE, key, namespace });
      return {};
    }
    return Object.fromEntries(result);
  });
  tFn.plain = ((key, args) => {
    const markup = createRichMarkupContext();
    const built = buildFluentArgs(mergeValues(args), markup);
    return markup.plain(formatKey(key, built.args, built.rejected, markup));
  });
  tFn.has = (key) => {
    const candidates = buildKeyCandidates(namespace, key, { strictNamespace });
    for (const candidate of candidates) {
      for (const b of allBundles) {
        const message = b.getMessage(candidate);
        if (message?.value != null) return true;
        const lastDot = candidate.lastIndexOf(".");
        if (lastDot !== -1) {
          const msgId = candidate.slice(0, lastDot);
          const attrName = candidate.slice(lastDot + 1);
          const parentMsg = b.getMessage(msgId) ?? b.getMessage(withKebabKey(msgId));
          if (parentMsg?.attributes && (parentMsg.attributes[attrName] || parentMsg.attributes[withKebabKey(attrName)])) {
            return true;
          }
        }
      }
    }
    return false;
  };
  return tFn;
}
export {
  FluentError,
  FluentErrorCode,
  LRUCache,
  clearBundleCache,
  clearFunctionsCache,
  createFluentBundle,
  createTranslator,
  getBundleCacheStats,
  getCachedFluentBundle
};

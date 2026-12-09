import React from "react";
import { FluentProvider } from "./client.js";
import { getRequestConfigSnapshot } from "./server.js";
import { normalizeNamespaceSelection } from "./namespace-selection.js";
import { canonicalizeLocale } from "./utils.js";
async function selectNamespaceMessages(messages, namespace) {
  if (messages === void 0 || namespace === void 0) return messages;
  const { pickMessages } = await import("./pick-messages.js");
  return pickMessages(messages, namespace);
}
async function FluentServerProvider({ children, locale, namespace }) {
  const selectedNamespace = normalizeNamespaceSelection(namespace);
  const config = await getRequestConfigSnapshot(locale, selectedNamespace);
  const fallbackConfig = config.fallbackMessages === void 0 && config.fallbackLocale && canonicalizeLocale(config.fallbackLocale) !== canonicalizeLocale(config.locale) ? await getRequestConfigSnapshot(config.fallbackLocale, selectedNamespace) : void 0;
  const [messages, fallbackMessages] = await Promise.all([
    selectNamespaceMessages(config.messages, selectedNamespace),
    selectNamespaceMessages(config.fallbackMessages ?? fallbackConfig?.messages, selectedNamespace)
  ]);
  const defaultTranslationValues = config.defaultTranslationValues ? Object.fromEntries(Object.entries(config.defaultTranslationValues).filter(
    ([, value]) => typeof value !== "function"
  )) : void 0;
  const dropped = [];
  const quote = (names) => names.map((name) => `"${name}"`).join(", ");
  const functionNames = [.../* @__PURE__ */ new Set([...Object.keys(config.functions ?? {}), ...Object.keys(fallbackConfig?.functions ?? {})])];
  if (functionNames.length > 0) {
    dropped.push(`Fluent function${functionNames.length === 1 ? "" : "s"} ${quote(functionNames)}`);
  }
  const callbackValues = Object.entries(config.defaultTranslationValues ?? {}).filter(([, value]) => typeof value === "function").map(([name]) => name);
  if (callbackValues.length > 0) {
    dropped.push(`callback defaultTranslationValues ${quote(callbackValues)}`);
  }
  if (typeof config.onError === "function") dropped.push("`onError`");
  if (typeof config.getMessageFallback === "function") dropped.push("`getMessageFallback`");
  if (dropped.length > 0 && process.env.NODE_ENV !== "production") {
    const joined = dropped.length === 1 ? dropped[0] : `${dropped.slice(0, -1).join(", ")} and ${dropped[dropped.length - 1]}`;
    console.warn(
      `[next-fluent] <FluentServerProvider> cannot forward ${joined}: a function is code, so it cannot cross the Server Component boundary. Client Components will not format these messages the way the server does. Define them on a \`<FluentProvider \u2026>\` inside a \`'use client'\` wrapper as well.`
    );
  }
  return React.createElement(FluentProvider, {
    locale: config.locale,
    messages,
    fallbackLocale: fallbackConfig?.locale ?? config.fallbackLocale,
    fallbackMessages,
    defaultTranslationValues,
    timeZone: config.timeZone,
    now: config.now,
    // Only serializable config crosses the RSC boundary; `onError` /
    // `getMessageFallback` must be defined in a client component.
    formats: config.formats,
    useIsolating: config.useIsolating,
    strictNamespace: config.strictNamespace,
    children
  });
}
export {
  FluentServerProvider
};

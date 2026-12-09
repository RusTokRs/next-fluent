import React from "react";
import { FluentProvider } from "./client.js";
import { getRequestConfigSnapshot } from "./server.js";
import { normalizeNamespaceSelection } from "./namespace-selection.js";
import { fallbackLoadLocales } from "./catalog-fallbacks.js";
async function selectNamespaceMessages(messages, namespace) {
  if (messages === void 0 || namespace === void 0) return messages;
  const { pickMessages } = await import("./pick-messages.js");
  return pickMessages(messages, namespace);
}
async function FluentServerProvider({ children, locale, namespace }) {
  const selectedNamespace = normalizeNamespaceSelection(namespace);
  const config = await getRequestConfigSnapshot(locale, selectedNamespace);
  const fallbackConfigs = await Promise.all(
    fallbackLoadLocales(
      config.locale,
      config.fallbackLocale,
      config.fallbackMessages !== void 0,
      config.fallbackLocales
    ).map((target) => getRequestConfigSnapshot(target, selectedNamespace))
  );
  const fallbackCatalogs = await Promise.all(fallbackConfigs.map(async (entry) => ({
    locale: entry.locale,
    messages: await selectNamespaceMessages(entry.messages, selectedNamespace)
  })));
  const direct = config.fallbackMessages !== void 0;
  const first = direct ? void 0 : fallbackCatalogs.shift();
  const [messages, fallbackMessages] = await Promise.all([
    selectNamespaceMessages(config.messages, selectedNamespace),
    direct ? selectNamespaceMessages(config.fallbackMessages, selectedNamespace) : first?.messages
  ]);
  const defaultTranslationValues = config.defaultTranslationValues ? Object.fromEntries(Object.entries(config.defaultTranslationValues).filter(
    ([, value]) => typeof value !== "function"
  )) : void 0;
  const dropped = [];
  const quote = (names) => names.map((name) => `"${name}"`).join(", ");
  const functionNames = [.../* @__PURE__ */ new Set([...Object.keys(config.functions ?? {}), ...fallbackConfigs.flatMap((entry) => Object.keys(entry.functions ?? {}))])];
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
    fallbackLocale: first?.locale ?? config.fallbackLocale,
    fallbackMessages,
    fallbackCatalogs: fallbackCatalogs.length > 0 ? fallbackCatalogs : void 0,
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

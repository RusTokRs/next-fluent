import React from 'react';
import { FluentProvider } from './client.js';
import { getRequestConfigSnapshot } from './server.js';
import type { MessageSource } from './catalog';
import type { NamespaceSelection } from './types';
import { normalizeNamespaceSelection } from './namespace-selection';
import { fallbackLoadLocales } from './catalog-fallbacks';

export interface FluentServerProviderProps {
  children: React.ReactNode;
  locale?: string;
  /** Load and forward only these namespaces (plus their referenced messages and terms). */
  namespace?: NamespaceSelection;
}

function selectNamespaceMessages(
  messages: MessageSource,
  namespace: NamespaceSelection | undefined
): Promise<MessageSource>;
function selectNamespaceMessages(
  messages: undefined,
  namespace: NamespaceSelection | undefined
): Promise<undefined>;
function selectNamespaceMessages(
  messages: MessageSource | undefined,
  namespace: NamespaceSelection | undefined
): Promise<MessageSource | undefined>;
async function selectNamespaceMessages(
  messages: MessageSource | undefined,
  namespace: NamespaceSelection | undefined
): Promise<MessageSource | undefined> {
  if (messages === undefined || namespace === undefined) return messages;
  // Keep the full FTL parser out of the default provider dependency graph.
  const { pickMessages } = await import('./pick-messages');
  return pickMessages(messages, namespace);
}

/** Loads one request snapshot and forwards its serializable values to the client boundary. */
export async function FluentServerProvider({ children, locale, namespace }: FluentServerProviderProps) {
  // Snapshot before the first await: the same immutable selection must drive
  // both the loader and the later catalog-pruning pass.
  const selectedNamespace = normalizeNamespaceSelection(namespace);
  const config = await getRequestConfigSnapshot(locale, selectedNamespace);
  const fallbackConfigs = await Promise.all(
    fallbackLoadLocales(
      config.locale, config.fallbackLocale, config.fallbackMessages !== undefined, config.fallbackLocales
    ).map((target) => getRequestConfigSnapshot(target, selectedNamespace))
  );
  const fallbackCatalogs = await Promise.all(fallbackConfigs.map(async (entry) => ({
    locale: entry.locale,
    messages: await selectNamespaceMessages(entry.messages, selectedNamespace),
  })));
  const direct = config.fallbackMessages !== undefined;
  const first = direct ? undefined : fallbackCatalogs.shift();
  const [messages, fallbackMessages] = await Promise.all([
    selectNamespaceMessages(config.messages, selectedNamespace),
    direct ? selectNamespaceMessages(config.fallbackMessages, selectedNamespace) : first?.messages,
  ]);
  const defaultTranslationValues = config.defaultTranslationValues
    ? Object.fromEntries(Object.entries(config.defaultTranslationValues).filter(([, value]) =>
        typeof value !== 'function'
      ))
    : undefined;

  // A function is code, so nothing here could forward one even in principle —
  // not a Fluent function, not a callback rich value, not an error hook. Left
  // unsaid, every one of them produces a page that behaves differently on the
  // two sides of the boundary with nothing to say why: `t('price')` formats on
  // the server and renders its own key in a Client Component, a `{rich}`
  // placeholder loses its callback, a custom fallback reverts to the default.
  const dropped: string[] = [];
  const quote = (names: string[]) => names.map((name) => `"${name}"`).join(', ');

  const functionNames = [...new Set([...Object.keys(config.functions ?? {}), ...fallbackConfigs.flatMap((entry) => Object.keys(entry.functions ?? {}))])];
  if (functionNames.length > 0) {
    dropped.push(`Fluent function${functionNames.length === 1 ? '' : 's'} ${quote(functionNames)}`);
  }
  const callbackValues = Object.entries(config.defaultTranslationValues ?? {})
    .filter(([, value]) => typeof value === 'function')
    .map(([name]) => name);
  if (callbackValues.length > 0) {
    dropped.push(`callback defaultTranslationValues ${quote(callbackValues)}`);
  }
  if (typeof config.onError === 'function') dropped.push('`onError`');
  if (typeof config.getMessageFallback === 'function') dropped.push('`getMessageFallback`');

  if (dropped.length > 0 && process.env.NODE_ENV !== 'production') {
    const joined =
      dropped.length === 1
        ? dropped[0]
        : `${dropped.slice(0, -1).join(', ')} and ${dropped[dropped.length - 1]}`;
    console.warn(
      `[next-fluent] <FluentServerProvider> cannot forward ${joined}: a function is code, so it ` +
        'cannot cross the Server Component boundary. Client Components will not format these ' +
        'messages the way the server does. Define them on a `<FluentProvider …>` inside a ' +
        '`\'use client\'` wrapper as well.'
    );
  }

  return React.createElement(FluentProvider, {
    locale: config.locale,
    messages,
    fallbackLocale: first?.locale ?? config.fallbackLocale,
    fallbackMessages,
    fallbackCatalogs: fallbackCatalogs.length > 0 ? fallbackCatalogs : undefined,
    defaultTranslationValues,
    timeZone: config.timeZone,
    now: config.now,
    // Only serializable config crosses the RSC boundary; `onError` /
    // `getMessageFallback` must be defined in a client component.
    formats: config.formats,
    useIsolating: config.useIsolating,
    strictNamespace: config.strictNamespace,
    children,
  });
}

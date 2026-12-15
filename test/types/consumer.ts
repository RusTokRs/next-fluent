import { useTranslations, useMessages, FluentProvider, FormattedMessage } from '../../dist/client.js';
import { getTranslations, getFormatter, setRequestConfig } from '../../dist/server.js';
import { defineRouting, type DomainConfig } from '../../dist/routing.js';
import { createNavigation } from '../../dist/navigation.js';
import { hasLocale } from '../../dist/utils.js';
import { FluentErrorCode } from '../../dist/errors.js';
import { pickMessages } from '../../dist/pick-messages.js';
import { jsonToFluent } from '../../dist/catalog.js';
import { checkCatalogs } from '../../dist/check.js';
import { analyzeUsage, formatUsageReport, type UsageReport } from '../../dist/usage.js';
import { createElement, type ComponentProps, type ReactNode } from 'react';
import { FluentServerProvider } from '../../dist/server-provider.js';
import { createI18n } from '../../dist/factory.js';

const t = useTranslations('app');
t('hello', { name: 'Ada' });
// @ts-expect-error Typed message arguments reject unknown variables
t('hello', { name: 'Ada', extra: 'nope' });
t('title');

createElement(FormattedMessage, { id: 'app-hello', args: { name: 'Ada' } });
createElement(FormattedMessage, { id: 'app-title' });
// @ts-expect-error Required message arguments must be supplied
createElement(FormattedMessage, { id: 'app-hello' });
// @ts-expect-error Unknown message arguments are rejected
createElement(FormattedMessage, { id: 'app-hello', args: { name: 'Ada', extra: 'nope' } });
// @ts-expect-error Arguments for one message cannot be paired with another message's key
createElement(FormattedMessage, { id: 'app-title', args: { name: 'Ada' } });
// @ts-expect-error Unknown message keys are rejected
createElement(FormattedMessage, { id: 'app-unknown' });
// @ts-expect-error Unknown message key
t('unknown');
// @ts-expect-error Required Fluent variable is missing
t('hello');

async function serverConsumer() {
  const translate = await getTranslations('app');
  translate('hello', { name: 'Ada' });
  // @ts-expect-error Unknown server message key
  translate('unknown');
}
void serverConsumer;

const runtime = createI18n({ locales: ['en'], defaultLocale: 'en' });
void runtime.forLocale('en', {
  messages: 'runtime-message = Runtime',
  fallbackMessages: 'runtime-fallback = Fallback',
  namespace: 'runtime',
  useIsolating: false,
});

const routing = defineRouting({
  locales: ['en', 'ru'] as const,
  defaultLocale: 'en',
  pathnames: {
    '/about': { en: '/about-us', ru: '/o-nas' },
    '/products/[id]': { en: '/products/[id]', ru: '/tovary/[id]' },
  },
});
const navigation = createNavigation(routing);
navigation.getPathname({ href: '/about', locale: 'ru' });
navigation.getPathname({ href: { pathname: '/products/[id]', query: { id: 123 } } });
// @ts-expect-error Unknown route
navigation.getPathname({ href: '/abut' });
// @ts-expect-error Unsupported locale
navigation.getPathname({ href: '/about', locale: 'fr' });
// @ts-expect-error Dynamic route requires its parameter
navigation.getPathname({ href: { pathname: '/products/[id]', query: {} } });
// @ts-expect-error Dynamic route strings do not provide their required path parameters
navigation.getPathname({ href: '/products/[id]' });
// @ts-expect-error Query-string shorthand cannot substitute for dynamic path parameters
navigation.getPathname({ href: '/products/[id]?id=123' });

// V3: locale guard, named formats and error handling are typed.
const locales = ['en', 'ru'] as const;
if (hasLocale(locales, 'ru')) {
  const value: string = 'ru';
  void value;
}
void useMessages();

setRequestConfig(async ({ locale }) => ({
  locale: locale ?? 'en',
  messages: 'a = b',
  fallbackLocales: ['de'] as const,
  useIsolating: false,
  formats: { dateTime: { short: { dateStyle: 'short' } }, number: { percent: { style: 'percent' } } },
  onError: (error) => {
    const code: string = error.code;
    void code;
    if (error.code === FluentErrorCode.MISSING_MESSAGE) void error.key;
  },
  getMessageFallback: ({ namespace, key, error }) => `${namespace ?? ''}${key}${error.code}`,
}));

async function formatterConsumer() {
  const format = await getFormatter();
  format.dateTime(new Date(), 'short');
  format.dateTime(new Date(), { dateStyle: 'full' });
  format.number(1, 'percent');
  format.list(['a', 'b'], { type: 'conjunction' });
}
void formatterConsumer;

export function ProviderConsumer({ children }: { children: ReactNode }) {
  return createElement(FluentProvider, {
    locale: 'en',
    messages: 'a = b',
    fallbackCatalogs: [{ locale: 'de', messages: 'a = c' }],
    strictNamespace: true,
    useIsolating: false,
    formats: { number: { percent: { style: 'percent' } } },
    onError: (error) => void error.code,
    getMessageFallback: ({ key }) => key,
    children,
  });
}

// Roadmap APIs: per-locale prefixes, attributes, plain text, JSON catalogs and
// catalog pruning must be typed like everything else.
const prefixedRouting = defineRouting({
  locales: ['en', 'en-US', 'ru'] as const,
  defaultLocale: 'en',
  localePrefix: { mode: 'as-needed', prefixes: { 'en-US': '/usa', ru: '/rus' } },
});
void prefixedRouting;
// @ts-expect-error Unknown prefix mode
defineRouting({ locales: ['en'] as const, defaultLocale: 'en', localePrefix: { mode: 'sometimes' } });

function attributesConsumer() {
  const attrs: Record<string, string> = t.attrs('field', { label: 'Save' });
  const plain: string = t.plain('title');
  void attrs;
  void plain;
  // @ts-expect-error Unknown message key
  t.attrs('unknown');
}
void attributesConsumer;

async function jsonCatalogConsumer() {
  const translate = await getTranslations({ messages: { 'app-hello': 'Hi {name}' } });
  translate('app-hello', { name: 'Ada' });
  const picked: string = pickMessages('app-hello = Hi', 'app');
  const json: string = jsonToFluent({ hello: 'Hi' });
  const report = checkCatalogs({ en: 'a = 1', ru: 'a = 1' }, { referenceLocale: 'en' });
  void report.issues;
  void picked;
  void json;
}
void jsonCatalogConsumer;

async function usageAnalysisConsumer() {
  const report: UsageReport = analyzeUsage(
    { en: 'app-hello = Hi' },
    [{ path: 'app/page.tsx', content: "const t = useTranslations();\nt('app-hello');" }],
    { referenceLocale: 'en', reportUnused: true, ignore: ['legacy'] }
  );
  const unused = report.issues.filter((issue) => issue.kind === 'unused');
  const text: string = formatUsageReport(report);
  void unused;
  void text;
}
void usageAnalysisConsumer;

export function JsonProviderConsumer({ children }: { children: ReactNode }) {
  return createElement(FluentProvider, {
    locale: 'en',
    messages: { 'app-title': 'Title {version}' },
    children,
  });
}

// Domain overrides flow through all configuration entry points.
import type { I18nConfig, I18nMiddlewareOptions, NavigationConfig } from '../../dist/types.js';
const domain: DomainConfig = {
  domain: 'example.com', defaultLocale: 'en', locales: ['en', 'ru'],
  localePrefix: { mode: 'as-needed', prefixes: { ru: '/russian' } },
};
const domainRouting = defineRouting({
  locales: ['en', 'ru'] as const, defaultLocale: 'en', domains: [domain],
});
const domainMiddleware: I18nMiddlewareOptions = domainRouting;
const domainNavigation: NavigationConfig = domainRouting;
const domainFactory: I18nConfig = domainRouting;
const namespaceAwareFactory: I18nConfig = {
  locales: ['en', 'ru'],
  defaultLocale: 'en',
  loadMessages: async (locale, namespace) => {
    const selected = namespace === undefined
      ? ['common']
      : typeof namespace === 'string' ? [namespace] : namespace;
    return selected.map((name) => `${name} = ${locale}`);
  },
};
const namespaceProviderProps: ComponentProps<typeof FluentServerProvider> = {
  children: null,
  locale: 'en',
  namespace: ['common', 'checkout'],
};
void namespaceAwareFactory;
void namespaceProviderProps;
createNavigation(domainNavigation);
void domainMiddleware;
void domainFactory;
// @ts-expect-error Unknown domain prefix mode
const invalidDomain: DomainConfig = { domain: 'example.com', defaultLocale: 'en', localePrefix: 'sometimes' };
void invalidDomain;

function immutableRoutingConsumer() {
  // A mutable input (rather than `as const`) ensures readonly comes from the API.
  const input = {
    locales: ['en', 'ru'] as ['en', 'ru'], defaultLocale: 'en' as const,
    localePrefix: { mode: 'always' as const, prefixes: { ru: '/rus' } },
    pathnames: { '/products/[id]': { en: '/products/[id]', ru: '/tovary/[id]' } },
    domains: [{ domain: 'example.com', defaultLocale: 'en', locales: ['en', 'ru'],
      localePrefix: { mode: 'as-needed' as const, prefixes: { ru: '/russian' } } }],
    localeCookie: { name: 'LANG', path: '/' }, trustedHosts: ['example.com'],
  };
  const immutable = defineRouting(input);
  const locales: readonly ['en', 'ru'] = immutable.locales;
  const middleware: I18nMiddlewareOptions = immutable;
  const factory: I18nConfig = immutable;
  const nav = createNavigation(immutable);
  nav.getPathname({ href: { pathname: '/products/[id]', query: { id: 42 } }, locale: 'ru' });
  // @ts-expect-error Locale inference is retained
  nav.getPathname({ href: { pathname: '/products/[id]', query: { id: 42 } }, locale: 'de' });
  // @ts-expect-error Route inference is retained
  nav.getPathname({ href: '/unknown' });
  // @ts-expect-error Required parameter inference is retained
  nav.getPathname({ href: { pathname: '/products/[id]', query: {} } });
  // @ts-expect-error Root settings are readonly
  immutable.defaultLocale = 'en';
  // @ts-expect-error Locales are a readonly tuple
  immutable.locales.push('en');
  if (typeof immutable.localePrefix === 'object') {
    // @ts-expect-error Global prefix mode is readonly
    immutable.localePrefix.mode = 'always';
    // @ts-expect-error Global prefix entries are readonly
    immutable.localePrefix.prefixes!.ru = '/changed';
  }
  // @ts-expect-error Translated pathnames are readonly
  immutable.pathnames['/products/[id]'].ru = '/changed/[id]';
  // @ts-expect-error Route entries are readonly
  immutable.pathnames['/products/[id]'] = input.pathnames['/products/[id]'];
  // @ts-expect-error Domain properties are readonly
  immutable.domains![0].domain = 'changed.test';
  // @ts-expect-error Domain locale arrays are readonly
  immutable.domains![0].locales!.push('ru');
  const prefix = immutable.domains![0].localePrefix;
  if (typeof prefix === 'object') {
    // @ts-expect-error Domain prefix entries are readonly
    prefix.prefixes!.ru = '/changed';
  }
  if (typeof immutable.localeCookie === 'object') {
    // @ts-expect-error Cookie options are readonly
    immutable.localeCookie.name = 'CHANGED';
  }
  // @ts-expect-error Trusted hosts are readonly
  immutable.trustedHosts![0] = 'changed.test';

  // The input remains mutable, and both defineRouting overloads are readonly.
  input.localePrefix.prefixes.ru = '/new';
  input.domains[0].locales.push('en');
  const withoutPathnames = defineRouting({ locales: ['en'], defaultLocale: 'en' });
  // @ts-expect-error Readonly also applies to the overload without pathnames
  withoutPathnames.defaultLocale = 'en';
  void locales; void middleware; void factory;
}
void immutableRoutingConsumer;

// @ts-expect-error Fallback locale entries must be strings.
setRequestConfig(() => ({ messages: '', fallbackLocales: [123] }));
// @ts-expect-error Serializable fallback catalogs must contain a message source.
createElement(FluentProvider, { locale: 'en', messages: '', fallbackCatalogs: [{ locale: 'de' }], children: null });


// V133: every navigation entry retains route identity and parameter cardinality.
const typedRoutes = createNavigation(defineRouting({
  locales: ['en', 'ru'], defaultLocale: 'en',
  pathnames: {
    '/about': '/about',
    '/items/[id]': '/items/[id]',
    '/files/[...slug]': '/files/[...slug]',
    '/docs/[[...rest]]': '/docs/[[...rest]]',
    '/teams/[team]/[[...tail]]': '/teams/[team]/[[...tail]]',
  },
}));
typedRoutes.getPathname({ href: { pathname: '/about' } });
typedRoutes.getPathname({ href: { pathname: '/docs/[[...rest]]' } });
typedRoutes.getPathname({ href: { pathname: '/docs/[[...rest]]', query: { rest: [], page: 2 } } });
typedRoutes.getPathname({ href: { pathname: '/items/[id]', query: { id: 1n } } });
typedRoutes.getPathname({ href: { pathname: '/files/[...slug]', query: { slug: ['a', 'b'] } } });
typedRoutes.getPathname({ href: { pathname: '/teams/[team]/[[...tail]]', query: { team: 'core' } } });
// @ts-expect-error Single-segment parameters cannot be arrays
typedRoutes.getPathname({ href: { pathname: '/items/[id]', query: { id: ['a'] } } });
// @ts-expect-error Required catch-all must contain at least one segment
typedRoutes.getPathname({ href: { pathname: '/files/[...slug]', query: { slug: [] } } });
// @ts-expect-error Required catch-all cannot omit its query
typedRoutes.getPathname({ href: { pathname: '/files/[...slug]' } });
// @ts-expect-error Optional tail does not make the required team optional
typedRoutes.getPathname({ href: { pathname: '/teams/[team]/[[...tail]]', query: { tail: [] } } });
// @ts-expect-error Optional catch-all values must be valid route scalars
typedRoutes.getPathname({ href: { pathname: '/docs/[[...rest]]', query: { rest: { bad: true } } } });

function typedRedirectConsumer() {
  typedRoutes.redirect({ href: { pathname: '/items/[id]', query: { id: 42 } }, locale: 'ru' });
  typedRoutes.permanentRedirect({ pathname: '/files/[...slug]', query: { slug: 'a' } });
  typedRoutes.redirect({ href: '/about' }, 'replace');
  // @ts-expect-error Wrapped redirects must reject unknown routes
  typedRoutes.redirect({ href: '/unknown' });
  // @ts-expect-error Wrapped redirects must require dynamic parameters
  typedRoutes.redirect({ href: { pathname: '/items/[id]', query: {} } });
  // @ts-expect-error Redirect locale inference must match other navigation methods
  typedRoutes.permanentRedirect('/about', { locale: 'fr' });
}
void typedRedirectConsumer;


// TypeGen emits separate attribute metadata. Keep this explicit augmentation
// as a consumer-side regression fixture, including an attribute-only owner.
declare global {
  interface FluentMessages {
    'app-field': { text: string };
    'app.field': { text: string };
    'app-settings-save-button': { name: string };
    'app.settings.save.button': { name: string };
  }
  interface FluentMessageAttributes {
    'app-field': { label: string };
    'app.field': { label: string };
    'app-only': Record<string, never>;
    'app.only': Record<string, never>;
    'app-list': { label: string };
    'app.list': { label: string };
    'app-settings-only-field': { hint: string };
    'app.settings.only.field': { hint: string };
  }
}
t.attrs('field', { label: 'Save' });
t.attrs('only');
// @ts-expect-error Attribute arguments are independent of value arguments
t.attrs('field', { text: 'Wrong' });
// @ts-expect-error Attribute variables must be supplied
t.attrs('field');
// @ts-expect-error Attribute-only owners do not become value keys
t('only');
t.rich('hello', { name: 'Ada', link: (children: ReactNode) => children });
t.rich('hello', { name: createElement('strong', null, 'Ada') });
t.rich('title', { link: (children: ReactNode) => children });
// @ts-expect-error Rich calls require the message's variables
t.rich('hello', { link: (children: ReactNode) => children });
// @ts-expect-error Rich calls cannot omit required values
t.rich('hello');
async function serverAttributesConsumer() {
  const translate = await getTranslations('app');
  translate.attrs('only');
  translate.attrs('field', { label: 'Save' });
  // @ts-expect-error Server attributes require the same variables
  translate.attrs('field', { text: 'Wrong' });
}
void serverAttributesConsumer;


// FormattedMessage accepts required rich variables via values without dummy args.
createElement(FormattedMessage, { id: 'app-hello', values: { name: createElement('b', null, 'Ada') } });
createElement(FormattedMessage, { id: 'app-hello', values: { name: 'Ada', link: (children: ReactNode) => children } });
// @ts-expect-error Values must contain the required variable when args are omitted
createElement(FormattedMessage, { id: 'app-hello', values: { link: (children: ReactNode) => children } });

// Raw lookup has a wider structural key space than strict value lookup,
// but it must still enforce the corresponding required arguments.
t.raw('only');
t.raw('list', { label: 'Save' });
t.raw('field', { text: 'Value' });
// @ts-expect-error Raw attribute-only lookup requires all attribute variables
t.raw('list');
// @ts-expect-error Raw lookup of a value uses the value schema
t.raw('field', { label: 'Wrong' });
// @ts-expect-error Raw lookup rejects unknown keys
t.raw('unknown');
// @ts-expect-error Raw-only owner is not a value key
t('list');
const nestedDot = useTranslations('app.settings');
const nestedDash = useTranslations('app-settings');
nestedDot('save-button', { name: 'Ada' });
nestedDot('save.button', { name: 'Ada' });
nestedDash('save-button', { name: 'Ada' });
nestedDash('save.button', { name: 'Ada' });
nestedDot.raw('only-field', { hint: 'Hint' });
nestedDash.attrs('only.field', { hint: 'Hint' });
// @ts-expect-error Canonical namespace aliases still require variables
nestedDash('save.button');
// @ts-expect-error Canonical namespace aliases reject unknown keys
nestedDot('unknown');
// @ts-expect-error Attribute-only raw keys are not value keys
nestedDash('only.field');
async function rawServerConsumer() {
  const translate = await getTranslations('app-settings');
  translate('save.button', { name: 'Ada' });
  translate.raw('only.field', { hint: 'Hint' });
  // @ts-expect-error Server raw lookup requires attribute variables
  translate.raw('only.field');
}
void rawServerConsumer;

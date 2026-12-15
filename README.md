# next-fluent

A modern, fast, lightweight localization library for Next.js App Router (React Server Components + Client Components) powered by Mozilla Project Fluent (`.ftl`).

The high-performance Project Fluent alternative to `next-intl`.

## Features

- **Project Fluent Engine**: Full support for Mozilla Fluent syntax, asymmetric localization, terms (`-brand`), complex pluralization (`one`/`few`/`many`), selectors, and variables via official `@fluent/bundle`.
- **First-Class App Router Support**: Strict separation between Server Components (`@rustokrs/next-fluent/server`) and Client Components (`@rustokrs/next-fluent/client`), fully compatible with React 19.
- **Rich Text & React Node Interpolation** (via `t.rich()` / `<FormattedMessage>`): Pass React components directly into message variables (`{ user: <UserProfile /> }`) and format interactive tags (`<link>docs</link>`, `<br>`). Plain `t()` always returns a string and refuses React-element interpolation.
- **Locale-Aware Routing & Navigation**: Centralized `defineRouting` with localized pathnames (`/about` -> `/about-us` / `/o-nas`), custom domain routing, and automatic URL rewriting without 404s.
- **Next.js Webpack & Turbopack Plugin**: Seamless zero-boilerplate configuration binding via `@rustokrs/next-fluent/plugin`.
- **Synchronized Request Snapshot**: `<FluentServerProvider>` passes messages, fallback messages, serializable default values, time zone, and `now` from the server request snapshot to Client Components. Missing messages automatically fall back to the configured `defaultLocale`; an explicit `fallbackLocale` overrides it, while `fallbackMessages` supplies the fallback catalog directly.
- **Full Type Safety**: Type generation powered by `@fluent/syntax` AST with TypeScript declaration merging (`declare global { interface FluentMessages extends AppMessages {} }`) and automatic namespace key autocompletion.
- **Static Rendering**: `setRequestLocale()` keeps localized routes prerenderable (`●`/`○` in `next build`); the CI fixture asserts it.
- **Production Error Handling**: `onError` / `getMessageFallback` with typed `FluentErrorCode`s instead of hard-coded `console` noise.
- **Cacheable Responses**: the locale cookie is only written on document requests when the stored value changes — a returning visitor never invalidates a cached page — and responses whose locale was *detected* rather than spelled in the URL carry `Vary: Accept-Language, Cookie`, so a shared cache cannot replay one visitor's language to the next. The first hit from a cookie-less client does carry `Set-Cookie`; prefixed pages such as `/ru/about` stay shared-cacheable.
- **SEO**: automatic `Link: <url>; rel="alternate"; hreflang="…"` headers for every localized route, `x-default` included when there is no domain routing.
- **Bounded LRU Caching**: Resource and bundle caches verify exact source equality even when 32-bit hashes collide. Resource, ordinary bundle, and custom-function bundle caches each have a 32 MiB UTF-8 source-byte budget in addition to their entry limits. This accounts for retained source size, not exact JS heap allocation. Custom-function bundles share a global 500-entry LRU budget across all function tables, with weak ownership so discarded tables do not retain request-specific closures. Large function signatures bypass bundle caching rather than growing cache keys without bound. Library-created shared bundles and parsed resources are read-only snapshots: their AST, locale list and function table cannot be edited, and adding resources after publication is rejected. For intentional bundle mutation, create a private bundle with `disableCache: true` (or use your own FluentBundle). Internal underscore-prefixed maps are implementation details, not a mutation API. `clearBundleCache()` drops all ordinary and custom-function cache entries.
- **Clean Standards**: Uses standard `NEXT_LOCALE` cookie and `x-next-locale` headers.

---

## Installation

```bash
npm install @rustokrs/next-fluent
```

The npm package is scoped as `@rustokrs/next-fluent`; the CLI command remains `next-fluent`.

### Cache Components (Next.js 16)

`cacheComponents: true` is supported. Verified on Next.js 16.3.6: localized
routes that call `getTranslations()` prerender as **Static**, and a route that
reads request data inside `<Suspense>` prerenders as **Partial Prerender**:

```tsx
import { Suspense } from 'react';
import { headers } from 'next/headers';
import { getTranslations } from '@rustokrs/next-fluent/server';

async function Greeting() {
  const ua = (await headers()).get('user-agent');   // dynamic
  const t = await getTranslations();                // safe inside the boundary
  return <p data-ua={ua}>{t('hello')}</p>;
}

export default function Page() {
  return <Suspense fallback={<p>loading</p>}><Greeting /></Suspense>;
}
```

The one thing that will fail is unrelated to this library: under
`cacheComponents`, a route that reads `cookies()`, `headers()`, `params` or
`searchParams` **outside** a `<Suspense>` boundary is a build error in any app.
Wrap the access, cache it with `"use cache"`, or set `export const instant =
false` for that route.

### Supported versions

| | |
| --- | --- |
| Next.js | 15.3 – 16.x (App Router) |
| React | 19+ |
| Node.js | 22+ |
| TypeScript | 5.1+ (required by Next.js 16) |

Both Next.js majors are verified in CI on every push: `.github/workflows/ci.yml`
runs an 8-cell matrix (Node 22 and 24 × Next 15 and 16 × Ubuntu and Windows) over
the same integration fixture, which covers the `middleware.ts` → `proxy.ts` rename
and Turbopack being the default bundler for `next build`. Locally, `npm run check`
runs the fixture against both majors in one go (`test:next` then `test:next:16`).

The package's own versioning rule (patch fixes, minor may break while the major
is 0, 1.0.0 switches to strict SemVer) is in
[`SECURITY.md`](./SECURITY.md#supported-versions); releases are cut by the
Publish workflow described under [Releasing](#releasing).

The floor is the **oldest version that still receives updates**, not the newest
one available: Node.js 20 reached end of life on 2026-04-30, so 22 is the oldest
supported LTS, and Next.js 15.3 is where the top-level `turbopack` config landed
(15.0–15.2 needed the old `experimental.turbo` spelling, so that branch is gone
rather than carried). Next.js 15.5.x still receives backports, which is why 15 is
not dropped.

---

## Quick Start

### 1. Next.js Configuration (`next.config.mjs`)

Wrap your Next.js config with `createNextFluentPlugin` to automatically bind your server request config across Webpack and Turbopack:

```javascript
import createNextFluentPlugin from '@rustokrs/next-fluent/plugin';

const withNextFluent = createNextFluentPlugin('./src/i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {};

export default withNextFluent(nextConfig);
```

A CommonJS `next.config.js` — still the default in most apps — works too. The
plugin ships a real CJS build whose `module.exports` *is* the factory, so there
is no `.default` to remember:

```javascript
const createNextFluentPlugin = require('@rustokrs/next-fluent/plugin');

const withNextFluent = createNextFluentPlugin('./src/i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {};

module.exports = withNextFluent(nextConfig);
```

### 2. Routing Configuration (`src/i18n/routing.ts`)

Define your locales, prefixes, and optional localized URL slugs:

```typescript
import { defineRouting } from '@rustokrs/next-fluent/routing';

export const routing = defineRouting({
  locales: ['en', 'ru', 'de'] as const,
  defaultLocale: 'en',
  // Required by production middleware when no domains[] entries are configured.
  trustedHosts: ['example.com', 'www.example.com'],
  // 'always' | 'as-needed' | 'never', or an object with per-locale prefixes:
  // localePrefix: { mode: 'as-needed', prefixes: { 'en-US': '/usa', ru: '/rus' } }
  localePrefix: 'as-needed',
  pathnames: {
    '/about': {
      en: '/about-us',
      ru: '/o-nas',
      de: '/ueber-uns',
    },
  },
});
```

`defineRouting()` returns an independent, deeply frozen snapshot of the supported
plain-object/array settings: locales, prefix maps, localized pathnames, domain
entries, cookie options and trusted hosts. The result is deeply `readonly` in
TypeScript; locale and route inference are preserved. Input objects are **not**
frozen, and changing them later does not change an existing routing definition.
To change routing, create a new definition instead of mutating the returned one.
Pass the same snapshot to `createNavigation`, `createI18nMiddleware` or `createI18n`
to keep their rules in sync; raw mutable configs passed directly to these
factories do not gain this snapshot guarantee.

Prefix validation checks the **effective** map, including implicit `/{locale}`
defaults. For `locales: ['en', 'ru']`, `{ prefixes: { ru: '/en' } }` is rejected
because English already uses `/en`; `{ prefixes: { en: '/english', ru: '/en' } }`
is valid. Equal prefixes and nested prefixes such as `/en` and `/en/region` are
rejected at configuration time, including in `as-needed` and `never` (where
prefixes can still signal a locale switch).

For overlapping `pathnames`, precedence is determined segment by segment:
**static → `[id]` → `[...slug]` → `[[...slug]]`**. For example, `/docs/new` wins
over `/docs/[id]`, and `/docs/[id]` wins over `/docs/[...slug]` for `/docs/42`,
regardless of declaration order. A concrete parent wins over an optional empty
tail. Public URLs are ranked using the locale's translated templates; internal
fallbacks use the internal templates. Explicit parameterized internal templates
in URL objects retain their identity before query parameters are substituted.
Typed URL objects require scalar values for `[id]`, a scalar or non-empty tuple
for `[...slug]`, and an optional scalar or array for `[[...slug]]`. An ordinary
array of unknown length must be checked for non-emptiness before it is passed
to a typed required catch-all. Static and optional-only routes can omit `query`.
Both `redirect()` and `permanentRedirect()` accept the same typed URL objects
as `getPathname()`, directly or inside the `{ href, locale }` wrapper.
Middleware and internal URL rewrites instead treat incoming paths as concrete
values, including literal brackets. Optional catch-all routes with an empty
path tail preserve same-named query parameters in alternate links. Absolute
URL objects constructed from a host also preserve the `query` field.

#### Per-domain locale prefixes

Each `domains[]` entry can override `localePrefix`, using the same mode or
`{ mode, prefixes }` shape as the global setting:

```ts
const routing = defineRouting({
  locales: ['en', 'de', 'ru'] as const,
  defaultLocale: 'en',
  localePrefix: 'always',
  domains: [
    { domain: 'example.com', defaultLocale: 'en', localePrefix: 'never' },
    {
      domain: 'example.eu', defaultLocale: 'de', locales: ['de', 'ru'],
      localePrefix: { mode: 'as-needed', prefixes: { ru: '/russian' } },
    },
  ],
});
// en: https://example.com/about
// de: https://example.eu/about
// ru: https://example.eu/russian/about
```

An omitted domain setting inherits the global `localePrefix`. An explicit
setting replaces it **in full** (prefix maps are not merged); an object without
`mode` defaults to `always`. Prefix-map keys must belong to that domain's
locales. Omitted `locales` means only the domain's `defaultLocale` is served.
Domain membership and prefix-map keys use exact canonical locale identities (aliases such as `en_GB` and `en-GB` are equivalent). A configured `en` does not implicitly include `en-GB`; language fallback remains available for request locale negotiation.
`as-needed` uses the **target domain's** default locale, and `forcePrefix` is a
no-op on a domain using `never`. Domain prefix conflicts are checked within that
domain's locales, using their spelling from the global `locales` array. Separate
domains can reuse the same prefix.

Middleware selects rules by request host. Navigation selects the first domain
supporting the target locale; `getPathname({ href, locale, domain })` can supply
the current host (including a port), which is preferred when it supports the
locale and keeps same-domain results relative. Without `locale`, its domain's
default locale is used. Cross-domain links use HTTPS. Explicit locale switches through `Link` or router
methods may temporarily include a prefix on multi-locale domains to update the
locale cookie before redirecting to the canonical URL. Public custom prefixes
always rewrite to the actual locale code in `app/[locale]` (for example,
`/russian/about` → `/ru/about`). Domain names may include explicit ports, such as `example.com:8443` or
`example.com:443`; a default port is normalized to the same authority as an
omitted port.

### 3. Server Configuration (`src/i18n/request.ts`)

The `@rustokrs/next-fluent/server`, `/server-provider`, `/factory`, and `/middleware` entry points are server/edge-only. Next.js rejects them when imported from a Client Component; keep these imports in Server Components, route handlers, proxy/middleware files, and server-side configuration. Client Components should use the package root or `/client` entry.

Configure message catalogs and request-level settings:

```typescript
import { setRequestConfig } from '@rustokrs/next-fluent/server';
import { readCatalogFromRoot } from '@rustokrs/next-fluent/catalog-reader';
import path from 'node:path';
import { routing } from './routing';

const messagesDirectory = path.resolve(process.cwd(), 'messages');

export default setRequestConfig(async ({ locale }) => {
  const resolvedLocale = routing.locales.find((item) => item === locale) ?? routing.defaultLocale;
  const messages = await readCatalogFromRoot(messagesDirectory, `${resolvedLocale}.ftl`);

  return {
    locale: resolvedLocale,
    messages,
    timeZone: 'UTC',
    now: new Date(),
  };
});

`readCatalogFromRoot(root, ...segments)` is asynchronous and accepts path components separately,
rejects absolute paths, traversal segments and unsupported extensions, and
checks the resolved target after following symlinks. A symlink to a catalog
outside the configured root is rejected; an in-root symlink remains supported.
Only regular files are accepted (named pipes and other special files are rejected).
The root and its parent directories must be controlled by the application, not
concurrently writable by untrusted users; path checks do not provide a sandbox
against arbitrary concurrent filesystem mutations.
The lightweight `catalog-reader` entry is intended for server request loaders;
the same functions are re-exported from `catalog-io` for CLI and tooling use.

### 4. Proxy or middleware (`proxy.ts` on Next.js 16; `middleware.ts` on Next.js 15)

Enable automatic URL prefixing, internal rewrites for App Router `[locale]` folders, and `Accept-Language` detection:

```typescript
import { createI18nMiddleware } from '@rustokrs/next-fluent/middleware';
import { routing } from './src/i18n/routing';

export default createI18nMiddleware(routing);

export const config = {
  matcher: ['/', '/((?!api|_next|_vercel|.*\\..*).*)'],
};
```

> **Hardening**: production middleware requires a validated `trustedHosts` allow-list and rejects foreign `Host` headers with `421 Misdirected Request` before issuing redirects or alternate URLs. If `domains[]` is configured, its hostnames are used automatically; otherwise set `trustedHosts: ['example.com', 'www.example.com']` in the routing config. A reverse proxy that rewrites `Host` must list both the proxy-facing host and the public forwarded host. In development the option remains optional and a one-time warning is emitted when public URLs are built without it. The wildcard lists subdomains only: `*.example.com` does **not** cover the apex, so list `example.com` as well when it is served.

#### Telling the server which locales exist

Catalog fallback uses structural parents, symmetric CLDR regional-script equivalents, and the same-language regional parent table from CLDR 48.2. Region-qualified requests can try their likely-script spelling even when it matches the language default (`ru-RU → ru-Cyrl-RU → ru-Cyrl`); an explicit script is removed only when it matches the region's likely script (`en-Latn-GB → en-GB → en-001`). Conflicting scripts are never discarded (`az-Latn-IR` does not fall back through `az-IR`). Unknown `Zzzz` script and `ZZ` region markers retain exact catalog priority but are treated as absent for later fallback. Regional inheritance never introduces another language. Each regional parent is also checked with its equivalent script spelling, before moving to broader catalogs. Exact configured extension-bearing identities remain supported for compatibility. Locale tags are bounded to 64 UTF-8 bytes before parsing and to 64 bytes after canonicalization.

For custom host negotiation, import `parseAcceptLanguage` or `acceptedLanguageRanges` from `@rustokrs/next-fluent/utils`. Both bound the raw header to 4096 UTF-8 bytes and 64 comma-separated ranges, skip malformed ranges, and use exact integer thousandths. The former retains wildcard and q=0 preferences; the latter returns distinct positive, non-wildcard canonical locales. `resolveAcceptLanguage` uses the same syntax boundary and applies the most specific named range to each configured locale. Canonical duplicates keep the highest quality and earliest occurrence on ties. Explicit `q=0` exclusions apply before structural lookup; a positive wildcard only matches unnamed locales, preferring the configured default and then configuration order. An exhausted wildcard continues to the next ranked preference. The resolver returns `undefined` when no acceptable catalog matches; the host's configured default remains its final fallback policy.

`getLocale()` prefers, in order: the locale forwarded by the middleware, the locale cookie, `Accept-Language`, and finally `defaultLocale`. The last two need a list of locales to choose *from* — without one the browser's preference is never consulted and every request falls back to the default. Declare the list once, in a module only the server imports:

```typescript
// src/i18n/server-config.ts
import { configureServerI18n } from '@rustokrs/next-fluent/server';
import { routing } from './routing';

configureServerI18n({ locales: routing.locales, defaultLocale: routing.defaultLocale });
```

Two rules make this work:

- It has to run **before the first `getLocale()` of the request** — that call resolves `next/headers` and every module it imports along the way. An import-time call at the top of `request.ts` is too late by that point, and `routing.ts` is wrong outright because the client imports it too.
- Keep it in its own server-only module, imported from the root layout or the middleware — not from `request.ts` or `routing.ts`.

Each server translation or `FluentServerProvider` catalog read retains one loader and locale configuration throughout its asynchronous primary and fallback loads. A later registration applies to subsequent reads. Changing the pinned request locale discards the previous locale's request defaults and advances the request-config memoization generation, even when returning to an earlier locale; equivalent locale spellings retain both. Configure global loaders at application startup, not per visitor. `createI18n()` detects its own locale without publishing it as the global request locale; an explicit `setRequestLocale()` still applies to every compatible instance. A runtime with its own `loadMessages` uses an independent formatter (explicit zone or system zone) rather than invoking the global loader for format presets. Runtimes without `loadMessages` continue to delegate catalog and formatter loading to the global configuration.

Translation fallback is separate from locale negotiation: when the active locale differs from `defaultLocale` or has configured regional parents, the server automatically loads configured parent catalogs in locale-lookup order, followed by the default catalog and its configured structural parents. Both chains are deduplicated by canonical locale identity, and no unconfigured parent or implicit English catalog is loaded. The same applies to `createI18n({ defaultLocale, loadMessages })`. An explicit `fallbackLocale`, `fallbackMessages` or `fallbackLocales` list overrides automatic inheritance. A supplied `fallbackLocale` is checked before the explicit list; per-call lists replace request-config lists, including an empty list to disable list fallback. Standalone `forLocale({ requestConfig })` loaders do not inherit another runtime's global default. `FluentServerProvider` forwards the complete configured chain as serializable catalogs, retaining each catalog's locale. `FluentProvider` also accepts `fallbackCatalogs: [{ locale, messages }]` after its direct fallback and before prebuilt `fallbackBundles`. If `fallbackMessages` is supplied, it fills that first fallback slot directly instead of loading another catalog. Each message resolves independently, so a partially translated catalog keeps its own translations and fills only missing keys from fallback catalogs. `t.attrs(key)` follows the same per-attribute rule: attributes present in a higher-priority catalog win, and only missing attributes are filled from later catalogs.

Without this module, `Accept-Language` detection is silently inert and `createI18nMiddleware`'s own negotiation is the only thing that honours the browser's preference.

### 5. Root Layout (`app/[locale]/layout.tsx`)

```tsx
import { notFound } from 'next/navigation';
import { FluentServerProvider } from '@rustokrs/next-fluent/server-provider';
import { setRequestLocale, getStaticParams } from '@rustokrs/next-fluent/server';
import { getLocaleDirection, hasLocale } from '@rustokrs/next-fluent';
import { routing } from '@/i18n/routing';

export function generateStaticParams() {
  return getStaticParams(routing.locales); // [{ locale: 'en' }, { locale: 'ru' }, …]
}

export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale, routing.locales);

  return (
    // `dir` comes from CLDR, so adding an RTL locale needs no code change.
    <html lang={locale} dir={getLocaleDirection(locale)}>
      <body>
        <FluentServerProvider locale={locale}>
          {children}
        </FluentServerProvider>
      </body>
    </html>
  );
}
```

> **Static rendering.** Next.js renders layouts and pages independently, so `setRequestLocale(locale)` must be called in **every page and every layout** that should be prerendered — not only in the root layout. Without it, `getTranslations()` falls back to reading request headers and the route silently opts into dynamic rendering (the CI fixture fails the build if any localized route stops being prerendered).

Custom Fluent functions and callback-based rich values must be registered in a Client Component because React cannot serialize functions across the server/client boundary — see [Custom Fluent functions](#custom-fluent-functions) for the request-config option and the client-side half. For consistent date formatting, use `FluentServerProvider` or await `getRequestConfigSnapshot()` before calling the synchronous `getNow()` and `getTimeZone()` helpers.

### 6. Navigation Helpers (`src/i18n/navigation.ts`)

Create type-safe, locale-aware navigation components and hooks:

```typescript
import { createNavigation } from '@rustokrs/next-fluent/navigation';
import { routing } from './routing';

export const { Link, redirect, usePathname, useRouter, getPathname, config } =
  createNavigation(routing);
```

Every URL builder takes `forcePrefix`, which adds the locale prefix even for the
default locale — useful when a link must be unambiguous regardless of the
visitor's stored locale:

```tsx
<Link href="/about" locale="en" forcePrefix>…</Link>  {/* /en/about in as-needed */}
getPathname({ href: '/about', locale: 'en', forcePrefix: true }); // '/en/about'
```

It is a no-op in `localePrefix: 'never'`, where prefixed URLs do not exist.
`redirect()` accepts both `redirect(url, { locale })` and next-intl's
`redirect({ href, locale, forcePrefix }, type)`, so migrating call sites does not
require rewriting them.

A `redirect()` call that names no locale resolves against the **current request
locale** — the one `setRequestLocale` stored — so `redirect('/about')` on a
Russian page goes to `/ru/o-nas`, the same page `useRouter().push('/about')`
would reach. Outside a request scope, where there is no locale to read, it falls
back to `defaultLocale`. Pass `locale` explicitly when the switch is the point of the call. `redirect()` and `permanentRedirect()` use the locale-switch signal for internal paths, including default-locale switches in `as-needed` mode and switches in `never` mode. For absolute domain targets, the signal is added when locale-cookie persistence is enabled; otherwise the canonical domain URL is preserved.

---

## Usage in Components

### Server Components (RSC)

```tsx
import { getTranslations } from '@rustokrs/next-fluent/server';

export default async function StorePage() {
  const t = await getTranslations('Storefront');

  return (
    <main>
      <h1>{t('title')}</h1>
      <p>{t('welcome', { name: 'Alice' })}</p>
    </main>
  );
}
```

### Client Components

```tsx
'use client';

import { useTranslations, useLocale } from '@rustokrs/next-fluent/client';
import { Link } from '@/i18n/navigation';

export function Navigation() {
  const t = useTranslations('nav');
  const locale = useLocale();

  return (
    <nav>
      <span>Current: {locale}</span>
      <Link href="/about">{t('about')}</Link>
    </nav>
  );
}
```

`useNow()` follows the request snapshot: it returns the `now` of the request
config (or of `<FluentServerProvider>`), so server and client render the same
instant. Without one — a bare `FluentProvider` with no `now` — the server-side
render uses the epoch (`1970-01-01T00:00:00Z`, hydration-safe) and the live clock
starts right after mount; pass `now` when the SSR HTML has to show the real date.
Provider `now` changes are visible immediately, and recreating a Date with the
same timestamp does not reset a running clock. Only positive integer update
intervals up to 2,147,483,647 ms start a timer. `useMessages()` returns a detached,
frozen snapshot of FTL source arrays; replace provider catalog props rather than
mutating them in place. Catalog normalization and server request configuration also
reject sparse, inherited or accessor-backed FTL arrays before reading their values.
Translator defaults are captured once (including Date values); explicit per-call
arguments override defaults consistently across plain, rich, raw and attribute APIs.
Provider defaults and named formats are detached on prop changes; replace these
objects instead of mutating them. The clock stores a numeric instant and rejects
invalid dates. The active server request snapshot inherits the same request-store
defaults as server translators and formatters; side-locale snapshots never do.
Changing the registered server configuration invalidates already published
request defaults on the next config read, including synchronous time-zone and
clock helpers, without discarding the request's locale pin. In-flight reads
retain their captured configuration and cannot publish into a newer generation.
Without a provider, navigation uses its configured
default locale, while standalone `useLocale()` still defaults to `en`.

### Rich Text & React Node Interpolation

Pass React components directly into variables or map interactive markup tags:

```ftl
# messages/en.ftl
welcome-banner = Welcome, { $avatar } { $name }! Visit our <terms>Terms</terms> or <help>Help Center</help>.
multiline = Notice:<br>Please read carefully.
```

```tsx
const content = t.rich('welcome-banner', {
  name: user.name,
  avatar: <UserAvatar user={user} />,
  terms: (chunks) => <Link href="/terms" className="underline">{chunks}</Link>,
  help: <HelpBadge />,
});
```

### `t()` / `raw()` contract

- `t(key, args?)` returns a **string**. If the formatted result still contains a React-element placeholder (e.g. `defaultTranslationValues` injected JSX), it throws and directs you to `t.rich()` / `<FormattedMessage>`. Fluent formatting errors fall back to `namespace.key`.
- `t.rich(key, args?)` and `<FormattedMessage />` are the only APIs that produce React nodes. Only complete tags from catalog text are interpreted as rich markup; interpolated strings, function-produced raw markup and error fallback strings remain text. `t.plain()` removes catalog markup while retaining literal interpolation text. The implementation uses the pinned Fluent 0.19.1 pattern-text transform in a per-format view; a custom function receiving an entire referenced rich message may see internal provenance markers, so functions should operate on data arguments rather than rich message fragments. Typed `FormattedMessage` accepts required variables through `args` or through `values` (including React elements); one of those objects must supply the complete required set. Tags in messages are **attribute-free** (`<link>docs</link>`, `<br/>`); attributes belong on the component you pass in. Unsupported markup such as `<a href="…">` is left as escaped text rather than turned into HTML.
- `t.attrs(key, args?)` returns **every attribute of a message in declaration order** — `{ label, 'aria-label', title }` — for spreading onto an element. Missing attributes are filled from fallback catalogs without overwriting attributes already supplied by a higher-priority locale. Bidi isolation marks are stripped, since attribute values belong in HTML attributes.
- `t.plain(key, args?)` returns the message as **plain text**: rich-text markers (`<link>…</link>`, React element tokens) and bidi isolation marks are removed instead of throwing. Use it for `aria-label`, `title`, `alt` and `<meta>` content that shares a message with the visible UI — the marks are invisible but they do end up in the rendered attribute.
- `t.has(key)` answers **whether `t(key)` can render something**: `true` for a message with a value and for an attribute path (`t.has('login.submit')`), `false` for an id that only carries attributes (Fluent allows `id =` with `.attr = …` but no value, and there is nothing to format) and for missing keys. `<FormattedMessage fallback>` uses it, so a caller-supplied fallback is shown instead of the raw key.
- `raw('title')` → `string`, `raw('title', { $name: 'Ada' })` → interpolated `string`, `raw('list')` → ordered `string[]` (both Fluent `[]`-lists and JSON arrays). Missing messages fall back to the key; formatting errors are ignored and the literal `{$placeholders}` remain.
- Message arguments accept strings, numbers, booleans (`true` → `"true"`, Fluent has no boolean type), `Date`, `bigint` and `FluentType` values. `null`/`undefined` and non-Fluent objects are reported through `onError` as `INVALID_ARGUMENT` instead of being silently dropped.

### JSON catalogs

Fluent catalogs are `.ftl` text, but every place that accepts FTL text also
accepts a plain object — `FluentProvider messages`, `setRequestConfig({ loadMessages })`,
`getTranslations({ messages })` and the CLI (`.json` files next to `.ftl`):

```tsx
<FluentProvider locale={locale} messages={{ 'nav-home': 'Home', greeting: 'Hi {name}!' }}>
```

Mapping rules:

| JSON | FTL |
| --- | --- |
| `{ "nav": { "home": "Home" } }` | `nav-home = Home` (addressable as `t('nav.home')` or `t('nav-home')`) — a dashes key is looked up first, so `t('nav.home')` finds the message `nav-home` before any `nav` message's `.home` attribute |
| `{ "hello": "Hi {name}!" }` / `{ $name }` | `hello = Hi { $name }!` |
| `{ "btn": { "": "OK", "aria-label": "Confirm" } }` | `btn = OK` + `.aria-label = Confirm` |
| `{ "btn": { "": "OK", ".aria-label": "Confirm" } }` | same — a leading dot is accepted, since that is how FTL spells an attribute |
| numbers / booleans | stringified |
| arrays, `null`, empty objects | rejected with an actionable error (Fluent uses selectors, not lists; an empty object is an unwritten message, and dropping it would leave every lookup of it to miss) |

JSON catalogs must contain enumerable own data properties, not getters. Request
snapshots reject cyclic or excessively nested JSON before caching it, and copy
request dates from their internal instant rather than an overridden method.
Braces, quotes, backslashes, padding and newlines are escaped so a converted
catalog round-trips byte for byte. `\{` and `\}` are literal braces — the escape
hatch for prose that is not a placeholder:

```json
{ "json-hint": "Wrap keys in \\{braces\\}" }
```

Complete JSON catalog tags such as `<link>Docs {name}</link>` retain their
catalog-text provenance through FTL conversion. Rich rendering can therefore
use the tag callback while interpolated strings stay literal, even when they
contain tag-like text. Without the escape `{braces}` would become a reference to a variable nobody
passes, and the message would render as its own key. A catalog that declares the
same message id twice (say `"nav-home"` and `{ "nav": { "home": … } }`) is
rejected instead of quietly letting one definition win. This also applies to a
literal dotted key such as `"nav.home"` alongside the nested `nav.home` path.
For arrays of FTL resources, catalog analysis parses each resource independently
and compares the effective (last) message definition, including its attributes.

### Sending a client component only what it renders

```tsx
import { pickMessages } from '@rustokrs/next-fluent/messages';

<FluentProvider
  locale={locale}
  messages={pickMessages(await getMessages(locale), 'checkout')}
/>
```

`pickMessages` prunes the catalog to one namespace or a list of namespaces — plus everything those
messages reference: the shared Fluent terms (`-brand`) and the messages they
interpolate (`{ common-greeting }`, followed transitively). A reference is part
of a message's meaning, so dropping it would leave the client bundle with a
placeable that cannot be resolved and the key rendered in its place. Pass
`{ keepTerms: false }` to leave the shared terms behind; message references are
always kept. Dotted namespace paths use the same dot-to-hyphen mapping as
translators: for example, `'app.nav'` selects FTL ids such as
`app-nav-dashboard`. Surrounding whitespace is ignored.

For an automatic server-to-client boundary, pass the same selection to
`FluentServerProvider`:

```tsx
<FluentServerProvider locale={locale} namespace={['common', 'checkout']}>
  {children}
</FluentServerProvider>
```

The provider passes `namespace` to the request loader and prunes both the
primary and fallback catalogs before they cross the React Server Component
boundary. A single namespace is passed as a string; multiple namespaces are a
readonly array. `getTranslations('checkout')` passes its namespace to the same
request loader. With no selection, existing full-catalog behavior is unchanged.
Instance-scoped `createI18n` message loaders also validate fallback locale tags
against the configured `locales` list and receive the matched configured spelling.

`setRequestConfig` receives the optional `namespace` in its parameter object,
and `createI18n({ loadMessages })` passes it as the loader's second argument:

```ts
loadMessages: async (locale, namespace) => {
  const selected = namespace === undefined
    ? ['common', 'checkout']
    : typeof namespace === 'string' ? [namespace] : namespace;
  return Promise.all(selected.map((name) => readCatalog(locale, name)));
}
```

Namespace selections accept surrounding spaces, but control characters (including tabs and newlines) are rejected before normalization.

A namespace-aware loader can avoid reading unrelated catalog files. Include
any cross-namespace messages and terms referenced by the selected messages in
the returned sources; `pickMessages` then retains those dependencies
transitively. Older one-argument loaders remain compatible, and the provider
still prunes their returned catalog before serialization.

For an instance created with `createI18n`, explicit primary locales passed to
`getMessages`, `getTranslations`, `forLocale` or `getFormatter` must resolve
to one of `config.locales`. Canonical aliases are mapped to the configured
spelling before a loader runs; unsupported and null values fail early.
Explicit `fallbackLocales` remain separate fallback choices. Server APIs reject invalid single `fallbackLocale` values before loading catalogs, deduplicate equivalent locale tags when loading fallbacks, and preserve the first supplied spelling and priority.

An entry the FTL parser cannot read is not silently pruned when it belongs to
the selected namespace or is referenced transitively by one of its messages or
terms: `pickMessages` throws a `FluentError` naming its first line, so a broken
dependency fails where it is visible instead of shipping a payload with missing
text. Unrelated malformed namespaces can still be pruned without blocking the
selected page.

The three tooling APIs intentionally have different scopes: `checkCatalogs`
reports catalog-wide parse and graph issues; typegen rejects unreadable
entries anywhere in its input; namespace pruning rejects unreadable selected
entries and dependencies unless a complete definition of that same ID exists.
Pruning retains complete owner entries, not just individual referenced
attributes. Missing targets and cycles that are syntactically readable can
remain in a pruned catalog; validate the full catalog with the checker before
shipping, rather than treating successful pruning or type generation as
evidence of runtime validity.

### Error handling (`onError` / `getMessageFallback`)

Route missing or unformattable messages into your own monitoring instead of the console:

```ts
import { setRequestConfig } from '@rustokrs/next-fluent/server';
import { FluentErrorCode } from '@rustokrs/next-fluent';

export default setRequestConfig(async ({ locale }) => ({
  locale,
  messages: await loadCatalog(locale),
  onError(error) {
    if (error.code === FluentErrorCode.MISSING_MESSAGE) console.warn(error.message);
    else reportToSentry(error); // FORMATTING_ERROR, INVALID_ARGUMENT, UNSUPPORTED_VALUE
  },
  getMessageFallback({ namespace, key, error }) {
    return error.code === FluentErrorCode.MISSING_MESSAGE ? `${namespace ?? ''}${key}` : '⚠︎';
  },
}));
```

The error carries `code`, `key`, `namespace`, `locale`, `path` (the namespaced key) and, where there is one, a `cause`:

| `code` | `cause` |
| --- | --- |
| `FORMATTING_ERROR` | the `Error[]` Fluent collected, e.g. `ReferenceError: Unknown variable: $name` |
| `INVALID_ARGUMENT` | `{ unsupportedArguments: string[], errors: Error[] }` — the keys that could not be used, and why |

`MISSING_MESSAGE` and `UNSUPPORTED_VALUE` have no cause: there is nothing underneath them. Fluent's errors are native `Error` objects, whose `message` is not enumerable — log the error itself rather than `JSON.stringify(error.cause)`, which yields `[{}]`.

Missing and formatting errors are logged by default (`console.warn` / `console.error`); pass `onError() {}` to silence them completely. A throwing handler can never break a render. `debug: true` on `getTranslations()`/`createTranslator()` keeps the development-friendly `[MISSING: namespace.key]` output.

### Named formats

Define `Intl` presets once and address them by name from `useFormatter()` / `getFormatter()`:

```ts
export default setRequestConfig(async ({ locale }) => ({
  locale,
  messages: await loadCatalog(locale),
  timeZone: 'Europe/Berlin',
  formats: {
    dateTime: { short: { dateStyle: 'short' }, long: { dateStyle: 'full', timeStyle: 'short' } },
    number: { percent: { style: 'percent' }, eur: { style: 'currency', currency: 'EUR' } },
    list: { bullets: { type: 'conjunction' } },
  },
}));
```

```tsx
const format = useFormatter();
format.dateTime(order.createdAt, 'short'); // named preset
format.number(0.19, 'percent');            // → "19%"
format.dateTime(new Date(), { dateStyle: 'full' }); // raw Intl options still work
```

An unknown format name or an unknown IANA `timeZone` is reported once (listing the
name and the config option it belongs to). An invalid explicit time zone produces
an ISO UTC string rather than displaying the instant in an unrelated runtime
zone. This prevents server/browser differences caused by a mistyped zone.
An omitted time zone still uses the runtime zone.

`dateTime()` reads inherited and non-enumerable Intl options and snapshots option getters once per call. Formatters with an implicit runtime time zone are not reused across calls, so a change to the runtime zone is respected. Explicit valid time zones remain cached. List formatting snapshots the input iterable once, preserving its items when Intl formatting falls back.

The `dateTime()` facade accepts valid Date objects, integral Unix milliseconds,
and strict ISO strings with years 0001–9999. Calendar dates (`YYYY-MM-DD`) and
offset-free wall times (`YYYY-MM-DDTHH:MM:SS`) preserve their civil fields when no
zone is specified; a calendar date cannot supply time fields. With an explicit
zone, provide an instant (Date, milliseconds, or ISO timestamp with Z or
±HH:MM). Offset-free zoned wall times are not resolved by this API; provide an
explicit offset to disambiguate DST. ISO timestamps accept 1–9 fractional
digits, with the first three retained for Intl's millisecond precision.
Invalid inputs return their original string representation without normalization.
Explicit calendar and numbering-system preferences (including Unicode locale
extensions) must match Intl's resolved preferences; silently discarded values
produce an ISO fallback or a Fluent formatting error. Hour-cycle values are
validated when not superseded by hour12. In Fluent DATETIME, `calendar`, `numberingSystem` and `hourCycle` take string
literals; `hour12` accepts `"true"`, `"false"`, `1` or `0` rather than using
JavaScript string truthiness. Explicit options override extensions;
ordinary CLDR locale fallback is unchanged. Explicit and inherited Fluent
DATETIME options share validation; fractionalSecondDigits must be an integer
from 1 to 3, rather than relying on Intl coercion. Time-zone identifiers are
bounded to 128 printable ASCII bytes before formatting or bundle caching.
Native Intl time-zone support and component options remain available.
Instants without an explicit zone still use the runtime zone.

### Custom Fluent functions

The built-in `CURRENCY` and `PERCENT` display helpers preserve exact decimal
strings up to 256 characters through Intl, without coercing fractional values
through binary64. Currency preserves the supplied scale by default; percent
preserves the scale after multiplying the ratio by 100. An explicit minimum
pads without truncating, while an explicit maximum permits rounding.
For example `"9007199254740993.2500"` retains four monetary fraction digits
and `"0.1250"` displays as 12.50% in English. Use exact decimal strings and
separate numeric selectors for portable Rust/Next catalogs. Native numeric
inputs have at most 19 fractional digits; exact strings have a 256-character
input limit and Intl can display at most 100 fraction digits. Excess output
precision without an explicit rounding ceiling is a formatting error, not
silent truncation; Rust's exact formatter has a wider scale domain.
Both require
an explicit three-letter uppercase currency code and reject invalid decimal
strings, arity, unknown options and invalid precision via Fluent's error
channel. Next still supports finite safe numeric and bigint currency inputs,
explicit currency rounding and code-only currency display as extensions.
The shared Rust/Next currency modes are `symbol`, `narrowSymbol` and `name`,
using exact major-unit decimal strings and domain-supplied scale. Currency
names use locale-dependent plural rules and data; missing-name fallback may
differ between Intl and ICU4X.
Exact bigint operands retain their wider integer domain (including values
beyond binary64 magnitude); the 256-character limit applies to plain decimal
strings, not exact integer-string FluentNumber carriers.
Both runtimes support display-only NUMBER styles, with the same formatter
implementation as their respective direct helpers:

```ftl
price = { NUMBER($amount, style: "currency", currency: "USD") }
discount = { NUMBER($ratio, style: "percent", maximumFractionDigits: 2) }
```

Use exact currency strings with domain-supplied scale for portable catalogs.
Both dimension styles accept `signDisplay` (`auto`, `always`, `never`,
`exceptZero`, `negative`), with the sign evaluated after rounding. Percent
also accepts `useGrouping: 0` or `"false"` to disable grouping; currency
continues to require default grouping. The numeric decimal NUMBER path
retains its existing selector-compatible options.
The Next aliases retain the same extensions as its direct display helpers.
Display-only NUMBER calls are not numeric selectors or nested domain operands;
the catalog checker diagnoses such direct usages. Decimal NUMBER continues
to return a numeric selector value. Do not treat these helpers as
interchangeable money-domain validation or rounding APIs.

The library's Fluent `DATETIME` validates Date objects, integral timestamps and
strict ISO strings using the same parser as `dateTime()`. It accepts an explicit
`timeZone` option, otherwise inherits the request/provider zone for instant
formatting (standalone bundles default to UTC). Fallback catalog language
changes do not change the request zone. Invalid inputs/options reach Fluent's
formatting-error channel rather than rendering a guessed instant. Civil inputs
need a bundle without an explicit zone; zoned wall-time conversion requires
an explicit offset. Caller-provided bundles and custom DATETIME functions keep
their own semantics. Native Temporal objects retain Fluent's native handling.

Both Fluent runtimes default to a medium date when no presentation fields
are provided. An implicit default is not inherited as an explicit style by
nested DATETIME calls. The portable Rust/Next time-only component subset is
`hour` ("numeric" or "2-digit"), required `minute: "2-digit"`, optional
`second: "2-digit"`, and optional integer `fractionalSecondDigits` from 1 to 3
when seconds are selected. Use explicit `hourCycle` and an explicit zone for
instant inputs. Components cannot be mixed with date/time style shortcuts.
For example, `DATETIME($instant, hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hourCycle: "h23")`.
Portable date-only components additionally include numeric year, numeric/2-digit/short/long
month, numeric/2-digit day, short/long weekday, and short era with a numeric year.
The Rust ICU4X field sets support year, month, year/month, day, weekday,
day/weekday, month/day, month/day/weekday, year/month/day, and
year/month/day/weekday. Numeric month and day must request matching padding;
when both month and weekday appear, long weekday requires long month and short
weekday requires a non-long month. Short era is supported with year alone
or numeric year/month[/day]. Civil dates need no zone; instant zone conversion
may change the displayed date. The portable time-only subset also supports
`timeZoneName: "shortOffset"` and `"longOffset"` with an instant; a civil date
or offset-free wall time cannot request a zone name, even when the zone would
otherwise default to UTC. Nested calls retain display options and recalculate
the offset when the zone changes. The same portable time-only subset also
supports `short`, `long`, `shortGeneric` and `longGeneric` zone names.
Name selection and fallback depend on each engine's CLDR data; ICU4X cannot
represent metazone name changes before 1970. Other Intl combinations
(including mixed date/time components and additional field widths) remain
Next extensions. Locale data can differ between ICU4X and Intl; these shared options
do not guarantee identical punctuation or spacing in every locale.
For instant inputs specify the intended zone when portable output is required.
Civil inputs cannot be zoned in either Fluent runtime; the direct Rust
wall-time formatter is a separate API. Rust catalog identity strips Unicode
extensions, whereas Next bundle locales retain them. For portable catalogs
specify calendar, numberingSystem and hourCycle explicitly. Unknown inherited
DATETIME options and non-string presentation fields are rejected.
This changes the default of Fluent
DATETIME only; the standalone `dateTime()` helper is unchanged.

Decimal NUMBER does not accept date values or irrelevant currency/unit display
options. The checker validates explicit options even on nested or referenced operands,
without evaluating those operands. It also diagnoses directly incompatible built-in compositions and
display-only function selectors; explicitly overridden functions retain their
application semantics.

The library's decimal Fluent `NUMBER` supports cardinal/ordinal selection
(`type: "ordinal"`), grouping, and bounded fraction/significant precision.
It normalizes the rounded value and visible fraction scale before selection
so exact variants and plural categories see the displayed number. Minimum
fraction digits preserve inherited scale unless capped by a maximum.
Numeric NUMBER inputs/results must fit the safe JS selector domain, including
the input's 19-digit fractional limit before rounding. Inherited precision
options from caller-owned FluentNumber instances are checked against the same
bounds as authored options; unsupported inherited metadata and noncanonical
numeric-string wrappers are rejected. Display helpers reject pending rounding
options on external numeric wrappers; normalize with NUMBER first. Exact
large-integer display remains available via plain interpolation or CURRENCY/
PERCENT. Use a separate safe count for grammatical selection of larger values.

Fluent ships `NUMBER`, `DATETIME` and other built-ins. Add your own through the
request config, and every message can call them. Loaded fallback catalogs inherit primary functions for shared names, with their own definitions taking precedence; explicit per-call function overrides win in every catalog:

```ts
// src/i18n/request.ts
import { createDefaultFunctions } from '@rustokrs/next-fluent';

export default setRequestConfig(async ({ locale }) => ({
  locale,
  messages: (await import(`../../messages/${locale}.ftl`)).default,
  functions: {
    ...createDefaultFunctions(locale),
    BRL: ([amount]) => `R$ ${Number(amount.valueOf()).toFixed(2)}`,
  },
}));
```

```ftl
price = Total: { BRL($amount) }
```

**They do not cross into Client Components.** A function is code, so no
serializer can carry it over the Server Component boundary —
`<FluentServerProvider>` forwards messages, fallbacks, `now`, `timeZone` and the
serializable defaults, and cannot forward `functions`. A message that calls one
therefore formats on the server and renders its own key in a Client Component.
The same is true of the other things that are code rather than data: callback
entries of `defaultTranslationValues`, `onError` and `getMessageFallback`. In
development the provider warns once and names everything it had to drop; the fix
is the same for all of them — define them on the client side too:

```tsx
'use client';
import { FluentProvider } from '@rustokrs/next-fluent';
import { BRL } from '@/i18n/functions';   // a module both sides can import

export function ClientProviders({ locale, messages, children }) {
  return (
    <FluentProvider locale={locale} messages={messages} functions={{ BRL }}>
      {children}
    </FluentProvider>
  );
}
```

Keeping the functions in a shared module with no server-only imports is what
makes both sides agree.

### Non-HTML output (`useIsolating`)

Fluent wraps placeables in U+2068/U+2069 bidi isolates — correct for HTML, noise in `<title>`, meta tags, JSON APIs or plain-text emails. Turn them off per request (or per call) with `useIsolating: false` in the request config or in `getTranslations()` options. `t.raw()` always strips them.

### Middleware options

```ts
createI18nMiddleware({
  ...routing,
  trustedHosts: ['example.com', '*.example.com'], // 421 for foreign Host headers
  // Defaults: { name: cookieName, path: '/', maxAge: 31536000, sameSite: 'lax',
  //             secure: process.env.NODE_ENV === 'production' }
  localeCookie: { name: 'NEXT_LOCALE', sameSite: 'lax', secure: true, maxAge: 31536000 },
  // localeCookie: false  → ignore and never write the cookie
  localeDetection: true,  // false → ignore cookie + Accept-Language
  alternateLinks: true,   // Link: <url>; rel="alternate"; hreflang="…" (+ x-default)
});
```

`trustedHosts` entries are host names, optionally with a numeric port; schemes,
paths, credentials, malformed ports and duplicate normalized entries are
rejected at configuration time. An entry without a port matches any port; an
explicit port must match the request's effective port, including the scheme's
default port. `*.example.com` matches subdomains and `example.com` matches the
apex — list both when both are served. The absolute spelling `example.com.` is
treated as the same host. A client-supplied `x-forwarded-host` is only honoured
when it matches `Host` or a configured domain and the incoming `Host` is
trusted too; if a reverse proxy rewrites `Host`, include that proxy-facing
host in the explicit allow-list too.

Alternate links use each destination domain's prefix rules and include locales
served on other domains. They also work in `never` mode when domains or localized
pathnames give the languages distinct URLs. URLs shared by multiple locales are
omitted; no header is emitted with fewer than two unambiguous variants, on
redirects, or with `alternateLinks: false`. `x-default` is included only without
domain routing and when the default URL is unambiguous.

The cookie is only written for `Sec-Fetch-Dest: document` requests and only when the stored value changes, so a client that already has one keeps `Cache-Control: s-maxage=…` instead of invalidating the entry on every hit. A cookie-less client still receives `Set-Cookie` on its first response — that is why detection-derived responses vary on `Cookie` too — and the cookie is `Secure` in production by default. With `localeDetection: false` nothing reads the cookie back, so the middleware does not write it either and documents stay cacheable; pass an explicit `localeCookie` config (not `false`) if you want it maintained for `getLocale()` on routes your matcher excludes.

When `localeCookie.name` changes, a valid legacy `NEXT_LOCALE` preference is used if the new cookie is absent or invalid, and is migrated when the cookie-write policy permits. An explicit locale switch persists the new preference even when `Accept-Language` agrees, if a legacy cookie would otherwise undo it. Use a dedicated locale header such as `x-next-locale`; middleware rejects names that collide with reserved HTTP or Next.js routing headers.

Internal localized route aliases that differ between router fetches and document navigations carry `Vary: Sec-Fetch-Dest`. Only `Sec-Fetch-Dest: empty` enables the router compatibility path; iframe and other resource requests remain canonicalized.

Requests whose locale comes from the cookie or `Accept-Language` (a prefix-less URL, or `/` in `as-needed`) are answered with `Vary: Accept-Language, Cookie`, because the same URL resolves differently per visitor. On a CDN this means such responses are cached per language rather than shared; if a route must be cached globally, either spell the locale in the URL or set `localeDetection: false` for that zone.

---

## Type Safety & Autocompletion

Generate full TypeScript definitions from your `.ftl` catalogs using AST-based typegen:

```bash
# --input defaults to ./messages, ./locales, ./src/messages or ./src/locales
npx next-fluent typegen --output src/types/i18n.d.ts --watch
```

The CLI and shared typegen writer reject `.ftl`/`.json` declaration output paths and physical aliases (symlinks and hard links) of input catalogs. The shared check also protects direct API calls, Next plugin startup and every watcher regeneration. Declarations are staged in a temporary file and atomically renamed into place. Pseudo output rollback preserves a concurrently edited destination when a conflict is detected and reports the retained recovery directory; it is not a cross-process locking or crash-atomic transaction. Keep declaration outputs separate from source catalogs. Catalog file symlinks are followed; broken links are ignored, but unreadable targets fail with the affected link path instead of silently disappearing from catalog checks. `pseudo` also rejects output paths inside the input directory, including directory aliases, and overlapping input/output files. It always emits Fluent syntax: when `--input` is a single catalog file, `--output` must end in `.ftl`; directory inputs produce `.ftl` outputs for both `.ftl` and `.json` sources.

Or let the Next.js plugin regenerate during `next dev`:

```js
// next.config.mjs
import createNextFluentPlugin from '@rustokrs/next-fluent/plugin';

const withNextFluent = createNextFluentPlugin('./src/i18n/request.ts', {
  typegen: { input: './messages', output: './src/types/i18n.d.ts' },
});

export default withNextFluent({});
```

The watcher supports either a catalog directory or a single .ftl/.json file.
If the messages directory does not exist when next dev starts, it keeps watching
and regenerates declarations as soon as the directory is created. Single-file
inputs are monitored too, including atomic file replacements by editors. Polling
uses a 300ms interval, including alongside native directory events, so linked catalog targets outside the watched tree are observed. A custom `intervalMs` must be an integer from
1 through 2,147,483,647.

`pseudoLocalizeFtl()` preserves Fluent placeables and HTML overlay tags, including
`>` inside quoted attributes. Custom `prefix`/`suffix` values for FTL output
must be strings without braces or line breaks; `pseudoLocalizeText()` returns
plain text and does not have that FTL restriction.

The generator produces a declaration merging interface:

```typescript
// src/types/i18n.d.ts (auto-generated)
declare global {
  interface FluentMessages extends AppMessages {}
}
```

Once declared, `useTranslations('namespace')` and `getTranslations('namespace')` **automatically autocomplete message keys and validate arguments** across your entire project!

Generated declarations include a separate `FluentMessageAttributes` map when the catalog contains attributes. `t.attrs()` then accepts attribute-only owners and requires the union of their attribute variables rather than their value variables. The same metadata types `t.raw()` for attribute-only owners, while raw reads of messages with values retain the value's own argument schema. Strict value APIs and `has()` do not acquire attribute-only owner keys. Generated dashed and dotted namespace aliases expose the same known suffixes, including nested namespaces. Regenerate existing declarations to enable the contract. Typed `t.rich()` calls require their message variables (a React element can replace a variable), and still allow additional tag renderers. Attribute output rejects React-element placeholder tokens instead of returning them as strings. Declaration builds use explicit `.js` relative specifiers for NodeNext consumers.

Arguments include variables inherited transitively through message references,
including exact attribute references across catalog resources. Later definitions
replace earlier ones, as at runtime. Term-local variables are not exposed as
caller arguments; unresolved references do not invent variable types.

Arguments follow the runtime's key resolution, including the corner where a
message is named like another message's dotted attribute (`greeting-formal`
next to `greeting` with `.formal`): `t('greeting.formal')` formats the message,
so the key carries that message's variables, and the generated file lists the
shadowed attribute together with its `t.attrs()` path. Unparsable catalog
entries fail the generator instead of silently disappearing from the types.

The shadowing rule applies within a single effective bundle. Runtime lookup
tries the primary bundle before its fallback bundles, so an incomplete locale
can resolve the dotted key as an attribute even when the default locale
resolves it as a dashed value. Current generated declarations describe the
effective input catalog, not every possible locale fallback combination.
Avoid such collisions when the value and attribute require different arguments:
use the explicit dashed value key and `t.attrs('greeting').formal` for the
attribute. Check translation completeness for every locale. Do not combine
different locales as if they were override resources of a single locale.

### Catalog consistency in CI

```bash
npx next-fluent check --input messages --reference en
# [next-fluent] Checked 3 catalog(s) against "en" (412 keys).
#   ru:
#     [missing] "checkout-total" is missing.
#   de:
#     [duplicate] "nav-home" is defined more than once; Fluent keeps the last definition.
# [next-fluent] 2 issue(s) found.
```

Missing, extra, duplicated and unparsable keys are reported per locale and the
command exits non-zero, so translation gaps fail the build instead of shipping a
fallback string. The same engine is available programmatically as
`checkCatalogs()` from `@rustokrs/next-fluent/check`.

The server runtime reports the same class of problem from the other side: Fluent's
runtime parser drops a message it cannot read *without any error*, so the only
symptom used to be a `MISSING_MESSAGE` for a key the catalog defines. `next-fluent`
now compares the entries a catalog declares with the ones the parser kept and warns
once per catalog, naming the lost ids. The same check covers a catalog a client
component hands to `FluentProvider` (FTL text or a JSON payload parsed in the
browser) — there it runs in development only, since the scan has no place in the
bytes every visitor downloads; production builds drop it together with the code
that performs it (`npm run size` fails if that ever stops being true). That
command reports two client numbers: what an app using the documented client API
downloads (a hand-written fixture) and a ceiling generated from the package's own
exports — the total cost of everything a browser can reach. Both are budgets, and
both are raised only by a recorded measurement. A UTF-8
byte-order mark (a catalog saved by an editor that writes one) is stripped before
parsing, so it no longer costs the first entry — and a BOM in a `.json` catalog no
longer fails with a bare "Unexpected token".

### Finding dead messages

`next-intl extract` scans your code because there the code is the source of
truth and the JSON catalog is a hand-maintained shadow. next-fluent is inverted:
the catalog is the source of truth and `typegen` derives types from it, so
`t('unknown')` never compiles in the first place. What types *cannot* tell you is
the other direction — which messages nobody renders any more. `--usage` answers
that:

```bash
npx next-fluent check --input messages --src app --usage
# Usage against en: 41/52 keys used, 3 dynamic call site(s).
#
# missing (1)
#   "checkout-totl" is used in app/checkout/page.tsx but is missing from en. (app/checkout/page.tsx:18)
#
# dynamic (3)
#   Key is not a string literal and cannot be checked statically. (app/list/item.tsx:9)
#
# unused (8)
#   "legacy-banner" is defined in en but never referenced in the scanned sources.
```

| Finding | Meaning | Severity |
| --- | --- | --- |
| `missing` | a literal key is used but absent from the reference locale | fails the command |
| `missing-attributes` | `t.attrs(k)` on a message with no attributes, or `t.plain(k)` on a message with no value | fails the command |
| `dynamic` | `t(key)` or `` t(`x-${id}`) `` — unverifiable statically, listed for review | advisory |
| `unused` | a catalog key not reached from recognized static call sites or their Fluent dependencies — review before deleting | advisory |

CLI options are command-specific: `--watch` belongs to `typegen`, `--reference`,
`--json` and `--usage` belong to `check`, and `--output` belongs to
`typegen` or `pseudo`. Incompatible options fail explicitly instead of being
silently ignored.

Advisories never fail the build; pass `--strict-usage` to make them fail, or
`--allow-unused` to skip the dead-key report entirely. Because a false "unused"
is the classic way to lose trust in such a tool, the analyzer is deliberately
conservative: it resolves keys through the same candidate list the runtime uses
(`useTranslations('checkout')` + `t('total')` finds both `checkout-total` and
`checkout.total`), it counts every attribute of a message behind `t.attrs()`,
and anything it cannot resolve is reported as `dynamic` rather than guessed at.
When a translator's namespace is unknown, every compatible literal target is
retained in the usage report, including exact attribute paths and their
transitive dependencies; catalog order does not decide which key is live.
The analyzer follows transitive message and term references from used keys,
including exact attribute targets and last-definition overrides. Dynamic calls
can still use keys not statically reached, so an unused finding is not proof
that deletion is safe. CLI `--reference` accepts canonical locale aliases
(for example `EN_us` for `en-US`) in both reports.
A single call site can be exempted with a `// next-fluent-ignore` comment, whole
namespaces with `--ignore-unused <prefix>`.

**What it scans.** `--src` is walked recursively through `.ts`, `.tsx`, `.mts`,
`.cts`, `.js`, `.jsx`, `.mjs`, `.cjs` and `.mdx`; `.d.ts`/`.d.mts`/`.d.cts` are
skipped because they hold no call sites, and so are `node_modules`, `.next`,
`dist`, `out`, `build`, `coverage`, `.git`, `.turbo` and dotted directories.
Symbolic links **are** followed — `app/components → ../../packages/ui` is where a
monorepo keeps half its call sites — with the real path of every visited
directory and file remembered, so a link that reaches its own ancestor terminates
and a file behind two links is counted once, not twice. A file outside the
default list is not scanned, so a message used only from one will be reported as
unused; `--allow-unused` silences that report if your project needs it. A scan that cannot inspect a source directory or symlink fails with the affected path; it never produces an unused-key report from a partial tree.

What it reads: every call shape of a translator — `t()`, `t?.()`, `t.rich()`,
`t.rich?.()`, `t.attrs()`, `t.raw()`, `t.has()`, `t.plain()` — the factories that
create one (`useTranslations`, `getTranslations` and `createTranslator`,
including the namespace in its options argument), and
`<FormattedMessage id="checkout-title" />`, which counts as a render of that key.
Only the component's top-level `id` attribute is read; an overriding spread
after that attribute makes its value dynamic. JSX entity-encoded IDs are
currently treated as unverifiable.
A literal may carry a type-level suffix (`t('key' as const)` or
`t('key' satisfies Key)`): the compiler erases it, so the key is still known. An
argument that is an *expression* (`t('key-' + suffix)`) is unverifiable rather
than guessed at, and so is a namespace the file does not spell out literally
(`useTranslations(NAMESPACES.checkout)`): "no key matches" cannot be concluded
from "the namespace could not be read".

Where a call site is listed as `dynamic` depends on whether the scanner can
identify the translator itself. A non-literal key is reported for a recognized
factory binding even if its namespace is also non-literal. Simple brace scopes,
ordinary local declarations and simple function parameters prevent a sibling
or shadowed binding from supplying the wrong namespace. Immutable aliases
such as `const tr = t;` preserve the recognized namespace. The scanner recognizes
ASCII identifiers including leading `$`, named and namespace factory imports
from next-fluent entry points, simple type annotations, and simple object/array
parameter and local-variable destructuring. Mutable translator variables are followed across
simple assignments to another factory or translator alias; other reassignments
stop attributing later calls to the old translator. Nested template interpolations
(including regex literals inside them) are balanced when reading call arguments.
The range lookup for parameter/default exclusions is indexed, avoiding a scan
of every parameter range for every assignment. It is not a full JavaScript/TypeScript
symbol resolver: complex parameter defaults, complex types, namespace alias reassignment
and all control-flow joins remain conservative. Only writes to names introduced by a parameter/destructuring pattern are
excluded from reassignment tracking. Assignments to an outer translator from
inside a default expression are still tracked. Conventional `t()` and
`translate()` static call sites remain conservatively analyzed when a local
non-translator shadows the name; once a mutable translator is invalidated by
an unrelated write, subsequent calls no longer claim its former keys. A
recognized factory call whose namespace object is shadowed locally is also
marked invalid, rather than treating its result as a translator. A single visible
forward declaration can resolve an earlier call, but sibling declarations
never supply a namespace. A conventional name passed through props in a file
that creates a translator with that name is still reported as dynamic when its
key is unreadable. Without such evidence, unrelated expression calls such as
`const t = 5; t(3)` are left alone. A *literal* key through
such a translator is still matched against every namespace, and if it matches
nothing it is reported as `dynamic` — never as `missing`.

`check` also reports `missing-reference`, `cyclic-reference` and `argument-mismatch` issues. References are checked against the effective definitions within each locale (including terms and exact attributes); potential cycles include references in selector branches. A translation may omit a reference-locale variable, but introducing additional caller variables is reported, including those inherited from message references. Term-local variables are not caller requirements. Different language-specific plural variants are allowed. These are conservative static checks: a catalog assembled from additional resources at runtime should be checked with those resources included.

The analyzer never writes to a catalog. It is also available programmatically as
`analyzeUsage()` / `formatUsageReport()` from `@rustokrs/next-fluent/usage`.

---

## API surface (next-intl parity map)

| next-intl | next-fluent | Notes |
| --- | --- | --- |
| `useTranslations` / `getTranslations` | ✅ same names | Fluent `.ftl` instead of ICU JSON |
| `t.rich()` / `FormattedMessage` | ✅ same names | Fluent markup + React element variables |
| `t.markup()` | `t.rich()` | Fluent has no ICU-HTML duality |
| — | `t.attrs()` / `t.plain()` | Fluent attributes; markup-free text for HTML attributes |
| `useLocale` / `getLocale` | ✅ | |
| `useMessages` / `getMessages` | ✅ | returns the raw FTL catalog |
| `useFormatter` / `getFormatter` | ✅ | plus named `formats` presets |
| `useNow` / `getNow`, `useTimeZone` / `getTimeZone` | ✅ | request snapshot keeps SSR/CSR identical |
| `NextIntlClientProvider` | `FluentServerProvider` / `FluentProvider` | forwards messages, fallback, `now`, `timeZone`, defaults |
| `onError` / `getMessageFallback` / `IntlErrorCode` | ✅ `FluentErrorCode` | server *and* client |
| `setRequestLocale` | ✅ | required in every page + layout for static rendering |
| `hasLocale` | ✅ | canonical, case-insensitive |
| `getLocaleDirection` | `getLocaleDirection` | `'ltr' \| 'rtl'` from CLDR script metadata and Intl likely scripts, for `<html dir>`; explicit scripts take precedence |
| `getRequestConfig` | `setRequestConfig` | |
| `createNextIntlPlugin` | `createNextFluentPlugin` | Webpack + Turbopack config alias |
| `defineRouting` (`pathnames`, `domains`, `basePath`, `localePrefix`) | ✅ | |
| `localeCookie`, `localeDetection`, `alternateLinks` | ✅ | |
| `localePrefix.prefixes` (per-locale prefix map) | ✅ | validated: absolute, unique, non-shadowing |
| `createNavigation` (`Link`, `redirect`, `permanentRedirect`, `useRouter`, `usePathname`, `getPathname`, `config`) | ✅ | `forcePrefix` supported on `Link`, `getPathname`, `redirect` and the router methods; `redirect` also takes next-intl's object form |
| Type-safe messages | ✅ `next-fluent typegen` | AST-based, declaration merging, `--watch` |
| `createMessagesDeclaration` | ✅ plugin `typegen` option | regenerates during `next dev` |
| JSON catalogs | ✅ | accepted wherever FTL text is, plus in the CLI |
| — | `pickMessages()` | prune a catalog to one namespace for client payloads |
| — | `next-fluent check` | cross-locale key, syntax, reference and argument consistency report |
| Message extraction from source | ✅ by design | not needed: the catalog is the source of truth, so `t('unknown')` is a compile error. `next-fluent check --usage` covers the other direction — dead keys and unverifiable call sites |

## Releasing

Releases are cut from `main` by publishing a GitHub Release (or running the
**Publish** workflow manually, which defaults to `npm publish --dry-run`). A real
manual publication requires the `main` branch, not a tag named `main`. Release
tags must match the package version and point to a commit reachable from `main`. The
workflow runs the full gate — `npm run check`, i.e. build, `dist` freshness,
lint, types, edge bundle, unit tests, consumer contract, size budgets, typegen
types and both Next integrations — and only then publishes with provenance.
Authentication is either the `NPM_TOKEN` secret or npm trusted publishing
(OIDC) when the repository is configured as a trusted publisher for the package.

The versioning rule lives in [`SECURITY.md`](./SECURITY.md#supported-versions):
patches fix, minors may break while the major is 0, and every breaking change
gets its own heading in `CHANGELOG.md`.

## License

MIT License.

#### Numeric catalog admission

Run `next-fluent check` before deployment: it checks original FTL numeric
literals for binary64 value changes, unsafe integers and excessive fractional
scale, and rejects duplicate numeric or identifier variants within one select.
Runtime bundle creation checks the parsed numeric range and duplicate variants;
numeric selectors reject non-finite or unsafe numbers and exact bigint display
carriers. The lightweight browser parser has already lost the original literal
spelling, so source-level precision checking requires the CLI. Prebuilt
caller-supplied Fluent bundles retain their own validation policy.

#### Resolver failures

Ordinary translations (including attribute, rich and plain lookups) stop at the
first upstream resolver exception. A failed nested expression cannot trigger an
outer function or a default branch through Fluent's error-recovery mode. For
library-created bundles, functions reject unresolved arguments and missing
term-local interpolations are diagnosed; omitted term-local selectors still
choose their default. `raw()` remains a permissive preview API for unresolved
placeholders, not a successful-translation validator. Even in a raw preview,
a failed argument stops the call before later arguments or the callback can
run, and a failed selector does not execute its default branch.

Library-created bundles also guard custom function results: a missing
`FluentNone` or a result outside the Fluent value types is an error. Empty
strings and zero-valued Fluent numbers remain valid. Custom callbacks should
only produce finite numeric values: the current result-type guard does not
itself reject a non-finite payload inside a `FluentNumber` before an enclosing
callback runs. Selector-specific numeric admission is separate from this
callback-boundary gap. Independent
placeables may still recover. Ordinary numeric selectors preserve up to 19
fractional digits instead of applying Intl's implicit three-digit rounding;
explicit precision settings remain effective. Nested term scope restoration uses a small local patch of the pinned Fluent.js
0.19.1 resolver and scope, preserving the installed parser, value types and Intl
cache. Each term receives its own named parameters and restores its parent in
finally, including on failure. Caller-supplied prebuilt FluentBundle instances
retain their own resolver. Library-created bundles enforce per-pattern limits: 100 expanded runtime
placeables, 4096 counted operations, 100 nested expression frames, 1 MiB UTF-8
per formatted/intermediate pattern and 1 MiB cumulative string arguments and
callback results. Retained diagnostic messages have a separate 1 MiB UTF-8
budget. Each bundle caches at most 64 Intl instances per constructor, with
keys limited to 1024 UTF-16 code units; excess signatures are formatted without
retention. Fatal exhaustion aborts even diagnostic resolution; raw
pattern formatting returns an empty string and one limit diagnostic, while
ordinary translations use their error fallback. These are counted-work and
materialization limits, not wall-clock or arbitrary callback allocation
limits (including host-owned Error stacks and causes). The upstream runtime parser flattens redundant nested braces before
resolution, so those braces cannot be counted independently.

#### Catalog admission limits

Checker and typegen share source-level numeric, duplicate-variant and call-size
admission checks. Typegen refuses invalid authored numeric values even when the
runtime parser would have rounded them before validation. `checkCatalogs()` also
checks default NUMBER/DATETIME arity, literal inputs and explicit options on
literal or direct-variable calls, using a neutral input for dynamic variables.
It does not execute application callbacks or infer nested inherited options.
Applications overriding these built-in names may pass
`{ customFunctions: ['NUMBER', 'DATETIME'] }` to skip only their built-in checks;
structural validation still applies. Runtime loading retains custom overrides
and its lightweight parser rather than importing the full tooling parser.

Static checking and type generation share a nonrecursive caller-schema graph.
Each strongly connected component is evaluated once; message and attribute
references inherit external variables, but term-local scopes do not. The
checker still reports missing references and cycles. Each combined effective
graph has a 16,777,216-unit schema expansion budget (64 plus the ASCII variable
name length per attempted union insertion and per exported pattern variable).
This is a work/retention proxy, not an exact heap cap. The checker retains only
the reference and current locale schemas during comparison. Excessive schema
expansion fails explicitly instead of emitting incomplete declarations.

FTL runtime and build-time parsing share limits of 4 MiB UTF-8 per resource,
32 MiB per resource array and 512 resources per array. A lexical preflight
bounds expression delimiter nesting to 64 frames before invoking Fluent's
recursive parser. The runtime also rejects duplicate named arguments,
arguments out of order, and calls above 64 arguments. The parser's historical
last-wins entry overrides and dropped-entry diagnostics remain unchanged;
run `next-fluent check` to diagnose source syntax and duplicate attributes
that the lightweight parser cannot preserve. These limits apply to normalized
FTL inputs, not to prebuilt caller-supplied bundles or JSON object traversal.

The resource-array envelope is currently enforced per parsed input. When
`generateTypeDeclarations` receives multiple catalog inputs, those inputs are
parsed independently and combined into one effective graph; there is no
separate aggregate source-byte or resource-count check for that combination.
Keep the combined input within the same resource-array limits in callers
until that tooling gap is closed. The graph expansion limit still applies to
the combined graph.

### Portable measurement unit display

`UNIT($amount, unit: "meter", unitDisplay: "long")` and
`NUMBER($amount, style: "unit", unit: "meter")` share the exact display path.
Supported simple units: byte, celsius, centimeter, day, fahrenheit, gigabyte,
gram, hour, kilobyte, kilogram, kilometer, liter, megabyte, meter, milliliter,
millimeter, millisecond, minute, second, week. Widths: long/short/narrow
(default short). Sign display uses the same five dimension modes. Exact
strings preserve authored scale within Intl's precision limit; bounded numeric
operands are also portable. No conversion, precision override, disabled grouping,
compound units, or direct selector use is supported by this Fluent subset.
The direct Intl-based formatter retains its broader native unit API.

### Portable relative-time display

`RELATIVETIME($offset, unit: "day", numeric: "auto", style: "long")`
formats a caller-provided signed numeric offset. Units: second, minute, hour,
day, week, month, quarter, year. Styles: long (default), short, narrow.
Numeric modes: always (default), auto. The portable Fluent subset accepts
safe numeric operands with at most three meaningful fractional digits;
authored trailing zeroes are ignored, decimal strings are rejected. It does
not read the host clock, convert units, or return a numeric selector.

### Portable localized list display

`LIST($first, $second, type: "conjunction", style: "long")` formats 0–32
string arguments, up to 16 KiB total UTF-8 text, through Intl.ListFormat.
Types: conjunction (default), disjunction, unit; styles long (default),
short, narrow. The Fluent contract rejects numeric operands, direct nested
built-ins and direct selector use. Pass preformatted strings as arguments;
arrays are not implicitly coerced or split. The standalone formatter still
supports arrays via its existing list method.

Localized time-zone names depend on the host ICU/CLDR version. In particular,
en-US `shortOffset` at zero can be `GMT` or `GMT+0`. The zero-offset regression
compares Fluent to the active Intl formatter; nonzero DST offset vectors
remain fixed. Rust ICU4X 2.2 currently emits `GMT+0`.

# Security policy

## Supported versions

Security fixes are released for the latest minor version only.

The versioning rule is explicit so that "pre-1.0" is not a blank cheque:

- **patch** (`0.1.0` → `0.1.1`) — fixes only; no observable behavior changes, no
  removal of documented behavior;
- **minor** (`0.1.0` → `0.2.0`) — features, and breaking changes while the major
  version is 0. Every breaking change is listed under a dedicated heading in
  `CHANGELOG.md`, with the migration step;
- **major** (`0.x` → `1.0.0`) — the switch to strict SemVer: breaking changes
  only in a major release from then on;
- deprecations are announced in the changelog at least one minor release before
  a removal.

| Version | Supported |
| --- | --- |
| Latest minor | Yes |
| Earlier minors | No |

## Next.js peer dependency security

Next.js is a peer dependency: this package does not ship it as a runtime
dependency, and npm audit does not audit peer dependencies. The broad
`peerDependencies.next` range describes API compatibility; it is not a
recommendation to run an older, vulnerable Next.js release.

For the November 2026 Next.js security advisories, use at least:

- **Next.js 15:** `15.5.29` or later in the 15.x line.
- **Next.js 16:** `16.4.5` or later in the 16.x line.

These patched floors cover, among others, the [HttpOnly cookie exposure
advisory](https://github.com/advisories/GHSA-f3mh-rxg3-f5g2) and the
[cross-client response injection advisory](https://github.com/advisories/GHSA-pc58-hwjq-p385).
Keep applications on the latest security release for their supported major.

## Reporting a vulnerability

Please **do not** open a public issue. Use GitHub's private vulnerability
reporting on this repository (the "Report a vulnerability" button under the
*Security* tab), or email the maintainer listed in the repository profile.

Include:

- the affected version and, if known, the commit that introduced the problem;
- a minimal reproduction — a route, a catalog entry, or a request is usually
  enough;
- whether the issue needs a malicious catalog, a crafted request, or both.

We aim to acknowledge reports within five business days.

## Scope

The following are in scope and have been hardened explicitly:

- **Open redirects and host-header injection.** Production middleware requires
  a validated `trustedHosts` allow-list unless `domains` supplies one
  automatically. A foreign `Host` receives `421 Misdirected Request` before
  any redirect or alternate `Link` URL is emitted. Entries accept an optional
  numeric port and a `*.` subdomain wildcard; malformed entries and duplicate
  normalized hosts fail at configuration time. Explicit default ports are
  normalized to the same authority as an omitted port. A reverse proxy that rewrites
  `Host` must include both its backend-facing host and the public forwarded
  host in the explicit allow-list. A client-supplied `x-forwarded-host` is
  honoured only when it matches `Host` or a configured domain and the incoming
  `Host` is trusted too.
- **Canonical-URL pinning through the internal rewrite signal.** The headers the
  middleware attaches to its own rewrites (`x-next-fluent-rewrite` and its
  per-process token) cannot be forged from outside: guessing the pathname is not
  enough to make a non-canonical URL such as `/en/about` render instead of
  redirecting to `/about-us`, and neither header is forwarded to the app.
- **`javascript:` and friends in hrefs.** `assertSafeHref` normalizes the way a
  browser does, so tab- and NUL-obfuscated schemes are rejected too.
- **Path traversal and prototype pollution** in catalog loading, including
  `__proto__.ftl` and prefixes such as `{ ru: '/../evil' }`.
- **Unbounded work from request-controlled input.** Locale canonicalization is
  memoized in a bounded map, so varying a cookie cannot grow it or force repeated
  parsing; FTL nesting depth is capped before the parser can exhaust the stack.

## What this library does not do

It performs no network I/O, executes no user-supplied code, and collects no
telemetry. Message catalogs are treated as trusted input: they are authored by
the project, not by end users.

# Engineering audit V29 — 2026-12-03

## Findings and fixes

### V29-01 — P1: Production Host-header protection was optional

The middleware only enforced trustedHosts when the caller supplied it. With the default configuration, an attacker-controlled Host could become the origin of locale redirects and the alternate Link header. The development warning did not protect production.

Fix: production middleware now requires a validated allow-list. When domains[] exists and trustedHosts is omitted, configured domain hosts are used automatically. Single-domain applications must declare trustedHosts. Requests outside the list receive 421 before any public URL is emitted.

### V29-02 — P2: Trusted-host entries were not validated and wildcard ports were matched incorrectly

Malformed entries such as URLs, paths, credentials, invalid ports, sparse arrays and duplicate normalized hosts were accepted. The old wildcard matcher stripped the request port but not the wildcard entry's port, so *.example.com:8443 never matched as intended. Default HTTPS ports were also lost by URL normalization.

Fix: trusted hosts are compiled once, normalized through WHATWG URL parsing, validated as DNS/IDN/IPv6 host authorities, and matched against the effective request port. Explicit ports are exact; entries without ports match any port. Wildcards match subdomains only and never the apex, IP literals or single-label suffixes. Domain routing uses scheme-aware port matching; explicit :443 is normalized to the same HTTPS authority as an omitted port, and overlapping default-port domain entries are rejected.

### V29-03 — P1: A reverse proxy's forwarded host could bypass the allow-list boundary

The domain-forwarded-host branch previously treated a configured domain as sufficient even when the incoming Host was foreign, unless callers had explicitly supplied trustedHosts. Production now derives the policy from domains[] and checks the incoming Host before honoring x-forwarded-host. When a proxy rewrites Host, operators must explicitly trust both the backend-facing and public hostnames.

## Migration

For a single-domain production app, add the real public hostnames to the routing config:

    export const routing = defineRouting({
      locales: ['en', 'ru'],
      defaultLocale: 'en',
      trustedHosts: ['example.com', 'www.example.com'],
    });

When domains[] is configured, its hostnames are used automatically. If a reverse proxy changes Host to an internal name while setting x-forwarded-host, explicitly include both names in trustedHosts.

## Verification status

- Added test/audit-v29.test.mjs for malformed host entries, wildcard/port matching, explicit default-port domains, forwarded-host spoofing, production requirements and proxy configuration.
- Tests, typecheck, lint and production integration were not run, per the repository owner's instruction.

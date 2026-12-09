# Engineering audit V39 — 2026-12-04

## Findings

- V39-01 (P2): getFormats() used the global default before locale negotiation. Resolve the current locale before loading the config; add a real Next request regression that reads formats first.
- V39-02 (P1): FluentServerProvider did not load a configured fallbackLocale unless fallbackMessages were supplied. Resolve the fallback catalog and forward its effective locale and messages; include fallback custom functions in the existing RSC warning.
- V39-03 (P2): An explicitly empty fallback string was mistaken for a missing fallback. Distinguish undefined from empty in the server translator and provider.
- V39-04 (P2): Request-default ownership used structural locale fallback instead of exact canonical identity, and forLocale inherited active defaults for alternate-locale and instance-config lookups. Require exact identity and restrict shared defaults to the active global request. Replace the broad Function cache-key type with FluentFunction.

## Verification

Focused regression cases were added for the fallback/provider and first getFormats() paths. Local dependency installation and the official build are unavailable in the current environment; no local tests or typechecks were run. Runtime output changes were mechanically synchronized for the edited sections, not verified by the official generator. The build, check-dist and CI results must be checked before declaring this pass closed.

The separate question of request-level fallback bundle cache identity remains open.

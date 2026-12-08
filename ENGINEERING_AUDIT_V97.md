# Engineering audit V97 — 2026-12-08

## Finding

- **V97-01 (P2, formatter cache correctness):** formatterCacheKey() treated objects whose prototype is Object.prototype as safe own-data option records. ECMA-402 reads Intl option dictionaries with ordinary property lookup, including inherited properties. If application code or a dependency adds an Intl option such as year or style to Object.prototype, the formatter is constructed with that inherited option while its cache key omits it. After the inherited property is removed or changed, a later call can reuse the formatter created under the previous effective options. Reproduced with Node: inherited year: 'numeric' changes an English date output to just the year, but the cache key is unchanged after the property is removed.

## Fix

- Enumerate option names consumed by the package's DateTimeFormat, NumberFormat, RelativeTimeFormat and ListFormat helpers.
- Bypass formatter caching whenever a recognized Intl option is inherited from the prototype chain and is not shadowed by an own property.
- Keep the existing bounded cache for ordinary own-data option records and null-prototype records.
- Add regression coverage for inherited year and style properties on Object.prototype, restoring the original descriptors and clearing caches after the test.

## Verification

- Reproduced the inherited-option behavior directly with the Node Intl implementation.
- Source and regression test committed; CI must rebuild dist and run the complete matrix. The repository owner's local test run remains their responsibility.

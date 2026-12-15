# Changelog

All notable changes to `next-fluent` are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

- Add portable Fluent LIST with bounded variadic string arguments, localized conjunction/disjunction/unit lists, three widths and catalog validation.

- Add portable Fluent RELATIVETIME with eight units, three styles, numeric auto/always modes and bounded numeric input validation; reject display-only relative time as a selector.

### Added

- Fluent CURRENCY and PERCENT support five sign-display modes, including negative-zero handling; PERCENT also supports disabling grouping. Formatter cache keys include both new options.

### Fixed (Formatter parity)

- Reject Fluent DATETIME zone-name display for offset-free civil inputs, including nested calls. A zone name must describe an instant, not a synthetic UTC interpretation of a wall time. Add shared Rust/Intl DST and localized offset scenarios.

- Fluent DATETIME validates inherited option keys and presentation types before Intl can ignore or coerce them. Add shared calendar and numbering-system regression scenarios.

- Fluent DATETIME defaults to a medium date without inheriting implicit presentation styles into nested calls. Decimal NUMBER rejects dates and irrelevant currency/unit display options. Catalog checking diagnoses incompatible direct built-in compositions and display-only selectors while respecting custom overrides.

- CURRENCY/PERCENT preserve authored decimal scale by default (percent after scaling by 100); explicit minimum pads, explicit maximum rounds. Values beyond Intl's 100-fraction-digit output capacity fail unless an explicit maximum allows rounding. This changes omitted-precision display defaults; applications that need fixed monetary minor-unit precision must pass it explicitly.

- CURRENCY and PERCENT reject malformed decimal inputs, unknown or contradictory options, unsupported grouping and invalid arity through the terminal Fluent error channel instead of rendering partial fallback text. CURRENCY now requires an explicit uppercase three-letter code. Catalog checking diagnoses invalid direct calls; application overrides remain supported. Valid explicit Intl currency options and native default precision remain unchanged.

### Fixed (Catalog admission)

- Usage analysis retains all compatible literal targets for translators with unknown namespaces, including dotted attribute paths and aggregate attribute owners, rather than reporting later matches as unused.

- Align typed raw lookup with attribute-only runtime messages and normalize nested dotted/dashed namespace aliases in generated message and attribute argument maps without admitting unknown keys.

- Freeze shared parsed-resource ASTs and seal published bundle configuration. Reject adding resources to shared bundles while retaining the mutable, cache-disabled construction path.

- Bound parsed-resource, ordinary-bundle and weak custom-function bundle caches by retained UTF-8 source bytes as well as entry counts. Bypass caching for oversized function signatures and account for replacements, eviction and clearing.

- Validate effective inherited DATETIME options, reject fractional precision coercion, and bound explicit time-zone identifiers before formatting or bundle caching.

- Validate inherited NUMBER precision and numeric carriers before rounding. Reject oversized exact fractional display inputs and infinities instead of silently coercing them through binary64, while preserving large integer display.

- Use own-attribute lookup consistently across strict, raw and presence APIs, and require declared targets in internal message/term references. Preserve empty values and report throwing argument valueOf access through the normal error path.

- Continue automatic translation fallback through the configured default locale's structural parents after exhausting the requested locale's chain, preserving explicit fallback policies and canonical deduplication.

- Invalidate ambient request defaults when the server configuration generation changes, preserving explicit request locale pins and preventing stale synchronous format/clock reads.

- Validate JSON request snapshots before recursive copying, reject accessor-backed catalog values, and sample loader fields once. Snapshot Date values through their intrinsic instant.

- Preserve complete JSON catalog rich tags alongside placeholders and escaped braces, and flatten unclosed rich markup frames without repeatedly copying descendants.

- Share authored numeric, variant and call admission between checker and typegen. Diagnose invalid default NUMBER/DATETIME calls and explicit options in the checker while allowing intentional application overrides.

- Share iterative transitive caller-schema analysis across checker and typegen, reuse strongly connected components, and bound expanded variable sets. Compare locales without retaining every locale graph at once.

- Return only effective last-wins message definitions from typegen extraction, including when overrides remove attributes. Internal resolver validation guards no longer double-charge string interpolation against the callback argument budget.

- Bound FTL resource bytes, aggregate resource arrays and nesting before runtime or tooling parsing. Reject duplicate named arguments, positional arguments after named arguments and excessive call argument counts in runtime AST admission. Keep intentional last-wins entry overrides.

### Fixed (Resolver resource limits)

- Bound retained diagnostic messages to a separate 1 MiB UTF-8 budget and cap per-bundle Intl memoization at 64 entries per constructor, bypassing retention for oversized keys.

- Enforce per-pattern work, placeable, expression-depth and UTF-8 output/argument limits, with fatal exhaustion and no partial output even in diagnostic mode.

### Fixed (Term scope isolation)

- Restore the parent parameter frame after nested Fluent term calls, including through message references, select branches and attribute formatting. Keep the pinned upstream parser and value types; the local Apache-2.0 resolver adaptation carries its license and notice.

### Fixed (Resolver integrity)

- Stop failed argument chains and default branches in raw diagnostic previews without disabling independent placeholder recovery. Preserve ordinary numeric selector precision up to 19 fractional digits when no explicit rounding was requested.

- Stop ordinary translation resolution on the first Fluent error instead of executing outer functions or default branches after failed expressions. Reject unresolved callback arguments and missing term-local interpolations while keeping raw previews and omitted term selectors compatible.

### Fixed (Exact numeric admission)

- Report lossy numeric FTL literals and duplicate select variants in catalog checks, reject unsafe parsed numeric literals and duplicate runtime variants, and guard numeric selection without converting exact bigint display values to rounded numbers.

### Fixed (Plural rules)

- Normalize decimal Fluent NUMBER rounding and visible scale before selection, support ordinal rules, interpret literal grouping booleans, and keep safe bigint arguments numeric for exact variants. Reject unsafe NUMBER selector values rather than silently rounding them.

### Fixed (Fluent calendar options)

- Interpret DATETIME hour12 string/numeric literals as actual booleans and reject malformed calendar, hour-cycle and numbering-system option types before Intl coercion. Cover nested calendar overrides and repeated cache lookups.

### Fixed (Calendar preferences)

- Detect ignored date/time calendar, numbering-system and hour-cycle preferences in both the formatter and Fluent DATETIME instead of silently displaying a different calendar. Preserve Intl option precedence and normal CLDR locale fallback.

### Fixed (Fluent DATETIME runtime)

- Validate DATETIME inputs using the shared temporal parser, accept explicit timeZone options, carry request/provider zones through primary and fallback bundles, and include the zone in bundle cache identity. Report refused inputs/options through Fluent resolver diagnostics.

### Fixed (Strict temporal input)

- Validate ISO calendar fields, explicit offsets and integral milliseconds before Intl formatting; reject invalid or out-of-range values, and preserve unzoned civil fields independently of the runtime zone. Require explicit instants for zone conversion instead of guessing a DST mapping.

### Fixed (DateTime time-zone fallback)

- Report invalid explicit time zones and preserve the instant as an ISO UTC string instead of silently substituting the host time zone. Diagnose zone validity independently of the locale.

### Fixed (Exact decimal display)

- Preserve bounded fractional decimal strings in CURRENCY and PERCENT, including exact percent scaling on the invalid-options fallback path.

### Fixed (Provider and request snapshot consistency)

- Detach provider defaults and named formats, store an immutable clock instant, and capture function entries once per render. Use the active request's defaults in the serializable configuration snapshot with the same locale and revision checks as server translators; preserve side-query isolation.

### Fixed (SSR configuration generations and function ownership)

- Include the request locale revision in React request-config memoization, so a locale ABA switch cannot reuse a previous generation's catalog snapshot. Keep loaded fallback functions locale-local unless explicitly overridden per call, and capture the bundle cache's function table and bypass option once.

### Fixed (Fluent catalog and translation snapshots)

- Reject accessor-backed FTL source arrays before executing caller code across catalog normalization, explicit translation options and request-config results. Snapshot the same translator defaults for plain, rich, raw and attribute rendering; explicit invalid arguments no longer silently reuse defaults.

### Fixed (Accept-Language negotiation)

- Apply the most specific canonical language exclusion before structural fallback, retain the highest quality for duplicate ranges, and rank wildcards without masking later acceptable preferences. Keep parsing and negotiation in the shared library.

### Fixed (Package and release contract)

- Snapshot provider FTL arrays from own data descriptors, rejecting sparse/accessor entries without executing user getters or accepting inherited values.
- Remove a stale lint suppression and fix the V142 lint error found in the complete Node/Next CI matrix.
- Extend the installed-tarball contract to verify every conditional export, main/type/bin and side-effect target is packed, and execute the published CLI entry point.

### Fixed (Client provider snapshots and locale defaults)

- Detach and freeze provider catalog arrays before exposing them through context; preserve nested provider isolation.
- Resolve navigation's configured default without a provider; keep the standalone locale hook's established default.
- Make provider clock changes immediately visible, compare Date timestamps rather than object identity, and reject invalid timer intervals by not starting a timer.
- Register the V141 navigation helper in the client size fixture and correct the factory import in the integration probe.

### Fixed (Instance locale and request configuration isolation)

- Isolate automatic instance locale detection and instance navigation from other runtime instances; retain explicit request locale pins.
- Avoid calling global request loaders from local-instance formatters, and share request-memoized catalog snapshots between instance messages and translations.
- Version global configuration reads and request locale switches to prevent stale in-flight publication after an ABA change; independently resolve Next headers and cookies.

### Fixed (Catalog reference and argument consistency)

- Check exact message/term references and attributes, potential cyclic references, duplicate terms and additional caller variables across locale catalogs, respecting effective definitions and term-local scopes.
- Keep language-specific select variants and omitted reference variables valid.
- Align V139 usage regressions with the invariant that usedKeys contains only public catalog keys.

### Fixed (Usage dependency reachability and CLI locale aliases)

- Follow transitive Fluent message and term dependencies from recognized live keys, including precise attribute targets and effective overrides; avoid counting attribute-only owners as public value keys.
- Resolve nested attribute owner aliases and aggregate attribute candidates consistently with runtime lookups.
- Canonicalize CLI reference locale aliases for both consistency and usage reports.
- Align the existing failed-rollback regression with V138 atomic backup restoration: preserve the installed output if restoration fails.

### Fixed (Catalog watcher and rollback conflict handling)

- Poll catalog metadata alongside native directory notifications to observe linked files outside the watched tree; include device identity and unambiguous structured signatures.
- Preserve concurrently modified pseudo outputs during rollback and retain recovery data when ownership cannot be established; restore backups by direct rename.
- Preserve primary typegen rename errors when staging cleanup also fails, and fix the V137 unsafe argument lint error.

### Fixed (Intl formatter correctness and measured client budgets)

- Preserve inherited and non-enumerable date/time options, read their getters once, and avoid reusing implicit runtime-zone formatters after the runtime zone changes.
- Preserve one-shot list iterables on Intl fallback and exact large integer values in CURRENCY/PERCENT, including integers longer than 256 digits.
- Rebase client size limits by small amounts after the measured V136 rich-text provenance increase; retain the production size gate.

### Fixed (Rich markup provenance and component arguments)

- Interpret only catalog-origin markup and actual React element arguments in rich translations; preserve interpolated strings and literal error fallbacks without modifying the shared bundle.
- Preserve literal interpolated markup in plain translations and the original spelling of malformed catalog tags.
- Accept required variables through FormattedMessage values without dummy args, and avoid inherited properties in Fluent argument maps.
- Update existing typegen regression checks to distinguish value keys from aggregate attribute owners.

### Fixed (Attribute contracts and NodeNext declarations)

- Rewrite generated ESM declaration imports to explicit .js specifiers so NodeNext retains navigation and translation types.
- Emit a separate aggregate attribute argument map, including attribute-only message owners; preserve namespace inference and require rich message variables while permitting React elements and tag renderers.
- Report unsupported React element interpolation in aggregate string attributes instead of returning placeholder tokens.

### Fixed (Transitive Fluent TypeGen arguments)

- Resolve message and attribute references across the effective catalog when generating required argument types; respect last-definition overrides and term-local scope.
- Handle cyclic reference graphs without recursive traversal or invented variables.
- Express route query optionality without the empty-object type that failed V133 ESLint.

### Fixed (Typed route parameters and redirects)

- Preserve single, required catch-all and optional catch-all parameter cardinality in route types, allowing optional-only and static URL objects without query.
- Preserve route and locale inference in both redirect helpers, including wrapped hrefs, and support direct and wrapped dynamic URL objects at runtime.
- Extend installed-consumer checks to cover the corrected navigation contracts on TypeScript 5.1 and the repository compiler.

### Fixed (Concrete route matching and URL query preservation)

- Treat incoming middleware, rewrite and hreflang paths as concrete URL values rather than unfilled developer templates; retain strict template validation for navigation inputs.
- Preserve same-named query parameters in hreflang when an optional catch-all has no path value.
- Preserve query fields on absolute host URL objects and reject traversal across encoded slash boundaries when generating dynamic parameters.

### Fixed (Middleware cookie migration and header isolation)

- Read and migrate legacy locale cookies using the effective `localeCookie.name`; preserve explicit locale switches even when Accept-Language agrees with the target.
- Reject locale header names that collide with reserved HTTP or internal Next.js routing metadata.
- Restrict router alias handling to the empty fetch destination and vary its responses on `Sec-Fetch-Dest` to isolate shared-cache variants.

### Fixed (Concurrent request configuration reads)

- Capture the loader and locale configuration for a complete server translation/provider read, so concurrent registrations cannot mix primary and fallback catalogs.
- Prevent fallback loads or obsolete configuration reads from publishing defaults into the active request store; reset locale-specific defaults when a pinned locale changes.
- Preserve an explicit request-config registration made while a plugin alias import is in flight.

### Fixed (Bundle cache bounds and input snapshots)

- Enforce a shared 500-entry LRU budget across custom-function tables without strongly retaining their closures; release all custom cache entries on clear.
- Normalize locale aliases at the low-level bundle cache boundary and snapshot FTL source arrays without invoking caller-controlled array methods or inherited entries.

### Fixed (Regional message inheritance and provider parity)

- Resolve missing messages from configured regional parent catalogs before the default locale, retaining explicit fallback overrides.
- Support ordered request-config fallback locale lists and forward the full serializable fallback chain to Client Components with each catalog's locale intact.
- Preserve explicitly supplied fallback lists (including an empty list) instead of prepending the automatic default; isolate standalone request loaders from global locale defaults.
- Do not reload a direct fallback catalog through equivalent locale aliases; preserve empty FTL catalogs as actual bundles.

### Fixed (Regional locale aliases and script direction)

- Check equivalent script spellings of CLDR regional parent catalogs before broader language fallbacks, preserving existing parent priority.
- Resolve writing direction from explicit or likely scripts and CLDR script metadata without depending on optional `Intl.Locale` text information APIs.

### Fixed (Default-locale and partial-catalog fallback)

- Automatically load the configured default locale as the fallback catalog for missing translations in global server APIs and `createI18n()` instances, while preserving explicit fallback overrides and fallback priority.
- Merge `t.attrs()` per attribute across fallback catalogs, keeping higher-priority values and filling only missing attributes.
- Compose `FluentProvider` `fallbackMessages` before any additional `fallbackBundles` instead of silently dropping the direct fallback when both are supplied.

### Fixed (Fallback locale validation)

- Validate single fallback locale options before invoking loaders, and reject malformed fallback configuration before publishing request defaults or forwarding it to Client Components.
- Skip equivalent primary locale aliases and deduplicate fallback locale aliases without changing loader-facing spelling or priority.

### Fixed (Server validation and build graph)

- Reject control characters in namespace selections before trimming, including control-only strings, consistently across server translators, request snapshots and catalog pruning.
- Validate and defensively copy explicit locale lists passed to `setRequestLocale()` and `getStaticParams()`; preserve the established empty-array behavior of `getStaticParams()`.
- Rewrite side-effect imports and dynamic imports consistently with the module graph scanner in ESM and CommonJS builds, including explicit JavaScript suffixes.

### Fixed (Server API input boundaries)

- Reject explicit null locale arguments in global message, translation, formatter and request-config snapshot APIs instead of silently selecting the request locale.
- Validate own fallback locale array entries before copying, rejecting inherited sparse entries and avoiding caller-controlled array methods.
- Reject non-array and inherited server locale configuration entries before updating global configuration.
- Require single-string translator namespaces and reject drive/stream separators and control characters in namespace loader selections.

### Fixed (Remaining request-boundary snapshots)

- Snapshot namespace selections in `getRequestConfigSnapshot()` before asynchronous locale detection and capture formatter time-zone options before global or instance formatter loading can yield.
- Return independent, validated FTL-array and JSON catalog copies from `createI18n().getMessages()` so callers cannot mutate the loader-owned source used by later translations.
- Align the Next.js integration fixture with request-config catalog isolation and mutable public function snapshots that cannot mutate the frozen fallback table, while retaining explicit-source bundle-cache mutation coverage.
- Preserve same-named search parameters when optional catch-all route segments are absent, correctly prioritize localized public static routes over internal fallbacks, and avoid inherited Object.prototype values when resolving route parameters.
- Preserve special named Intl format keys during defensive cloning, including own `__proto__` keys, without changing the cloned format group's prototype.

### Fixed (Request-config snapshot isolation)

- Snapshot request-config message arrays and JSON catalogs before request memoization, and return independent copies so mutations by a loader or a consumer cannot change later translations in the same render.
- Copy named Intl format presets into request state and return defensive copies from `getFormats()` and `getRequestConfigSnapshot()`.
- Snapshot custom Fluent function tables from request config and per-call translation options before asynchronous work, preserving stable private identities for the bounded bundle cache.

### Fixed (Request locale races and translation option snapshots)

- Preserve explicitly pinned private-use and Unicode-extension locale tags during request resolution. Language-only fallback remains for negotiated headers/cookies, but no longer rewrites an established request locale to its base language.
- Re-check the request-scoped locale after awaiting Next.js headers and cookies so a concurrent `setRequestLocale()` cannot be overwritten by late locale detection.
- Snapshot caller-owned fallback catalogs, fallback locale arrays, and default translation values before asynchronous locale/config loading in global and instance translation APIs.
- Clone Date-valued request defaults on request-store ingress and request-snapshot egress so sibling components cannot mutate one another's formatting instant.

### Fixed (Fallback locale loading and catalog file safety)

- Validate fallback locale requests at the instance-scoped `createI18n` loader boundary and resolve aliases to the configured locale spelling.
- Reject special catalog files before opening them and use nonblocking reads on supported POSIX platforms to prevent a named pipe from indefinitely blocking a request.

### Fixed (CLI output and release preflight)

- Flush complete `next-fluent check` reports before exiting, including large JSON reports redirected to pipes, while preserving the success/failure exit code.
- Reject real manual publication from a tag named `main` or an unspecified ref type; only the `main` branch is accepted.

### Fixed (Instance locale allow-list)

- Route explicit locales in `createI18n().getMessages()`, `getTranslations()`, `forLocale()`, and `getFormatter()` through the instance's configured locale allow-list. Reject unsupported and null values before loaders run, and pass the exact configured spelling for accepted aliases.

### Added (Safe catalog file loading)

- Add a lightweight Node-only `catalog-reader` entry with asynchronous `readCatalogFromRoot(root, ...segments)` for root-confined `.ftl`/`.json` reads. It rejects traversal and absolute path components, validates regular files, and refuses symlinks whose resolved targets escape the configured catalog directory.
- Re-export the reader from `catalog-io`, use the lightweight entry in the documented server request-config example, and verify both public entry points in the installed-consumer contract.

### Fixed (Namespace selection and request validation)

- Match dotted namespace paths against the same kebab-case FTL ids used by translators, and ignore malformed declarations when a complete definition with the same ID remains effective.
- Validate explicit locales passed to `createI18n().getMessages()` before calling application loaders; reject an explicit null `defaultLocale` instead of silently falling back to the global default.
- Snapshot mutable `fallbackLocales` before `getTranslations()` awaits request-locale resolution, preserving the caller's selection for both global and instance-scoped loaders.

### Added (Namespace-aware loading)

- Pass one or more requested namespaces to request-config and `createI18n` message loaders, allowing applications to read only the catalog files a route needs.
- Let `FluentServerProvider` load and prune selected namespaces, including transitive Fluent message references, shared terms, and fallback catalogs, before serializing them to Client Components.
- Extend `pickMessages` to select multiple namespaces in one pass. Existing one-argument loaders and full-catalog provider behavior remain compatible.

### Fixed (Namespace pruning)

- Fail when a selected message or term transitively references an FTL entry the parser rejected, including malformed cross-namespace dependencies; unrelated malformed namespaces remain pruned.
- Snapshot `FluentServerProvider` namespace arrays before awaiting request configuration, so the loader and catalog-pruning pass cannot observe different selections after caller mutation.

### Fixed (Server/client boundary)

- Route `/server`, `/server-provider`, `/factory`, and `/middleware` through browser-only guard entries carrying Next.js's `server-only` marker. This preserves normal Node/Edge server imports while making Next.js reject accidental Client Component imports.

### Changed (Package identity)

- The public npm package is now scoped as `@rustokrs/next-fluent`. Install and import it using the scoped name; the `next-fluent` CLI command and GitHub repository name remain unchanged.

### Fixed (Catalog discovery)

- Report unreadable catalog symlink targets instead of silently omitting them from catalog checks and declaration generation.

### Fixed (Usage scanning)

- Fail `check --usage` when a source directory or symlink cannot be inspected, rather than silently omitting call sites and misreporting live catalog keys as unused.

### Fixed (Pseudo-localization CLI)

- Require a `.ftl` output path for single-catalog `pseudo` runs, preventing Fluent text from being written under a misleading `.json` or other extension.

### Fixed (Server request configuration)

- Reject invalid locale values before invoking application request-config loaders, preventing malformed route or API input from reaching catalog path construction.

### Fixed (Server fallback configuration)

- Snapshot and validate `forLocale` fallback locale arrays before awaiting request configuration, while preserving the established behavior of ignoring `null` and empty-string placeholders.

### Fixed (Server locale negotiation)

- Reject an explicitly empty locale allow-list and snapshot own locale/cookie/header options before awaiting Next.js request APIs, so mutable caller configuration cannot change validation or request locale selection mid-flight.

### Fixed (Formatter cache)

- Bypass formatter caching when an Intl option is inherited from the prototype chain, preventing prototype-pollution changes from reusing a formatter built with different effective options.

### Fixed (Locale negotiation)

- Apply `Accept-Language` `q=0` exclusions as basic language-range matches: a refused parent language excludes configured descendants, while refusing a specific regional tag no longer excludes its generic parent.

### Fixed (Release tooling)

- Reject GitHub Releases whose `v` tag does not match `package.json`, and prevent manual non-dry-run publication from refs other than `main` while keeping branch dry-runs available.

### Fixed (Server request isolation)

- Keep request-scoped locale defaults isolated when a request-config loader resolves the requested locale to a different effective locale; snapshots and formatters now consistently use the resolved locale and cannot borrow or overwrite another locale's time zone, clock, or other defaults.

### Fixed (Release tooling)

- Verify consumer imports and declarations against the actual npm tarball rather than a repository symlink; resolve ESM imports from the isolated consumer and retain the CI-selected peer versions.
- Verify that the root `react-server` export condition exposes server-only declarations while the default root condition remains browser-safe.
- Check the published declarations with the documented TypeScript 5.1 floor, in addition to the repository's internal TypeScript 7 compiler.

### Fixed (Navigation)

- Reject backslashes in dynamic route parameter segments before encoding, matching the shared decoded-path safety policy.
- Treat exact internal and localized dynamic route templates as templates, not literal parameter values; require callers to provide every required parameter explicitly.
- Reject encoded slash sequences that conceal `.` or `..` path segments even when ordinary encoded slashes are permitted in navigation hrefs. Harmless encoded slashes remain supported.

### Fixed (Navigation)

- Share one internal path-segment safety check across locale-prefix validation, URL resolution and localized route-template validation. This removes three copies of the same decode/traversal/control-byte loop while preserving each caller's distinct slash and delimiter policy.

### Fixed (CLI)

- Remove the duplicated `collectCallSites` JSDoc comment that caused a generated declaration-file diff despite an unchanged public signature.

- Correct the Next integration probe's bidi-isolate removal regex: it must match the two Unicode isolate code points, not the literal characters `u`, `2`, `0`, `6`, `8`, `9` that corrupted every HTML marker.

- Read size-budget contributors from esbuild's output-level `inputs[].bytesInOutput` metadata (not the input table), so over-budget reports actually list the responsible modules.
- Run the size gate after browser integration and always execute the final dist-freshness check, even if an earlier independent gate fails.

- When the client bundle size budget is exceeded, print the largest minified input contributors from esbuild's metafile. This makes stale size baselines and unexpectedly retained modules actionable without relaxing any budget.

- Mark a factory-shaped initializer invalid when its recognized namespace import is shadowed by a local parameter/value. Its result is no longer treated as a translator merely because the member name matches.

- Update the destructured-local regression to use a catalogued literal key, verifying that conventional prop translator calls remain discoverable without borrowing the enclosing namespace.

- Preserve legacy static call-site analysis for conventional local `t()`/`translate()` names while preventing invalidated mutable translators from claiming stale keys. Track the invalidation state explicitly.
- Use prefix maximum ends for overlapping parameter/destructuring exclusion ranges, so an inner short range cannot hide a still-active outer binding range.

- Use explicit hexadecimal character escapes for destructuring declaration openers so ESLint's `no-useless-escape` rule accepts the scanner without changing its matching behavior.

- Run the generated-dist freshness gate after lint, typecheck, unit, coverage and integration checks in CI. A stale dist tree remains a failing gate but no longer masks independent failures. Keep the package `ci` script in the same order.

- Parameter/destructuring defaults now suppress only writes to their own bound names. An assignment to an enclosing mutable translator from a default expression remains visible to the reassignment scanner.

- Merge parameter/default exclusion ranges and use binary search during reassignment analysis, avoiding a per-assignment linear scan as files grow. Correct template-interpolation expression boundaries for regex-literal detection.

- Recognize simple object/array destructured local declarations as lexical shadows. This prevents a local `const { t } = props` or `const [t] = props` from being attributed to an enclosing translator; assignment-like defaults inside the pattern are excluded from mutation tracking.

- Use a build-compatible assignment-operator scanner and explicitly skip equality/arrow operators after a single `=`; preserve detection of actual reassignment operators.

- Exclude assignment-like expressions inside recognized function/arrow parameter ranges from mutable translator invalidation; this prevents default parameter expressions from corrupting an enclosing binding.

- Usage analysis now recognizes namespace imports (for example `import * as Fluent`), simple typed/destructured parameters, and mutable translator reassignments. A reassignment to a supported factory or translator alias updates the binding; an unrelated reassignment stops attributing later calls to the previous translator. Nested template interpolation delimiters are retained for balanced call-argument parsing.

- Preserve usage analysis for a single visible forward translator declaration and dynamic prop calls backed by a same-file translator name, without reintroducing sibling namespace leakage. Recognize named next-fluent factory imports with aliases and simple typed translator declarations; skip unrelated imported factories. Read only top-level JSX message IDs and treat an overriding later spread as dynamic.

- Usage analysis now tracks enclosing brace scopes and simple parameter/declaration shadows instead of borrowing namespaces from sibling blocks. Recognizes direct immutable aliases and leading-dollar translator names, excludes unrelated member calls, and reports dynamic keys even when a recognized translator's namespace is dynamic. Ignore comments also suppress missing-attributes diagnostics for resolved keys.

- Reject command-incompatible flags instead of returning success after ignoring them. Catalog collection and usage-source reads report filesystem failures through the CLI error path; non-regular input paths are rejected. Directory-mode pseudo generation rejects an output ending in `.ftl` regardless of case.
- Deduplicate usage scans by real path across all default source roots, so a symlinked root cannot inflate dynamic or missing-key diagnostics.

- `check --usage` now honors `next-fluent-ignore` only inside JavaScript/TypeScript comments; matching text in strings and JSX no longer suppresses diagnostics. The usage lexer also distinguishes regex literals after control conditions from division and handles postfix `++`/`--` correctly.
- Pseudo-localization preflights physical paths and file identities for all inputs and outputs, rejecting symlink/hard-link aliases that would overwrite catalogs or collapse multiple outputs. Typegen rejects catalog output extensions and input aliases at CLI startup. Empty option values and usage-specific flags without `check --usage` now fail explicitly.
- Pseudo-localization now revalidates the complete output set at each write boundary and atomically replaces each catalog through a temporary file staged under the destination directory on the same filesystem, so a late symlink/hard-link swap cannot truncate an input catalog.
- Pseudo-localization stages the complete output set before committing, keeps existing files as rollback backups, and restores earlier outputs if a later replacement fails. If rollback itself fails, recovery directories are retained and reported.
- `createFormatter().list()` now stringifies non-iterable primitive values instead of silently dropping them; nullish inputs remain empty and hostile iterator accessors degrade without throwing.
- Pseudo self-overwrite diagnostics now recommend a different output directory or file path, as appropriate.
- Typegen and pseudo now share internal physical-path validation, staged-file creation, permission preservation, same-filesystem replacement and cleanup helpers; the public API surface is unchanged.
- Pseudo preflight now rejects ancestor/descendant output-path conflicts before creating any output directories.

### Fixed (Runtime and diagnostics)

- FluentProvider now keys bundle memoization by exact catalog source rather than a 32-bit hash, preventing stale primary or fallback translations on hash collisions.
- Explicit-locale redirect() and permanentRedirect() now use the temporary locale-switch signal for internal paths. Absolute domain targets remain canonical when locale-cookie persistence is disabled and use the signal when the cookie can be updated.
- Internal navigation hrefs reject decoded traversal, encoded backslashes, malformed percent escapes and controls before locale or basePath rewriting. Direct URL-object pathnames also reject encoded separators; percent-encoded slashes remain supported inside string route parameters.
- localeCookie: false now disables cookie reads as well as writes; detected responses no longer vary on Cookie when it cannot affect locale selection.
- useNow() clones Date snapshots per consumer and returns a defensive Date copy, so mutating one component's value cannot change a sibling's instant.
- Middleware canonical redirects to localized root routes now resolve from the request origin instead of inheriting the current pathname; rewrite-pass tokens use Web Crypto when UUID generation is unavailable.
- Repaired the coverage runner's middleware matcher and newline-delimited aggregate suite; added a syntax and generated-import regression test.

- `check --usage` now recognizes the `locales` property in `createTranslator` fallback-bundle options and correctly applies the optional third namespace argument.
- Navigation and trusted forwarded-host matching compare normalized host identities, so trailing-dot FQDNs with explicit ports do not trigger false cross-domain routing or expose the dotted internal authority.
- Locale configuration distinguishes sparse arrays from invalid locale entries and reports the offending non-string locale; typegen reports input-catalog alias collisions before extension checks.

### Added

- Formatter cache keys distinguish primitive option types, include non-enumerable own data properties, and bypass caching for inherited/accessor/object-valued or oversized options. Cache-key creation no longer invokes user getters or toJSON. CURRENCY/PERCENT keys distinguish omitted options from invalid precision/display values.

- `CURRENCY()` and `PERCENT()` preserve bigint values and bounded exact integer strings instead of rounding them through Number, including their plain-text option-error fallbacks.
- `dateTime()` inherits the configured time zone when a per-call option is undefined, and reports invalid options even without an explicit time zone. Only actual style/component combinations qualify for the style-removal retry. Named format presets no longer resolve inherited object properties.

- Locale lookup now uses region-disambiguated likely-script branches and same-language CLDR 48.2 regional parents before generic catalogs. Raw and canonical locale identity bounds also reject UTF-8 padding and oversized alias expansion.

- Shared `parseAcceptLanguage` and `acceptedLanguageRanges` utilities for custom host negotiation. The parser retains wildcards and zero-quality entries, uses exact thousandths, and rejects malformed HTTP bytes, parameter names and repeated q parameters. All Accept-Language entry points enforce 4096-byte/64-range bounds before parsing.

### Breaking

- **Production middleware now requires a Host allow-list.** Set `trustedHosts`
  to the public hostnames served by the application. When `domains[]` is
  configured and `trustedHosts` is omitted, those domain hostnames become the
  allow-list automatically. Reverse proxies that rewrite `Host` must list both
  the backend-facing Host and the public forwarded host. This prevents
  request-controlled Host values from being reflected into redirect
  `Location` headers or alternate `Link` URLs; unlisted hosts receive
  `421 Misdirected Request`. The allow-list normalizes explicit default ports
  and rejects duplicate domain authorities that differ only by `:443`.

### Fixed

- The shared typegen writer rejects catalog output extensions and symlink/hard-link aliases of input catalogs, including direct API calls, Next plugin startup and watcher regenerations; it revalidates the destination immediately before writing. Generated declarations are now committed with an atomic same-directory rename to avoid truncating a catalog through a late path swap.
- `watchCatalogs()` rejects invalid polling intervals instead of letting Node clamp them to a 1ms busy loop.
- Pseudo-localization preserves HTML overlay tags when quoted attributes contain `>`, and `pseudoLocalizeFtl()` rejects custom delimiters that would alter Fluent structure.
- `check --usage` recognizes only complete type-only assertions as static keys; expressions concatenated after `as` or `satisfies` remain dynamic instead of being misreported as literal keys.
- `check --usage` decodes JavaScript escapes in static string/template keys before matching catalog entries; unsupported escapes remain dynamic.
- `check --usage` reads only top-level `namespace` options; nested properties and spreads that can override the namespace remain unverifiable. The `createTranslator()` second argument now takes precedence over its optional third namespace argument exactly as at runtime, including fallback-bundle detection via `locales`.
- Reject JSON message-ID collisions even when literal dotted keys and nested paths have the same diagnostic spelling.
- Parse FTL resource arrays independently in catalog checks, typegen, usage analysis and namespace pruning, preserving per-resource BOM handling and runtime resource boundaries.
- Compare and prune effective last-wins message definitions, not attributes or dependencies removed by overrides; use a map for linear-time duplicate-ID merging in typegen.
- Separate exact routing locale identity from language negotiation; regional locales keep their own prefixes and domain membership, and invalid domain/prefix locale declarations are rejected.
- Snapshot direct middleware, navigation and runtime factory inputs so later caller mutations cannot desynchronize routing or trusted-host settings.
- Reject malformed or foreign incoming Host authorities before backend URL fallback; normalize dotted domain names with ports in navigation.
- Preserve identity route matches when resolving internal paths in navigation.
- Resolve middleware route identity and hreflang links in the active locale before probing other locales; canonicalize prefixed aliases directly in never mode.
- Reject duplicate localized route shapes that differ only by percent encoding or dynamic parameter names.
- Resolve the request locale before the first getFormats() lookup; keep alternate-locale and instance translation defaults separate from the active request store.
- FluentServerProvider now loads a locale-only fallback catalog and forwards its resolved locale and messages; an explicitly empty fallback is not replaced by a loader result.
- Use FluentFunction rather than the broad Function type for custom-function cache identities.
- Restored the server request-config resolver and request-scoped loader accidentally removed from `src/server.ts`; server APIs no longer reference an undefined `loadConfig` during the TypeScript 7 build.
- Server locale configuration now snapshots caller-owned locale arrays, preventing post-configuration mutation from silently expanding the global allow-list.
- Typed dynamic navigation routes now require a URL object with their path parameters; raw template strings can no longer turn `[id]` into a literal encoded segment.
- Localized route templates now have to preserve dynamic parameter cardinality (single, required catch-all, or optional catch-all); reordering named parameters remains supported.
- Dynamic route values reject empty, dot, dot-dot, and control-character segments before URL encoding, preventing URL normalization from collapsing or traversing generated paths.
- The documented Next 16 integration command now sets its version through a Node wrapper and works on Windows shells as well as POSIX shells.
- Request-store defaults, formats, time zone and `now` are now populated only from the active request locale; alternate-locale translation/config snapshots no longer mutate the current render's ambient settings.
- Custom-function bundle cache keys now include the current function-name/function-identity table, so replacing a function on a reused mutable object cannot return a bundle with stale behavior.
- Request-scoped instants are validated and defensively copied; mutating a Date returned by getNow() or a config snapshot can no longer change the time observed by sibling Server Components.
- Server bundle reuse now goes through the shared bounded cache, preserving exact catalog source and custom-function identity checks and honoring `clearBundleCache()` during a request. Fallback catalogs load concurrently without changing their declared priority.
- Alternate-locale snapshots and formatters no longer inherit the active request's time zone, instant, or named format presets when the alternate config omits them.
- Cleared the TypeScript 7.1 ESLint failures in middleware, URL validation, route validation, and locale-prefix validation without weakening the lint rules.
- Tightened typed translation arguments and correlated `FormattedMessage` IDs with their exact argument requirements, rejecting missing, unknown, and cross-message variables.
- Kept the `FormattedMessage` runtime lookup compatible with the stricter distributive public props under TypeScript 7.1 and exposed the component with a concrete React-compatible props signature.

- The Next.js typegen watcher now supports both catalog directories and single
  .ftl/.json files. In development it remains active when the configured input
  does not exist yet, detects its later creation, and recovers after a watched
  directory is removed and recreated. The plugin starts the watcher even when
  initial generation fails; production builds still fail fast.

### Removed

- An unreachable `console.warn` in the bundle cache. It reported errors returned
  by `FluentBundle.addResource`, but that method only ever returns errors for
  overrides it refused, and the library calls it with `allowOverrides: true` —
  both `errors.push` calls in `@fluent/bundle` are guarded by
  `allowOverrides === false`. Duplicate ids are resolved last-wins on purpose and
  reported where the catalog is read, so the warning could not fire. A
  diagnostic that cannot fire reads like one that exists.


- **`<FluentServerProvider>` now reports what it cannot serialize.** A function is
  code, so nothing can carry one across the Server Component boundary — and the
  provider drops four kinds of them: custom Fluent `functions`, callback entries
  of `defaultTranslationValues`, `onError` and `getMessageFallback`. In
  development it now warns once and names all of them, with the fix: define them
  on a `<FluentProvider …>` inside a `'use client'` wrapper as well. Without it a
  message formats on the server and renders its own key in a Client Component, a
  `{rich}` placeholder loses its callback, and a custom fallback reverts to
  `locale:key` — none of which said why. Production is unaffected.
- **`npm run coverage`.** Runs the suite under Node's coverage reporter, scoped to
  `dist/` with `--test-coverage-include`, and fails on Node's own
  `--test-coverage-lines/-branches/-functions` thresholds. The audit reports have
  quoted coverage since pass 15 and nothing recorded or enforced it; CI now has a
  `Verify coverage floor` step. Scoping matters: Node's `# all files` row averages
  in the test files and the scripts that run them, so the figures quoted in earlier
  reports were library and harness together, and moved with every stub callback a
  test defined. Library-only they are 97.34% lines / 93.48% branches / 96.80%
  functions, against floors of 97 / 93 / 96.5.
- **Custom Fluent functions are documented.** The `functions` option of the
  request config previously appeared nowhere in `README.md`; the boundary was
  mentioned in a single sentence with no example and no description of the
  symptom. There is now a section covering the request-config side, the
  client-side half, and why both share one module.
- **`getLocaleDirection(locale)`.** Returns `'rtl'` for Arabic, Hebrew, Persian,
  Urdu and the rest, `'ltr'` otherwise, so `<html lang={locale}
  dir={getLocaleDirection(locale)}>` works without keeping a locale list by hand.
  The answer comes from `Intl.Locale`, i.e. the same CLDR data the formatters
  use, so it cannot drift from them. Unknown or unusable tags return `'ltr'`
  rather than throwing — a layout render is not the place to fail over a bad tag,
  and every configuration entry point already reports one.

- **Multi-domain browser regression.** `npm run test:next:domains` exercises a
  production Next app behind a TLS reverse proxy using Chromium: all prefix
  strategies, custom prefixes, basePath, Link/router switches, cookies and
  alternate links. Runs against Next 15 and 16 in CI.

- **Per-domain `localePrefix`.** Domain entries accept the same mode or
  `{ mode, prefixes }` configuration as the global setting, overriding it in
  full. Middleware, navigation, locale switching and alternate links use the
  destination domain's prefixes and default locale. Overrides are validated
  against the domain's locales; omitted overrides inherit the global setting.

- **`forcePrefix`.** `Link`, `getPathname`, `redirect`, `permanentRedirect` and
  the router methods now accept `forcePrefix`, which adds the locale prefix even
  for the default locale — the URL becomes unambiguous regardless of the
  visitor's stored locale. It is a no-op in `localePrefix: 'never'`, where
  prefixed URLs do not exist. Closes the last navigation gap against next-intl.
- **`redirect()` accepts next-intl's call shape.** Both `redirect(url, { locale })`
  and `redirect({ href, locale, forcePrefix }, type)` work, so migrating does not
  mean rewriting every call site. `createNavigation` also returns `config`.
- **Per-locale URL prefixes.** `localePrefix` now accepts the next-intl shape
  `{ mode, prefixes: { 'en-US': '/usa' } }` in addition to the bare
  `'always' | 'as-needed' | 'never'` mode. Prefixes are validated at
  configuration time (absolute path, no trailing slash, unique, not shadowing
  another prefix) and are honoured by the middleware, `getPathname`, `Link`,
  `redirect`, `usePathname` and the `Link` alternates header.
- **`t.attrs(key)`** returns every attribute of a message in declaration order,
  so `<input {...spreadAttrs(t.attrs('login'))} />` no longer needs one lookup
  per attribute. Bidi isolation marks are stripped because attribute values end
  up in HTML attributes.
- **`t.plain(key)`** formats a message to plain text, dropping rich-text markers
  instead of throwing (`t()`) or returning React nodes (`t.rich()`) — for
  `aria-label`, `title`, `alt` and `<meta>` content.
- **JSON catalogs.** Everywhere FTL text is accepted — `FluentProvider
  messages`, `setRequestConfig({ loadMessages })`, `getTranslations({ messages })`,
  `createFluentBundle` and the CLI — a plain object now works too. Nested keys
  become namespaced ids, `{count}` / `{$count}` become Fluent variables, and a
  `""` key defines the message value while its siblings become attributes.
- **`pickMessages(catalog, namespace)`** (`next-fluent/messages`) prunes a
  catalog to one namespace — including the terms that namespace references — so
  Client Components receive only the strings they render.
- **`checkCatalogs()`** (`next-fluent/check`) and the **`next-fluent check`** CLI
  compare every locale against a reference catalog and report missing, extra,
  duplicated and unparsable keys. Exits non-zero so it can gate CI.
- **`next-fluent typegen --watch`**, plus a `typegen` option on
  `createNextFluentPlugin` that regenerates declarations during `next dev`.
  `--input` is now optional (`./messages`, `./locales`, `./src/messages`,
  `./src/locales` are probed) and `.json` catalogs are picked up next to `.ftl`.
- **Edge runtime check** (`npm run test:edge`): bundles the middleware graph for
  a neutral platform, rejects `node:*`/`require`/`next/headers` references and
  executes it against a Web-standard `Request`.
- **Client bundle size budgets** (`npm run size`), enforced in CI.
- **Usage analysis: `next-fluent check --usage`** and `analyzeUsage()` /
  `formatUsageReport()` (`next-fluent/usage`). The inverse of message
  extraction: the catalog stays the source of truth, and the analyzer reports
  what types cannot — catalog keys no call site references (`unused`), call
  sites too dynamic to verify (`dynamic`), literal keys absent from the
  reference locale (`missing`) and `t.attrs()`/`t.plain()` calls on messages
  without attributes (`missing-attributes`). Keys are resolved through the same
  candidate list the runtime uses, every attribute behind `t.attrs()` counts as
  used, `// next-fluent-ignore` exempts a call site and `--ignore-unused
  <prefix>` a namespace. `missing`/`missing-attributes` fail the command;
  advisories only do with `--strict-usage`. The analyzer never writes to a
  catalog.
- `next-fluent check --usage` now works with a single locale. Cross-locale
  comparison still needs a second catalog, but usage analysis does not, so a
  project that ships one locale can already hunt dead messages.

### Changed

- **Breaking (no released version depended on it):** `FluentErrorCode` no longer
  contains `ENVIRONMENT_FALLBACK`. The public enum described it as "a less
  specific locale had to be used for the request", but nothing in the library
  ever reported it — a `ru-RU` bundle falling back to `ru` resolves silently,
  as it should. An application switching on `error.code` was carrying a branch
  for an event that could not arrive. Reporting it instead would have announced
  ordinary locale negotiation on every request, so the code is gone and
  `test/audit-v12.test.mjs` fails if a public code ever stops being reportable.

- **Breaking (no released version depended on it):** `fnv1a32` and `fnv1a64` are
  no longer exported. The second was a "backwards-compatible alias" that ran the
  32-bit implementation, so the public surface offered a function whose name
  misstated its result. Both were unused, undocumented, and the package has never
  been published. The package root still exports 42 names.
- Build-time tools moved out of the app entry points. `pseudoLocalizeFtl` and
  `generateTypeDeclarations` are now imported from `next-fluent/pseudo` and
  `next-fluent/typegen`; `pickMessages` and `checkCatalogs` from
  `next-fluent/messages` and `next-fluent/check`. They pull in `@fluent/syntax`
  (a full FTL parser), which no browser bundle needs — the client entry dropped
  from 68.2 kB to 44.2 kB minified as a result.
- `createFluentBundle`, `FluentProvider`, `loadMessages`, `getMessages` and
  `getTranslations` accept `MessageSource` (`string | readonly string[] | JsonCatalog`).
- `useMessages()` is typed as `MessageSource | undefined`.
- `LRUCache` rejects non-positive and non-integer sizes instead of silently
  behaving like a one-entry cache.

### Changed

- **`peerDependencies.next` is now `>=15.3.0 <17.0.0`** (was `>=15.0.0`). Next
  15.3 is where the top-level `turbopack` option landed; 15.0–15.2 needed the old
  `experimental.turbo` spelling. That made `needsLegacyTurboConfig()` — which
  shelled out to read Next's `package.json` and parse its version on every config
  evaluation — the only version-conditional code left in the library, and it is
  now deleted instead of carried.
- **The client size budget measures what an app imports, not the package root.**
  Bundling the root entry as an entry point kept code no visitor downloads
  (every module is re-exported there), which overstated the client by 1.7 kB
  minified / 0.7 kB gzip and quietly eroded the budget across three passes. The
  budget now bundles `test/fixtures/size/client-consumer.ts`, which imports the
  documented client API through the published specifiers, and a test fails when
  a new client export is missing from it. Budgets were re-baselined accordingly
  (47.0 kB minified / 15.9 kB gzip measured for the client surface).

- **Node.js 22 stays the floor, deliberately.** No API newer than ES2022 is used
  anywhere in `src/` or `bin/`, and Node.js 20 reached end of life on 2026-04-30,
  so 22 is already the oldest supported LTS. Raising to 24 would exclude apps on
  a runtime supported until 2027-04-30 while unlocking nothing.

### Added

- **`npm run test:next:16`**, wired into `npm run check`. Next.js 16 was
  previously untested: the repository installs Next 15, so the harness branch that
  renames `middleware.ts` to `proxy.ts` never ran and Turbopack — the default
  bundler for `next build` since 16 — was never exercised. The same fixture now
  runs against both majors (`NEXT_FLUENT_NEXT_VERSION` installs the other one
  into the throwaway app). Verified on Next 16.3.6: build under Turbopack with
  the plugin's `webpack` hook present, `proxy.ts` registered as "ƒ Proxy
  (Middleware)", static rendering for `/en`, `/ru`, `/en/about`, `/ru/about`, and
  the runtime redirect/hreflang/cookie checks.
- **`next-fluent/plugin` now works from a CommonJS `next.config.js`.** Until now
  the package was ESM-only, so the config format most Next.js apps actually use
  could not load it. On Node < 22.12 `require('next-fluent/plugin')` threw
  `ERR_REQUIRE_ESM`; on newer Node it returned the module *namespace*, so the
  natural `const createNextFluentPlugin = require('next-fluent/plugin')` failed
  with "is not a function". The plugin now ships a real CJS build (the way
  next-intl does for its own `./plugin`) whose `module.exports` is the factory,
  with `.default` and the named export kept for interop, plus a `plugin.d.cts`
  using `export =` so `import x = require('next-fluent/plugin')` typechecks.
  Only the plugin's six-module dependency closure is duplicated; the app entries
  stay ESM-only.
- **`npm run test:consumer`** — a consumer contract test, wired into `npm run ci`.
  Everything else in the suite runs against the repository, so nothing proved a
  real project could install and use the package. It builds a throwaway consumer
  and checks that every documented entry point resolves and exports what the
  README claims, that every bare import in `dist/` is a declared dependency
  (`next-fluent/config` excepted — the plugin aliases that virtual module), that
  both `next.config.js` and `next.config.mjs` produce a working config whose
  alias points inside the consumer, and that `.mts` and `.cts` consumers
  typecheck under `module: nodenext`. A negative control asserts the typecheck
  harness can still fail.

### Fixed
- Type generation now rejects missing or unsupported catalog inputs without replacing existing declarations; a real empty directory remains valid.
- Production Next builds now fail fast when message type generation fails instead of continuing with stale or missing declarations.

- Server-side locale defaults are now resolved to the exact configured locale spelling; per-call getLocale locale, cookie and header options are validated before request access.
- Middleware rejects malformed localeCookie option objects and invalid localeCookie.name values, and ignores inherited cookie-name properties.

- URL-object navigation can no longer change its authority through a relative pathname or raw auth delimiters. Paths are normalized and validated, userinfo is encoded, and ports are range-checked.
- Type generation now validates readonly mixed MessageSource arrays without leaking any under the TypeScript 7.1-aware lint configuration. Sparse catalog and locale arrays are rejected rather than silently skipping holes.
- The catalog polling watcher distinguishes an empty directory from a missing or unreadable one, preserves the last generated declarations while the target is unavailable, and recovers when the directory returns.
- Routing configuration rejects non-plain localePrefix containers, query/hash/backslash/traversal path templates, encoded separators, malformed escapes, and unsafe basePath values.


- The catalog watcher now reports an unusable target for both of its strategies.
  The "is this a directory" check sat after the `unref` branch, and the Next.js
  plugin always passes `unref: true` — so a `typegen.input` pointing at a single
  catalog file generated types successfully and then watched nothing, silently:
  `writeTypeDeclarations` accepts a file, and a snapshot of an unreadable path is
  always the same empty string, so the poller never saw a change and never said
  anything.


- **`configureServerI18n` validated nothing, and it decided which locale the
  server rendered.** Every other configuration entry point in the package runs
  `validateI18nConfig`; this one accepted anything. `configureServerI18n({
  locales: ['ru', 'de'] })` — `defaultLocale` is optional in the type — left the
  default at `'en'`, so every request whose locale was not pinned resolved to a
  locale the app does not ship, `loadMessages` found nothing, and the page
  rendered its own keys as text with no warning anywhere. An invalid tag such as
  `defaultLocale: 'not a tag'` was stored verbatim and surfaced later as
  `Request config returned an invalid locale.`, blaming the request config for a
  value passed here. Both are now rejected at the call site, with the same
  validator the rest of the package uses.

- **`next-fluent check` ignored symlinked catalogs.** `readCatalogsByLocale`
  walked the catalog directory itself, and a `Dirent` for a symlink is neither
  `isFile()` nor `isDirectory()`, so `messages/en.ftl → ../shared/en.ftl` — how a
  monorepo shares one catalog between apps — never became a locale at all.
  `check` then elected a different reference locale, compared every other locale
  against a smaller key set, and did not report translations that really were
  missing, while `typegen` in the same command read the same file without
  trouble. The grouping is now derived from the same walk the runtime and
  `typegen` use, so agreement is structural rather than something two
  implementations have to keep remembering.

- **`next-fluent check` and the runtime disagreed about which duplicate wins.**
  Fluent resolves a duplicate message id last-wins, so the read order decides
  which of two definitions ships. `check` sorted catalogs with `localeCompare` —
  the process's ICU collation, i.e. a different answer on a different machine —
  while the runtime and `typegen` sorted by code units. For `EN.ftl` beside
  `en.ftl` the two kept opposite definitions, and the duplicate warning that
  says "Fluent keeps the last definition" pointed the developer at the wrong
  entry to delete. There is now one sort, in one place.

- **A JSON catalog could define the same FTL attribute twice.** `normalizeId`
  folds `.` into `-` and a leading `.` is accepted as the attribute marker, so
  `"label"` beside `".label"` — or `"a.b"` beside `"a-b"` — both landed on one
  attribute. The runtime silently kept the last one and `typegen` dropped one of
  them, so an author's translation disappeared with nothing to say so. Message
  ids were already guarded against exactly this; attributes now are too, with
  both JSON paths named.

- **`redirect()` always meant the default locale.** `useRouter().push` resolved
  an href against `options.locale ?? currentLocale ?? defaultLocale`, while
  `redirect` skipped the middle term because a Server Component has no hook to
  read it from — so on a Russian page `redirect('/about')` sent the visitor to
  the English pathname while the button beside it calling `push('/about')` kept
  them on the Russian one. `redirect` and `permanentRedirect` now resolve the
  locale `setRequestLocale` stored, falling back to `defaultLocale` exactly as
  before when no request locale is known. Verified against live requests on
  Next.js 15 and 16.

- **`next-fluent check` reported "no issues" for translations that were missing.**
  A catalog directory whose name resolved to a locale already claimed by a flat
  file (`messages/en-z/` beside `messages/en-x.ftl`) overwrote the collected
  sources instead of merging into them, so the reference locale held fewer keys
  than the project ships and every other locale was compared against an
  incomplete catalog. Directory catalogs are now merged like flat ones, and the
  result no longer depends on the order the entries sort in.

- **`t.attrs()` reported a misclassified error.** An argument Fluent cannot
  represent was named (`INVALID_ARGUMENT` with `unsupportedArguments`) when it
  came from the call and downgraded to a bare `FORMATTING_ERROR` — losing the
  argument name — when the same value came from `defaultTranslationValues`.
  `t('id.attr')` and `t.attrs('id')` now classify the same message alike.

- **`trustedHosts` could be switched off with a request header.** An
  `x-forwarded-host` naming a configured domain was adopted as the request
  origin, and the allow-list was then checked against that attacker-chosen
  host — so `Host: evil.com`, which is answered with `421` on its own, was
  served (with a redirect to the configured domain) once the header was added.
  A domain-matching forwarded host now also requires the host the request
  actually arrived for to be trusted. Proxies that forward the public host
  without rewriting `Host` are unaffected when no allow-list is configured.
- **`Host: example.com:443` was answered with `421` on an https request.** The
  host header is only adopted when the URL parser reproduces it verbatim, and
  the parser drops the scheme's default port — the one difference that is not a
  different authority. `example.com:80` and `example.com:8443` were accepted
  while the default-port spelling was refused, so the site went dark for
  clients that send the port explicitly. Malformed, userinfo-bearing and
  foreign `Host` values are still rejected.
- **`useRouter().prefetch` did nothing on a single-domain site.** The rule that
  skips a prefetch crossing to another configured domain was applied even with
  no `domains` configured, where it collapsed to "the global prefix mode is not
  `always`" — so in `as-needed` a locale switcher never prefetched `/ru/about`,
  the URL it had just asked for. The rule now applies only when domains are
  configured.
- **A canonicality gate between the two layers.** Every URL navigation
  produces is now asserted to be one the middleware already treats as
  canonical, across prefix modes, `basePath`, per-domain prefix overrides,
  localized slugs, catch-all and dynamic routes.
- **No behaviour changed in this pass either.** The client provider's own
  branches were probed and found correct: a bundle passed as `messages` or
  `fallbackMessages` is used as given, a single `fallbackBundles` entry is
  accepted as readily as an array, and `<FormattedMessage className="…">`
  without a component still renders an element carrying the class — the
  typical `input {...t.attrs('field')} className="x"` call lost nothing.
  Thirteen tests.

- **No behaviour changed in this pass.** The URL layer (`route-engine`,
  `nav-url`), the webpack half of the Next plugin and the agreement between
  generated types and the runtime were probed branch by branch and found
  correct; what they lacked was any test on catch-all routes, percent signs
  that are not escapes, query strings passed as strings, and the webpack
  alias — where a mistake surfaces as a 404 or a server that cannot load
  its request config, not as a red test.

- **`clearCatalogIntegrityWarnings` was removed.** It was exported from an internal
  module, reached no public entry point and was called from nowhere. The
  warn-once set it reset is bounded on its own, so nothing depended on it.

- **`check --usage` could not see a message used behind a symbolic link.** A
  symlinked source file or directory — `app/components → ../../packages/ui` in
  any monorepo — was neither a file nor a directory to `fs.Dirent`, so every call
  site under it was invisible and `check --usage` reported live messages as
  unused. With `--strict-usage` that is a failed build over a message that is in
  active use. Links are now followed, with the real path of every visited
  directory and file remembered: a link reaching its own ancestor terminates, and
  a file behind two links is scanned once instead of twice.
- **`check --usage` ignored `.mts`, `.cts` and `.mdx`.** TypeScript's ESM/CJS
  extensions and MDX pages hold real call sites, so a message used only from one
  of them was reported as dead. The scanner now reads all three and skips
  `.d.mts`/`.d.cts` declarations like it already skipped `.d.ts`.

- **`pseudo --output` could overwrite the catalogs it generated from.** Pointing
  `--output` at the `--input` directory (or file) replaced every real catalog
  with its pseudo-localized version, and when a later catalog failed to parse the
  command exited with an error naming that other file — after the damage. `pseudo`
  now refuses an output that resolves to one of its own sources and names the
  file that would have been destroyed.
- **`pseudo` wrote file by file, so one bad catalog left a half-finished run.**
  All output is now generated in memory and written only once every catalog has
  been read successfully; a failing batch leaves no output directory behind.
- **`configureServerI18n` was undocumented.** It is the call that gives
  `getLocale()` a list of locales to negotiate `Accept-Language` against; without
  it the browser's preference is silently ignored and every request falls back to
  the default. The README now documents it, the two places it must not be called
  from, and the reason.

- **The client size budget measured two entry points out of seven.** The fixture
  the budget bundles imported 17 of the 42 exports the browser root offers, so
  1.67 kB was reachable from an app and counted by nothing — an app that used
  `jsonToFluent`, `matchSupportedLocale` or `LRUCache` shipped more than the
  budget the gate claimed to enforce. `npm run size` now reports two numbers: the
  fixture (what an app using the documented client API downloads) and a *ceiling*
  generated from the package's own exports, verified against esbuild's metafile so
  it cannot drift. A new export is measured the moment it exists.

- **`Intl` refusals are reported everywhere they are swallowed.** `number` and
  `relativeTime` returned a bare value when `Intl` rejected the options — so
  `format.number(1234.5, { style: 'currency' })` printed `1234.5`, which looks like
  a deliberate plain number. The same held for the FTL functions
  `CURRENCY()`/`PERCENT()`, where a bad `currencyDisplay` silently dropped the
  currency formatting entirely. Both now warn once per option set, naming the
  refused options and what was rendered instead. The values themselves are
  unchanged.

- **A JSON catalog no longer loses a message to an empty object.**
  `{ greeting: 'Hi', todo: {} }` produced `greeting = Hi` and dropped `todo`
  without a word, leaving every lookup of it to miss. An empty object is now
  rejected with the same guidance as `null` and arrays. A key written the FTL way —
  `{ login: { '': 'Sign in', '.label': 'Label' } }` — is accepted as the attribute
  it plainly means instead of failing with an error about a message id
  `login..label`.

- **The CI matrix now checks the Next major instead of printing it.** A job whose
  `next@^16` install did not take effect would test Next 15 and stay green. The
  integration harness fails when the resolved major is not the one it was asked
  to verify, and the workflow passes it. Both workflows are now parsed by the test
  suite as well: YAML keeps the last of two identical keys without a word, so a
  repeated `env:` block in a step would have silently removed the browser-test
  switch from that job.

- **The edge bundle has a size limit and counts bytes.** The middleware check
  printed a UTF-16 code-unit count and enforced nothing; it now compares a real
  byte count against 64 kB (measured 40.6 kB), so a dependency that has no place
  in the edge graph fails the build instead of quietly tripling it.

- **`next-fluent check --usage` no longer invents verdicts.** Six call shapes
  were read wrongly, and every one of them produced a *false* finding — the
  `missing` and `unused` kinds that fail the command:
  `<FormattedMessage id="checkout-title" />` was not scanned at all, so a key
  used only through the component was reported as dead (and a non-literal `id`
  vanished silently instead of being listed for review); a block comment after
  the key (`t('key' /* why */)`) made the argument unreadable and the key
  *dynamic*; `createTranslator(bundle, 'checkout')`,
  `createTranslator(bundle, { namespace: 'checkout' })` and
  `createTranslator(bundle, null, 'checkout')` read the namespace from the first
  argument only, so the binding looked global and `t('total')` was reported as
  missing; a namespace that exists but is not a literal
  (`useTranslations(NAMESPACES.checkout)`) was resolved as if the translator were
  global, reporting a key nothing matches as missing instead of unverifiable; a
  concatenation (`t('check-' + suffix)`) was matched greedily into the literal
  key `check-' + suffix` — a key no catalog can hold — and reported as missing
  while the real keys were called unused; `t('key' as const)` and
  `t('key' satisfies Key)` were classified as unverifiable even though the
  compiler erases the assertion and the value is exactly that literal. Optional
  calls (`t?.('key')`, `t?.rich('key')`, `t.rich?.('key')`) are call sites now
  too, instead of being invisible.
- **A route can no longer reach another origin through the characters a URL
  parser removes.** Browsers strip ASCII tab, LF and CR from a URL before
  parsing it, so `href: "/\n/evil.example"` is not a path with a newline in it —
  it is protocol-relative `//evil.example`. The leading separator run was
  collapsed before the browser's own reading of the string was modelled, so in
  the `as-needed` and `never` modes the crafted href reached the DOM unchanged
  and resolved to a different host. `normalizeLeadingSlashes` now removes the
  discarded characters first, which also keeps a `basePath` strip behaving the
  same for the crafted and the clean spelling.
- **A valid `timeZone` is no longer reported as unknown when the *options* were
  the problem.** `Intl.DateTimeFormat` throws for an unusable configuration as a
  whole, and `{ dateStyle: 'short', timeZoneName: 'short' }` — a combination
  ECMA-402 forbids — was reported as "Unknown time zone `UTC`", sending the
  reader after a config value that was correct. The zone is now probed on its
  own: when it is fine, the style is dropped so the value still renders as
  localized text, and the warning names the rule. Errors with no such rescue
  (an out-of-range `hourCycle`, say) are reported as refused instead.
- **An internal path can no longer resolve to another origin.** `resolveLocalizedPathname`
  normalizes Windows backslashes to `/`, but the leading run of separators that
  this creates was only collapsed on the prefix branch. In `localePrefix:
  'as-needed'` for the default locale (and in `'never'`) `href: '/\\evil.example'`
  reached the DOM as `//evil.example` — a protocol-relative link to another
  host — and the same happened after a `basePath` strip. The run is now collapsed
  before locale matching, so every mode produces an internal path.
- **A URL object's `port` is validated.** `absoluteUrlFromObject` interpolated the
  port verbatim, so `{ hostname: 'example.com', port: '@evil.com' }` produced
  `https://example.com:@evil.com/a`, which the URL parser reads as userinfo plus
  the host `evil.com`: the link pointed at another origin. Non-numeric ports now
  throw instead of building a different authority.
- **An unknown `timeZone` no longer prints ISO strings.** A typo in
  `requestConfig.timeZone` (or in per-call options) made `Intl.DateTimeFormat`
  throw, and `dateTime()` silently fell back to `date.toISOString()`. The
  formatter now reports the zone once and retries without it, so the output stays
  localized; the fallback formatter is cached, so a misconfiguration costs
  nothing per render.
- **A byte-order mark no longer costs the first catalog entry.** Neither Fluent
  parser treats U+FEFF as whitespace: a catalog saved with a BOM silently lost
  its first message, in the runtime and in `typegen`/`check`/`pseudo` (and a JSON
  catalog failed with a bare "Unexpected token"). The mark is stripped in the
  shared funnel (`createFluentBundle`, `getOrCreateResource`, `parseFtl`,
  `readCatalog`); both spellings now share one cache entry.
- **Entries the runtime parser drops are reported with their ids.** A message
  with a syntax error disappears from `FluentResource` without a trace, so
  `t('that.key')` reported MISSING_MESSAGE for a key the catalog defines. The
  server runtime now names the lost entries once per catalog and points at
  `next-fluent check`; the scan lives in the server-only
  `src/catalog-integrity.ts`, so it costs the client bundle nothing.
- **FluentType-shaped values from another package copy work.** A `FluentNumber`
  from a second copy of `@fluent/bundle` (or any application value object) was
  passed to Fluent as a foreign object and failed with "Variable type not
  supported"; plain data objects like `{ value: 1 }` also slipped through that
  check and produced a formatting error instead of a clear `INVALID_ARGUMENT`
  naming the argument. Such values are now unwrapped to the primitive the local
  copy formats, and plain objects are reported as invalid arguments.
- **`getRequestConfigSnapshot(locale)` no longer replaces the request locale.**
  The snapshot wrote its locale into the request store, so a later `getLocale()`
  in the same render returned the snapshot's locale instead of the request's.
  `timeZone`/`now` still come from the snapshot, which is what the synchronous
  `getNow()`/`getTimeZone()` helpers read.
- **Cyclic `Intl` options no longer overflow the stack.** The formatter cache key
  serialized options recursively, so an object graph with a cycle crashed the
  render with `RangeError: Maximum call stack size exceeded`. The serializer now
  tracks the current path.
- **A domain configured as `example.com.` is matched.** The middleware compared
  the normalized request host against the raw configured spelling, so an
  absolute (dotted) domain silently stopped applying and global rules were used
  instead.

- **Generated types follow the runtime's key resolution.** When a message is
  named like another message's dotted attribute (`greeting-formal` next to
  `greeting` with `.formal`), `t('greeting.formal')` formats the message — the
  dashed id is resolved first — but `typegen` declared the attribute's
  arguments, so the type check pointed callers at the wrong variables and the
  call formatted to the key. The key now carries the winner's arguments and the
  generated file names the shadowed attribute and its `t.attrs()` path.
- **`trustedHosts` wildcards list subdomains only.** `*.example.org` no longer
  accepts the apex: an allow-list that quietly admits a host the operator did
  not write down is the wrong default for a control whose job is rejecting
  foreign `Host` values. Add `example.org` next to the wildcard when the apex is
  served too — the README example already does.
- **A forged `x-forwarded-host: localhost:3000` no longer rewrites the origin.**
  The loopback exception is for local development proxies, so it now requires
  the connection itself to come from loopback; a public request that merely
  claims the header no longer makes redirects and alternate links point at
  `localhost`.
- **`next dev` warns about an unverified `Host` for alternate links too.** The
  one-time warning used to fire only when a redirect was built, although the
  `Link` header takes its origin from the same header. It now covers both.
- **`localeDetection: false` stops writing the locale cookie.** Nothing read it
  back, so the default `Set-Cookie` on the first response of every visitor only
  made documents uncacheable. An explicit `localeCookie` config remains an
  opt-in (e.g. to keep `getLocale()` working on routes the matcher excludes).
- **`pickMessages` keeps the messages a namespace interpolates, not just its
  terms.** `checkout-title = Buy { common-greeting }` produced a pruned catalog
  without `common-greeting`: the client bundle then rendered `checkout-title`
  itself and reported `FORMATTING_ERROR: Unknown message`. References are now
  followed transitively (`{ -term }` and `{ message }`, from messages and from
  kept terms), in source order, and each entry is emitted once even when it is
  referenced several times or by itself.
- **Unparsable catalog entries are no longer dropped in silence.** The FTL
  parser does not throw on a broken message — it puts the text into a `Junk`
  node — and the serializer drops junk by default, so `check` reported the
  problem while `typegen`, `pseudo` and `pickMessages` quietly emitted an
  artifact without the message. `typegen` and `pseudo` now fail with the first
  line of every unreadable entry, and `pickMessages` does so when the entry
  belongs to the requested namespace (junk of other namespaces is pruned by
  design).
- **A JSON catalog cannot declare one message id twice.** `{ "nav-home": … }`
  and `{ "nav": { "home": … } }` both convert to `nav-home`; the second
  definition silently replaced the first at runtime and the key disappeared from
  generated types. Conversion now reports both JSON paths and refuses the
  catalog.
- **Literal braces have an escape hatch in JSON catalogs.** `{count}` stays an
  interpolation (ICU/next-intl compatibility), but `has {braces}` used to become
  `$braces` and render as the key. `\{` and `\}` now mean literal braces in
  every JSON value.
- **`Accept-Language: en;q=0,*` no longer negotiates English.** RFC 9110 §12.5.4
  defines `q=0` as "not acceptable"; the wildcard branch ignored it and could
  select a locale the client explicitly refused. A `q=0` entry now excludes that
  locale from the wildcard, whether it appears before or after the `*`.
- **The usage analyzer reports deep nesting and keeps line numbers aligned.**
  `indexCatalog` parsed with the raw parser, so a deeply nested catalog crashed
  with "Maximum call stack size exceeded" while every other consumer reported an
  actionable error; and a `\`+newline line continuation inside a template
  literal swallowed the newline, shifting every later diagnostic in that file by
  one line.
- **The catalog watcher reports an unwatchable directory.** `fs.watch` on a
  missing path throws on Linux/Node 22 but returns a silent, never-firing
  watcher on Node 24 and Windows — so `next dev` could stop regenerating types
  without a word, and an asynchronous watcher error crashed the process because
  nothing listened for it. `watchCatalogs` now stats the directory up front and
  reports through `onError`, and the watcher has an `'error'` handler.
- **One redirect instead of two when the locale is detected.** A visitor with
  `Accept-Language: ru` asking for a shared slug (`/about-us`) was sent to
  `/ru/about-us` and only then to the canonical `/ru/o-nas`. Detection and slug
  canonicalization now happen in the same hop.
- **Detection-derived responses carry `Vary: Accept-Language, Cookie`.** The
  target of a prefix-less request depends on the cookie and the header, and a
  shared cache that ignored them could replay one visitor's language to the
  next. Prefixed URLs are unaffected and stay cacheable.
- **`Secure` on the locale cookie in production.** The default cookie options
  are now `{ path: '/', maxAge: 31536000, sameSite: 'lax', secure: NODE_ENV ===
  'production' }` and remain overridable through `localeCookie`.
- **`next dev` warns when `trustedHosts` is missing.** Redirect targets are
  built from the request's `Host` header in that case; the warning fires once on
  the first redirect and never in production.
- **Catalog file names are locales again, not namespace labels.**
  `messages/en-app.json` used to become a locale called `en-app` — it was
  compared against the real locales, and because it sorted first it was even
  elected as the reference. The locale is now the longest valid tag prefix of
  the name (`en-app` → `en`, `pt_BR.ftl` → `pt-BR`), so a namespaced catalog
  joins its locale, and `check` compares `en` with `ru`.
- **URL objects keep the origin they were given.** `{ href: '/docs' }` used to
  resolve to `/`, and `{ protocol, host/hostname }` was silently rewritten to the
  current origin. A relative `href` is now a path shorthand, an absolute URL
  object is honored, and an unsupported protocol (`javascript:`) or a host
  carrying path characters is rejected instead of leaking.
- **Bundles built with custom Fluent functions are cached per functions
  object.** A module-level functions table (or the stable identity
  `FluentProvider` now keeps) no longer re-parses the catalog on every render or
  request; `clearBundleCache()` still invalidates them.
- **Alternate links no longer repeat route parameters in the query.**
  `/ru/dokumenty/7?id=7` advertised `?id=7` on every variant; parameters consumed
  by the pathname are dropped, exactly like `resolveLocalizedPathname` does
  for hrefs.

- **`t.has()` answers whether the key is renderable.** A Fluent message may
  define attributes only (`id =` with `.attr = …` and no value); `t()` cannot
  format it, but `has()` used to report `true`, so `<FormattedMessage fallback>`
  rendered the raw key instead of the fallback. `has()` now matches what `t()`
  can resolve — `true` for messages with a value and for attribute paths,
  `false` for value-less ids and missing keys. The usage analyzer already
  treats `t.has()` probes as legitimate references.
- **The middleware rewrite signal is no longer forgeable.** The second pass
  Next.js performs after `NextResponse.rewrite()` is recognized by
  `x-next-fluent-rewrite` **plus** a random per-process token, so a request that
  merely guesses the pathname (`GET /en/about` with
  `x-next-fluent-rewrite: /en/about`) can no longer pin the internal alias as a
  non-canonical duplicate — it canonicalizes to `/about-us` again under both
  Next 15 and Next 16. Loop prevention is unchanged: the genuine second pass
  still carries the signal, and the `sec-fetch-dest` fast path still covers the
  router fetches Next 16 performs for client-side navigations. The internal
  headers never reach the application.

- **Deeply immutable routing definitions.** `defineRouting()` copies and freezes
  supported nested settings instead of sharing mutable prefix maps, pathnames,
  domain entries, cookie options and trusted hosts with the caller. The copied
  values are validated before returning; caller-owned data stays mutable.
  Return types are deeply readonly without losing locale/route inference.
  Input mutations can no longer desynchronize navigation and middleware.

- **Implicit locale-prefix conflicts fail at configuration time.** Validation
  now checks the effective prefix map, including `/{locale}` defaults, instead
  of only explicit overrides. Domain checks use the global locale spelling
  (including aliases such as `pt_br` → `pt-BR`); separate hosts can reuse a prefix.
- **Deterministic route specificity.** Static segments outrank single dynamic
  segments, then required and optional catch-alls; earlier segments take
  precedence over the total static-segment count. Localized templates are ranked
  separately from internal fallbacks. Explicit parameterized template hrefs
  retain their identity. Regression tests cover all 120 orders of five
  overlapping routes, plus middleware/hreflang and Next 15/16 browser navigation.

- **Prefix-table cache no longer retains temporary navigation configs.** Both
  cache levels now use weak keys, so a long-lived locales array cannot keep all
  previously normalized prefix maps alive. A GC regression exercises this
  lifetime directly while verifying live cache entries still work.
- **Custom-prefix normalization avoids repeated full-map scans.** Each custom
  key is resolved once per normalization instead of once per configured locale;
  alias lookup, first-match precedence and fallback prefixes remain unchanged.

- **Custom-prefix rewrites now use real locale segments.** Public `/lang/ru`
  prefixes rewrite to `/ru` for `app/[locale]`, even for roots and untranslated
  paths. `usePathname` also recognizes the internal locale segment after a
  rewrite; router fetches settle without redirect loops.
- **Real NextRequest and reverse-proxy routing.** Preserve `nextUrl.basePath`
  when Next has already stripped it from `pathname`. Internal rewrites stay on
  Next's original request origin instead of becoming external proxy requests
  to the public host.
- **Absolute domain links persist explicit locale switches.** Links/router
  methods targeting configured multi-locale domains now carry the temporary
  switch prefix when needed. Old locale cookies no longer undo a switch to a
  prefix-less default or a shared path in `never` mode.

- **Alternate links in `never` mode.** Distinct domain/localized-path URLs now
  produce hreflang links instead of being suppressed unconditionally. Ambiguous
  URLs are excluded, and single-locale domains still advertise other configured
  domains. Each destination's prefix strategy is respected.
- **Domain matching behind non-standard ports.** Replacing a request or redirect
  host now explicitly replaces the port too: a port-less host no longer inherits
  `:3000` (or another old port) from the original WHATWG URL. Explicit destination
  ports are retained, including with trusted forwarded hosts.

- **Client-side navigation no longer loops forever on Next.js 16.** Next 16 hands
  a middleware rewrite to the client router as a redirect, where 15 kept it
  transparent. The rewrite target is the *internal* route (`/en/about` for the
  public `/about-us`), so the router requested it and was canonicalized straight
  back — an endless `307` loop for every page with a localized slug, in every
  prefix mode. The internal target is now recognized as a fixed point. Scoped to
  the router's own fetches via `sec-fetch-dest` (Next strips the `RSC` header
  before middleware runs), so a typed-in `/en/about` is still a document
  navigation and still canonicalizes — the internal path never becomes a public
  duplicate.
- **The same loop also survived in `never` mode**, on a path no probe had
  walked: stripping the prefix from the internal target `/en/about` yields
  `/about`, which is not the canonical slug either (`/about-us` is), so the
  router cycled `/en/about → /about → /about-us → /en/about`. Live `curl` traces
  could not see it — curl does not follow `x-middleware-rewrite` — only a
  simulation of Next 16's rewrite-as-redirect did. All three prefix modes are now
  covered by tests that model that behaviour (V3-23/V3-24) plus a negative
  control confirming they fail when the guard is removed.
- **A client-side locale switch now sticks.** Restricting `Set-Cookie` to
  document requests also suppressed it on locale-changing *redirects*, so a
  `<Link locale="en">` navigation redirected without persisting the choice and
  the next prefix-less URL resolved straight back to the old cookie. Redirects
  are now exempt from that guard — persisting the locale is the point of the
  redirect, and a cookie there does not make the target page uncacheable.
  Successful non-document responses still write no cookie.
- **Locale resolution no longer re-canonicalizes the configured locales on
  every request.** `Intl.getCanonicalLocales` ran once per configured locale per
  candidate, so matching the last of 184 locales cost ~113 us against ~29 us for
  the first, and a 200-locale site spent ~3.5 ms per request in the middleware.
  Results are memoized in a bounded map (500 entries, then cleared), including
  negative ones, which also makes repeated garbage in a cookie cheap rather than
  expensive. Matching is now ~14 us regardless of position; the 200-locale
  request dropped to ~2.2 ms, of which ~1.4 ms is building the 200-entry
  hreflang header itself.
- **`matchLocalePrefix` rebuilt and re-sorted the prefix table on every call.**
  The table depends only on the locale list and the prefix config, yet it was
  allocated and sorted per call — several times per request. It is now memoized
  in a `WeakMap` keyed by the identity of both, so it dies with the config. To
  keep that safe, `defineRouting` snapshots and freezes its `locales`, making
  the `readonly` in its type true at runtime.
- **A localized slug no longer loses its own locale.** With `pathnames`, a slug
  belongs to exactly one locale, but the middleware resolved the locale only
  from the prefix, the cookie and `Accept-Language` — never from the URL. So in
  `never` mode (no prefixes) a first visit to `/o-nas` with no cookie resolved
  to the default locale and was redirected to `/about-us`: a shared link to the
  Russian page landed on the English one. A slug owned by exactly one
  *non-default* locale now identifies that locale. The cookie still wins, since
  it records an explicit choice, and the default locale's slug is deliberately
  excluded because it is the generic form an ordinary visit lands on — letting
  it win would pin an `Accept-Language: ru` visitor to English.
- **A `bigint` argument was silently rounded.** It was converted with
  `Number(v)`, so a 64-bit id such as `9007199254740993n` rendered as
  `9,007,199,254,740,992` — the last digit wrong — and anything past the double
  range rendered as `∞`. Bigints now keep their exact digits (`NUMBER()` formats
  them exactly too), and only fall back to the raw digits when the value is
  beyond what `Intl` can represent at all.
- **`FluentNumber` and `FluentDateTime` passed by the caller were rejected.**
  The argument check looked for a `type` property, but `FluentType` instances
  carry `value` and `valueOf`, so every one of them was reported as
  `INVALID_ARGUMENT` and the message fell back to its key. Detection is now
  `instanceof FluentType`, with a shape check as a fallback for projects that
  end up with two copies of `@fluent/bundle`.
- **The request-scoped bundle cache key omitted the requested locale.** The
  slot was keyed by the effective locale, while the messages are loaded for the
  requested one. A request config that normalizes several requested locales onto
  one effective locale (for example `en-GB` and `en` both resolving to `en`)
  could therefore serve the first locale's messages to the others within a
  single request. The key now carries both. This was found by inspection and is
  not covered by a test: it needs a live React request scope, which the unit
  harness does not provide, and the fix only narrows a cache key.
- **`assertSafeHref()` could be bypassed with control characters.** Browsers
  remove ASCII tab, LF and CR anywhere in a URL, and strip C0 controls at the
  edges, before they resolve the scheme — so `java\tscript:alert(1)` executes
  while the raw-string check saw an innocuous path. The guard now tests the URL
  the browser will see. It is exported for validating untrusted hrefs; `Link`
  and `getPathname` were not themselves exploitable, because an unrecognized
  scheme was turned into a relative path, but such an href is now rejected
  outright. The reported href is escaped, so a rejected value cannot rewrite its
  own error line.
- **A broken JSON catalog did not say which file was broken.** `JSON.parse`
  surfaced as a bare `Unexpected end of JSON input`, with no path — in a project
  with a catalog per locale that is not actionable. The error now names the
  file, and covers `jsonToFluent` failures such as excessive nesting too.
- **A symlinked catalog was silently dropped.** `readdirSync(withFileTypes)`
  reports a symlink as neither file nor directory, so a linked `en.ftl` was
  skipped without a word and its messages simply went missing. Symlinks are now
  classified by `stat`, and are only ever treated as files, so a directory
  symlink cannot create a recursion cycle.
- **`t.plain()` leaked bidi isolation marks into HTML attributes.** The marks
  Fluent puts around every placeable are invisible, and `t.plain()` is meant for
  `aria-label`, `title`, `alt` and `<meta>` content. They were only removed when
  the message also contained markup, so the common markup-free case passed them
  straight through. They are now stripped on every path, matching `t.attrs()`.
- **An unknown named format warned on every call.** The documentation promised
  the warning was reported once, but a list render of a thousand rows logged it a
  thousand times. Each unknown name is now reported once per process, bounded.
- **`LRUCache.get()` did not refresh recency for an entry holding `undefined`.**
  No current caller stores `undefined`, but the entry silently stopped being
  treated as recently used and was evicted early.
- **Localized pathnames are now canonicalized.** With `pathnames` configured,
  `/ru/about` and `/ru/o-nas` both served the same page, and a slug belonging to
  another locale (`/en/o-nas`) was served under the wrong locale. Requests are
  now redirected (307) to the slug the resolved locale actually defines, so
  there is exactly one URL per page in every `localePrefix` mode. The redirect
  is skipped on the middleware's own rewrite pass, so it cannot loop.
- **Usage analysis resolved a variable to the wrong namespace when one file
  bound it twice.** Two components in the same file using
  `const t = useTranslations(...)` with different namespaces made the earlier
  call resolve against the later namespace, reporting a *missing key* for code
  that is correct. Bindings are now tracked in source order and resolved by the
  nearest preceding one; a call preceding all of them, where the namespace
  genuinely cannot be determined, is reported as `dynamic` (advisory) instead of
  `missing` (a build failure).
- **Usage analysis no longer reports phantom findings.** A commented-out or
  stringified `t('key')` counted as a real call site (hiding dead keys), and a
  translator received through props produced a *missing-key failure* for a
  namespace the analyzer cannot know — a false positive that fails CI. Call
  sites are now found in a masked copy of the source (comments, strings, regex
  and template literals blanked, `${…}` interpolations kept), a call that cannot
  be attributed to a binding in the file is matched against every namespace and
  reported as unverifiable rather than missing, and an unrelated callable named
  `t` is ignored entirely.
- **Usage analysis was quadratic.** Line numbers were counted from the start of
  the file for every call site: 20 000 call sites took ~7.8 s, now ~0.1 s.
- **Deep nesting no longer surfaces as a bare stack overflow.** `@fluent/syntax`
  recurses per nesting level, so a message with a few thousand nested placeables
  made `check`, `typegen` and `pseudo` die with "Maximum call stack size
  exceeded". `parseFtl()` converts that into `The catalog is nested too deeply
  for the FTL parser. Flatten the message or split it into several.` (the
  original error is kept as `cause`), and `jsonToFluent` rejects JSON nested
  deeper than 32 levels with the same clarity.
- **A CLI flag without its value** (`next-fluent check --input`) reported
  `Unknown option "--input"`. It now says `"--input" requires a value.`
- `checkCatalogs` failures in the CLI are reported as `Error: <message>` instead
  of a raw stack trace.

- **A client catalog that Fluent cannot fully read is now named in development.**
  `@fluent/bundle` drops an unreadable message without an error, so a catalog a
  client component passes to `FluentProvider` (FTL text, FTL sources or a JSON
  payload) rendered that key as its own id with nothing to explain why. The
  provider now scans the catalog like the server runtime does and reports the
  lost ids once; the scan is behind `process.env.NODE_ENV` and therefore absent
  from a production bundle (verified by the size budget, which measures the same
  fixture as a development build and fails if the two collapse to one size).

- **The release dry run broke the Next integration harness.** npm hands its own
  configuration to scripts as `npm_config_*`, so `npm publish --dry-run` set
  `npm_config_dry_run=true` for everything it ran — including the harness's
  nested `npm install` for Next 16, which then reported "added 54 packages"
  while writing nothing, and the run died later on a bare `ENOENT` for
  `node_modules/next/package.json`. The harnesses now build their child
  environments through `scripts/npm-env.mjs`, which drops that namespace and
  keeps everything else; the manual dispatch of the Publish workflow (dry run by
  default) completes end to end again.

### Security

- **Open redirect closed.** With `localePrefix: 'never'` (and `'as-needed'` for
  the default locale), a request such as `/ru//evil.example/x` used to produce
  `307 Location: http://evil.example/x`: stripping the prefix left a
  protocol-relative path, and `new URL('//host', origin)` resolves it to another
  origin. `\` behaves as `/` for special schemes, so `/ru/\evil.example/x` worked
  too. Paths derived from the request now collapse a leading run of `/` and `\`,
  and every redirect/rewrite target is asserted to stay on the request origin.
- **`localePrefix.prefixes` rejects traversal segments** (`/..`, `/../evil`,
  `/./en`) at configuration time instead of emitting `Location` headers the
  browser would resolve outside the intended tree.
- **A catalog named `__proto__.ftl` no longer crashes `next-fluent check`**
  (`TypeError: catalogs[locale].push is not a function`); locale maps are now
  null-prototype, so the locale is reported like any other.

### Fixed

- **JSON catalog values containing a carriage return no longer destroy the
  message.** Fluent has no escape for CR (`\u{…}` is not part of the format) and
  a raw CR inside a string literal makes the runtime parser drop the entry
  entirely, so `{"e": "value\r\nmore"}` silently lost `e`. Line breaks are
  normalized to LF and the value becomes a valid multi-line pattern.
- **`next build` no longer hangs when `typegen` is enabled in the plugin.** A
  recursive `fs.watch` keeps the event loop alive even after `unref()` on Linux;
  the plugin now skips watching in production and otherwise polls on an unref'd
  timer.
- The CLI reports catalog and typegen failures as `Error: <message>` instead of a
  raw stack trace.
- `scripts/size-budget.mjs` and `scripts/check-edge-runtime.mjs` resolve the repo
  root with `fileURLToPath`, so they work on Windows (a drive letter made
  `new URL('..', import.meta.url).pathname` produce `/C:/…`).
- `setRequestLocale()` called outside a React request scope now throws in
  development (and warns in production) instead of silently discarding the
  locale — the failure mode was a page prerendered in the default language.
- `t.attrs()` treats a message without attributes as a miss, so a fallback
  bundle that does define them is still consulted.
- Pseudo-localization no longer breaks on nested placeables
  (`{ $count -> [one] { NUMBER($count) } }`): the tokenizer tracks brace depth
  and Fluent string literals instead of matching to the first `}`.
- The CLI no longer falls through into the `pseudo` branch when `typegen --watch`
  keeps the process alive.

- Add portable Fluent UNIT and NUMBER unit aliases, exact scale, localized widths and signs, and catalog admission for display-only unit calls.

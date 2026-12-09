# Индекс аудитов

Сто двадцать четыре прохода независимого инженерного аудита. Документы находятся в каталоге `docs/audits/`; этот файл — только навигация и статус, чтобы не перечитывать
историю целиком.

| Проход | Документ | Дата | Объём | Статус |
| --- | --- | --- | --- | --- |
| V124-01–V124-03 | [`ENGINEERING_AUDIT_V124.md`](audits/ENGINEERING_AUDIT_V124.md) | 09.12.2026 | Validate raw namespace strings and server locale lists; align emitted module rewriting with build graph | Source and regression tests committed; generated-dist sync and CI verification pending |
| V123-01–V123-04 | [`ENGINEERING_AUDIT_V123.md`](audits/ENGINEERING_AUDIT_V123.md) | 09.12.2026 | Validate explicit global locale arguments, fallback and global locale arrays, and namespace loader boundaries | Source and regression tests committed; generated-dist sync and CI verification pending |
| V122-01–V122-12 | [`ENGINEERING_AUDIT_V122.md`](audits/ENGINEERING_AUDIT_V122.md) | 08.12.2026 | Close async request-boundary mutation gaps, isolate instance catalog snapshots, and repair the V121 integration/CI contract | Source and regression tests committed; generated-dist sync automation added; CI verification pending |
| V121-01–V121-04 | [`ENGINEERING_AUDIT_V121.md`](audits/ENGINEERING_AUDIT_V121.md) | 08.12.2026 | Isolate request-config catalogs, Intl formats and custom Fluent function tables from loader/consumer mutation | Source and regression tests committed; generated dist and full CI pending |
| V120-01–V120-03 | [`ENGINEERING_AUDIT_V120.md`](audits/ENGINEERING_AUDIT_V120.md) | 08.12.2026 | Preserve explicit request locales across concurrent detection and snapshot mutable translation inputs before async loading | Source and regression tests committed; generated dist and full CI pending |
| V119-01–V119-02 | [`ENGINEERING_AUDIT_V119.md`](audits/ENGINEERING_AUDIT_V119.md) | 08.12.2026 | Enforce configured locale boundaries on instance fallback loads and reject blocking special catalog files | Source and regression tests committed; generated dist synchronization and CI verification pending |
| V118-01–V118-02 | [`ENGINEERING_AUDIT_V118.md`](audits/ENGINEERING_AUDIT_V118.md) | 08.12.2026 | Flush large piped CLI reports and distinguish the main branch from a same-named tag during manual publication | Fixes and regression tests committed; local tests not run per owner; CI verification pending |
| V117-01–V117-03 | [`ENGINEERING_AUDIT_V117.md`](audits/ENGINEERING_AUDIT_V117.md) | 08.12.2026 | Enforce the createI18n configured locale allow-list for explicit API calls and canonicalize aliases before loaders and formatters run | All 8 matrix jobs passed lint, tests and coverage in #48134419471; dist synced from artifact #16200582777 in 0b7af; post-sync CI pending |
| V116-01–V116-04 | [`ENGINEERING_AUDIT_V116.md`](audits/ENGINEERING_AUDIT_V116.md) | 08.12.2026 | Add a root-confined catalog reader for untrusted path components and symlink targets; document and consumer-test the safe loading path | All 8 matrix jobs passed lint, tests and coverage in #48134419471; dist synced from artifact #16200582777 in 0b7af; post-sync CI pending |
| V115-01–V115-05 | [`ENGINEERING_AUDIT_V115.md`](audits/ENGINEERING_AUDIT_V115.md) | 08.12.2026 | Validate createI18n message loading, align namespace pruning with translator IDs and effective FTL overrides, and snapshot async locale options | All 8 test/coverage steps passed in run #48126079723 (935/935 tests on Ubuntu Node 24 / Next 15); generated dist synced from artifact #16197017625 in 4aa0d1d; post-sync CI rerun pending |
| V114-01 | [`ENGINEERING_AUDIT_V114.md`](audits/ENGINEERING_AUDIT_V114.md) | 08.12.2026 | Snapshot mutable namespace arrays before asynchronous provider loading and pruning | All 8 CI jobs passed in run #48112911728; 929/929 tests on Ubuntu; dist sync verified |
| V113-01 | [`ENGINEERING_AUDIT_V113.md`](audits/ENGINEERING_AUDIT_V113.md) | 08.12.2026 | Fail closed on malformed transitive namespace dependencies during catalog pruning | All 8 CI jobs passed in run #48112911728; 929/929 tests on Ubuntu; dist sync verified |
| V112-01 | [`ENGINEERING_AUDIT_V112.md`](audits/ENGINEERING_AUDIT_V112.md) | 08.12.2026 | Namespace-aware message loading and lean RSC payloads | All 8 CI jobs passed in run #48105788825; generated dist sync verified |
| V111-01 | [`ENGINEERING_AUDIT_V111.md`](audits/ENGINEERING_AUDIT_V111.md) | 08.12.2026 | Guard server/edge subpaths from Client Components without breaking direct Node imports | Browser-conditional guard modules for `/server`, `/server-provider`, `/factory`, `/middleware`; negative Next integration coverage expanded; CI pending |
| V110-01 | [`ENGINEERING_AUDIT_V110.md`](audits/ENGINEERING_AUDIT_V110.md) | 08.12.2026 | Enforce server-only boundaries on `/server` and `/server-provider` exports | Initial direct-source marker approach superseded by browser-conditional guards in V111 to preserve Node imports |
| V109-01 | [`ENGINEERING_AUDIT_V109.md`](audits/ENGINEERING_AUDIT_V109.md) | 08.12.2026 | Include side-effect, dynamic and CommonJS imports in the plugin's CommonJS dependency graph and output validation | Source and regression tests committed; local tests not run per owner; CI pending |
| V108-01 | [`ENGINEERING_AUDIT_V108.md`](audits/ENGINEERING_AUDIT_V108.md) | 08.12.2026 | Rename npm package and all consumer-facing imports to `@rustokrs/next-fluent` | Source, analyzer, size budget, regression fixtures, metadata, docs, consumer tests, release guard and CI-generated dist updated; fresh CI matrix and npm scope/Trusted Publishing setup pending |
| V107-01 | [`ENGINEERING_AUDIT_V107.md`](audits/ENGINEERING_AUDIT_V107.md) | 08.12.2026 | Record existing npm package-name collision as a release blocker; preserve name until owner chooses | External registry identity checked; no rename or publish without owner decision |
| V106-01 | [`ENGINEERING_AUDIT_V106.md`](audits/ENGINEERING_AUDIT_V106.md) | 08.12.2026 | Require GitHub release tags to point to commits reachable from main | Source, workflow and regression test committed; CI pending; local tests not run per owner |
| V105-01 | [`ENGINEERING_AUDIT_V105.md`](audits/ENGINEERING_AUDIT_V105.md) | 08.12.2026 | Enforce the Server/Client boundary for explicit server subpaths | Next 16 CI exposed both subpaths as client-importable; V110 adds server-only markers; fresh CI verification pending |
| V104-01 | [`ENGINEERING_AUDIT_V104.md`](audits/ENGINEERING_AUDIT_V104.md) | 08.12.2026 | Preserve null/empty fallback placeholders while validating caller-owned fallback arrays | Fix committed; CI rerun and dist sync pending |
| V103-01 | [`ENGINEERING_AUDIT_V103.md`](audits/ENGINEERING_AUDIT_V103.md) | 08.12.2026 | Report inaccessible catalog symlink targets instead of silently omitting catalog input | Source, regression test and docs committed; local tests not run per owner; CI/dist sync pending |
| V102-01 | [`ENGINEERING_AUDIT_V102.md`](audits/ENGINEERING_AUDIT_V102.md) | 08.12.2026 | Fail closed on incomplete source scans to protect usage reports from false unused-key findings | Source, regression test and docs committed; local tests not run per owner; CI/dist sync pending |
| V101-01 | [`ENGINEERING_AUDIT_V101.md`](audits/ENGINEERING_AUDIT_V101.md) | 08.12.2026 | Require Fluent `.ftl` output for single-file pseudo-localization | Source, regression test and docs committed; local tests not run per owner; CI pending |
| V100-01 | [`ENGINEERING_AUDIT_V100.md`](audits/ENGINEERING_AUDIT_V100.md) | 08.12.2026 | Validate explicit locales before invoking application request-config loaders | Source and regression test committed; local tests not run per owner; CI/dist sync pending |
| V99-01 | [`ENGINEERING_AUDIT_V99.md`](audits/ENGINEERING_AUDIT_V99.md) | 08.12.2026 | Snapshot and validate caller-owned `forLocale` fallback locale arrays before async config loading | Source and regression tests committed; CI pending; generated dist must be rebuilt from source |
| V98-01 | [`ENGINEERING_AUDIT_V98.md`](audits/ENGINEERING_AUDIT_V98.md) | 08.12.2026 | Enforce non-empty getLocale allow-lists and snapshot caller-owned options before request awaits | Source, unit and live Next.js regression cases committed; CI pending |
| V97-01 | [`ENGINEERING_AUDIT_V97.md`](audits/ENGINEERING_AUDIT_V97.md) | 08.12.2026 | Prevent formatter cache aliasing when Intl reads inherited option properties | Source and regression test committed; CI pending; generated dist to be rebuilt from source |
| V96-01 | [`ENGINEERING_AUDIT_V96.md`](audits/ENGINEERING_AUDIT_V96.md) | 08.12.2026 | Apply directional language-range matching to Accept-Language q=0 exclusions | All eight Node 22/24 × Next 15/16 × Linux/Windows matrix cells passed on main commit `2bedcb3`; dist synchronized; no npm publication |
| V95-01 | [`ENGINEERING_AUDIT_V95.md`](audits/ENGINEERING_AUDIT_V95.md) | 08.12.2026 | Verify public declarations with the documented TypeScript 5.1 floor | Consumer contract installs and checks TS 5.1.6 in three resolution modes |
| V94-01 | [`ENGINEERING_AUDIT_V94.md`](audits/ENGINEERING_AUDIT_V94.md) | 08.12.2026 | Verify root browser and react-server conditional export/type contracts against the packed tarball | Consumer contract extended; CI pending |
| V93-01 | [`ENGINEERING_AUDIT_V93.md`](audits/ENGINEERING_AUDIT_V93.md) | 08.12.2026 | Install the explicit Next.js major in every CI matrix cell | Matrix install made independent of the default devDependency |
| V92-01 | [`ENGINEERING_AUDIT_V92.md`](audits/ENGINEERING_AUDIT_V92.md) | 08.12.2026 | Validate release tag/package version and require main for manual publishing | Guard and regression tests committed; CI pending |
| V91-01 | [`ENGINEERING_AUDIT_V91.md`](audits/ENGINEERING_AUDIT_V91.md) | 08.12.2026 | Isolate request-store side channels by the resolved request-config locale | Source and real Next request regression committed; CI pending |
| V90-01 | [`ENGINEERING_AUDIT_V90.md`](audits/ENGINEERING_AUDIT_V90.md) | 08.12.2026 | Move all workflow actions to Node 24, immutable SHAs; pin npm in security audit | Workflow updates committed; CI pending |
| V89-01 | [`ENGINEERING_AUDIT_V89.md`](audits/ENGINEERING_AUDIT_V89.md) | 08.12.2026 | Align release npm version with CI and avoid shared release cache | Workflow updated; live publication not verified |
| V88-01 | [`ENGINEERING_AUDIT_V88.md`](audits/ENGINEERING_AUDIT_V88.md) | 08.12.2026 | Exercise the actual npm tarball and consumer ESM resolution | Consumer contract updated; CI pending |
| V87-01 | [`ENGINEERING_AUDIT_V87.md`](audits/ENGINEERING_AUDIT_V87.md) | 08.12.2026 | Restore reserved query-key semantics for empty optional catch-all parameters | Reverted incompatible V82 behavior and its test; original consumed-name contract restored |
| V86-01 | [`ENGINEERING_AUDIT_V86.md`](audits/ENGINEERING_AUDIT_V86.md) | 08.12.2026 | Detect explicit route templates despite trailing or repeated separators | Source and regression cases committed; CI pending |
| V85-01 | [`ENGINEERING_AUDIT_V85.md`](audits/ENGINEERING_AUDIT_V85.md) | 08.12.2026 | Require explicit values for internal and localized route-template parameters | Source and regression tests committed; CI pending |
| V84-01 | [`ENGINEERING_AUDIT_V84.md`](audits/ENGINEERING_AUDIT_V84.md) | 08.12.2026 | Preserve consumed-name ordering and duplicate entries | Duplicate ordering restored in V84; empty optional catch-all reservation restored in V87 |
| V83-01 | [`ENGINEERING_AUDIT_V83.md`](audits/ENGINEERING_AUDIT_V83.md) | 08.12.2026 | Reject backslash route-parameter values before percent encoding | Source and two regression assertions committed; CI pending |
| V82-01 | [`ENGINEERING_AUDIT_V82.md`](audits/ENGINEERING_AUDIT_V82.md) | 08.12.2026 | Review optional catch-all query-key semantics against the established consumed-name contract | Proposed behavior rejected by CI; original contract retained in V87 |
| V81-01 | [`ENGINEERING_AUDIT_V81.md`](audits/ENGINEERING_AUDIT_V81.md) | 08.12.2026 | Rebase client bundle ceilings after V42/V58 routing and URL-safety correctness work; retain measured headroom | CI rebaseline documented; functional matrix passed; generated dist sync remains open |
| V80-01 | [`ENGINEERING_AUDIT_V80.md`](audits/ENGINEERING_AUDIT_V80.md) | 08.12.2026 | Reject encoded slash segments that conceal decoded dot-segment traversal while preserving harmless encoded slashes | Source and regression cases committed; CI pending; bundle-size and dist-sync gates remain open |
| V79-01 | [`ENGINEERING_AUDIT_V79.md`](audits/ENGINEERING_AUDIT_V79.md) | 08.12.2026 | Deduplicate encoded path-segment safety checks shared by navigation, route engine and locale-prefix validation | Refactor committed; CI will measure exact bundle delta and regression tests |
| V78-01 | [`ENGINEERING_AUDIT_V78.md`](audits/ENGINEERING_AUDIT_V78.md) | 08.12.2026 | Remove duplicated JSDoc on collectCallSites to restore generated usage.d.ts | Источник исправлен; build output declaration should match committed dist |
| V77-01 | [`ENGINEERING_AUDIT_V77.md`](audits/ENGINEERING_AUDIT_V77.md) | 08.12.2026 | Next integration harness: regex for bidi isolates must remove only U+2068/U+2069, not literal u/digits | Исправлена причина ложного падения fallback-function probe |
| V76-01–V76-02 | [`ENGINEERING_AUDIT_V76.md`](audits/ENGINEERING_AUDIT_V76.md) | 08.12.2026 | esbuild size diagnostics from outputs.inputs; run integration and dist checks despite size-gate failure | Diagnostics fixed; all independent gates remain mandatory |
| V75-01 | [`ENGINEERING_AUDIT_V75.md`](audits/ENGINEERING_AUDIT_V75.md) | 08.12.2026 | Диагностика client bundle size budget через esbuild metafile | Пороги не менялись; при превышении выводятся крупнейшие модули |
| V74-01–V74-02 | [`ENGINEERING_AUDIT_V74.md`](audits/ENGINEERING_AUDIT_V74.md) | 08.12.2026 | Local namespace-shadow factory result invalidation; prop translator literal key expectations | Исправлены две регрессии V73 CI |
| V73-01 | [`ENGINEERING_AUDIT_V73.md`](audits/ENGINEERING_AUDIT_V73.md) | 08.12.2026 | Regression expectation for static literal prop-translator calls under local destructuring | Test now reflects the preserved any-namespace literal behavior |
| V72-01–V72-02 | [`ENGINEERING_AUDIT_V72.md`](audits/ENGINEERING_AUDIT_V72.md) | 08.12.2026 | Обратная совместимость для локальных t()/translate(), invalidated state для мутаций, prefix-max диапазоны параметров | Исправлены две регрессии V71; CI должен повторить полный набор тестов |
| V71-01 | [`ENGINEERING_AUDIT_V71.md`](audits/ENGINEERING_AUDIT_V71.md) | 08.12.2026 | ESLint: remove unnecessary bracket escape in destructuring declaration pattern | Lint correction committed; CI must rerun |
| V70-01–V70-02 | [`ENGINEERING_AUDIT_V70.md`](audits/ENGINEERING_AUDIT_V70.md) | 08.12.2026 | CI: перемещение check-dist после остальных проверок, единый порядок npm run ci | Gate сохранён, но больше не блокирует диагностику тестов |
| V69-01–V69-03 | [`ENGINEERING_AUDIT_V69.md`](audits/ENGINEERING_AUDIT_V69.md) | 08.12.2026 | Name-aware exclusion ranges for defaults, correct outer writes inside parameter/destructuring defaults, regression corrections | Source/tests updated; dist synchronization and CI still pending |
| V68-01–V68-02 | [`ENGINEERING_AUDIT_V68.md`](audits/ENGINEERING_AUDIT_V68.md) | 08.12.2026 | Linear lookup for assignment exclusion ranges, template interpolation regex lexical boundaries | Source and regression tests added; dist synchronization and CI still pending |
| V67-01–V67-02 | [`ENGINEERING_AUDIT_V67.md`](audits/ENGINEERING_AUDIT_V67.md) | 08.12.2026 | Object/array destructured local declarations, mutation exclusions for destructuring defaults | Source and regression tests added; dist synchronization and CI still pending |
| V66-01–V66-02 | [`ENGINEERING_AUDIT_V66.md`](audits/ENGINEERING_AUDIT_V66.md) | 08.12.2026 | esbuild compatibility of assignment operator regex, equality/arrow false positives, regression assertion for destructured parameters | Source and tests corrected; build/CI still pending |
| V65-01–V65-02 | [`ENGINEERING_AUDIT_V65.md`](audits/ENGINEERING_AUDIT_V65.md) | 08.12.2026 | Исправление regex escaping в reassignment scan, исключение default expressions параметров из анализа мутаций, точность тестов destructuring | Исправления внесены; generated dist и CI требуют синхронизации |
| V64-01–V64-04 | [`ENGINEERING_AUDIT_V64.md`](audits/ENGINEERING_AUDIT_V64.md) | 08.12.2026 | Mutable translator reassignment, namespace imports, destructured/typed parameters, nested template argument parsing | Source/tests updated; generated dist still needs build synchronization; CI must rerun |
| V63-01–V63-03 | [`ENGINEERING_AUDIT_V63.md`](audits/ENGINEERING_AUDIT_V63.md) | 08.12.2026 | Регрессии CI после V62, alias импортов, простые TS annotations, JSX id/spread | Исправления и регрессии внесены; требуется обновление dist и CI |
| V62-01–V62-04 | [`ENGINEERING_AUDIT_V62.md`](audits/ENGINEERING_AUDIT_V62.md) | 08.12.2026 | Области видимости usage scanner, простые alias, динамические namespace/key, идентификаторы и ignore | Исправления и регрессии внесены, dist синхронизирован коммитом 89a8543; CI: 881 passed / 2 failed, регрессии исправлены в V63 |
| V61-01–V61-04 | [`ENGINEERING_AUDIT_V61.md`](audits/ENGINEERING_AUDIT_V61.md) | 08.12.2026 | CLI: несовместимые флаги, повторный обход исходников, файловые ошибки и регрессии форматирования/каталогов | Исправлены CLI-дефекты, добавлены тесты; runtime src/dist в этом проходе не менялись; новый CI не проверен |
| V60-01–V60-02 | [`ENGINEERING_AUDIT_V60.md`](audits/ENGINEERING_AUDIT_V60.md) | 08.12.2026 | Ложные `next-fluent-ignore` срабатывания вне комментариев; ошибочная классификация regex/division в usage lexer | Исправлены comment-only directives и контекст regex; добавлены регрессии; локальные build/tests оставлены владельцу, CI ожидается |
| V59-01–V59-03 | [`ENGINEERING_AUDIT_V59.md`](audits/ENGINEERING_AUDIT_V59.md) | 08.12.2026 | Зацикливание canonical redirect при переходе локализованного маршрута на корень; криптографическая стойкость rewrite-token fallback; пробелы root-route coverage | Исправлены URL-base и token fallback; добавлены регрессии и root-path probes; пороги coverage не снижены; локальные тесты оставлены владельцу, CI после push ожидается |
| V58-01–V58-06 | [`ENGINEERING_AUDIT_V58.md`](audits/ENGINEERING_AUDIT_V58.md) | 04.12.2026 | 6 исправлений: coverage runner, hash-collision memoization, locale redirects, URL traversal, cookie semantics, mutable Date snapshots | Исправления и регрессии добавлены; dist синхронизирован с CI artifact; build/lint/typecheck/tests/edge проходят; coverage gate открыт: 94.01% lines, 90.83% branches, 96.54% functions при порогах 97/93/96.5 |
| V57-01–V57-06 | [`ENGINEERING_AUDIT_V57.md`](audits/ENGINEERING_AUDIT_V57.md) | 04.12.2026 | 5 исправлений логики/диагностики, 8 устаревших assertions, 3 Windows portability fixes; coverage debt | 805 тестов проходят во всех 8 CI-ячейках; build/dist/lint/typecheck/consumer/edge проходят; остаётся только coverage floor (порог не снижен) |
| F01–F20 | [`ENGINEERING_AUDIT.md`](audits/ENGINEERING_AUDIT.md) | 24.09.2026 | 20 находок | закрыт |
| N01–N36 | [`ENGINEERING_REVIEW.md`](audits/ENGINEERING_REVIEW.md) | 25.09.2026 | 36 находок | закрыт |
| V3-01–V3-18 | [`ENGINEERING_AUDIT_V3.md`](audits/ENGINEERING_AUDIT_V3.md) | 26.09.2026 | 18 находок | закрыт; 2 пункта вне кода (см. ниже) |
| V4-01–V4-16 | [`ENGINEERING_AUDIT_V4.md`](audits/ENGINEERING_AUDIT_V4.md) | 04.10.2026 | 16 находок | закрыт (хвост V4-16 закрыт в V5 §5a) |
| V5-01–V5-13 | [`ENGINEERING_AUDIT_V5.md`](audits/ENGINEERING_AUDIT_V5.md) | 11.10.2026 | 13 находок | **закрыт** — все 13 исправлены |
| V6-01–V6-09 | [`ENGINEERING_AUDIT_V6.md`](audits/ENGINEERING_AUDIT_V6.md) | 11.10.2026 | 9 находок | **закрыт** — все 9 исправлены (2 P1) |
| V7-01–V7-05 | [`ENGINEERING_AUDIT_V7.md`](audits/ENGINEERING_AUDIT_V7.md) | 11.10.2026 | 4 пункта V6 §8 + 2 найденных факта | **закрыт** — 3 пункта закрыты кодом/замером, 1 (живой dispatch) возможен только после мержа, V7-05 исправлен |
| V8-01–V8-08 | [`ENGINEERING_AUDIT_V8.md`](audits/ENGINEERING_AUDIT_V8.md) | 11.10.2026 | 8 находок (2 P1) | **закрыт** — все 8 исправлены кодом, 18 из 24 новых тестов падают на коде до правок |
| V9-01–V9-09 | [`ENGINEERING_AUDIT_V9.md`](audits/ENGINEERING_AUDIT_V9.md) | 11.10.2026 | 9 находок (2 P1), проход по самому проверочному контуру | **закрыт** — все 9 исправлены, 12 из 19 новых тестов падают на коде до правок |
| V10-01–V10-05 | [`ENGINEERING_AUDIT_V10.md`](audits/ENGINEERING_AUDIT_V10.md) | 11.10.2026 | 5 находок (2 P1), работа по приоритетам §12 V9 | **закрыт** — 2 исправлены кодом, 3 закрыты покрытием и документацией; 4 из 15 новых тестов падают на коде до правок |
| V11-01–V11-03 | [`ENGINEERING_AUDIT_V11.md`](audits/ENGINEERING_AUDIT_V11.md) | 11.10.2026 | 3 находки (1 P1), работа по приоритетам §9 V10 | **закрыт** — 2 исправлены кодом, 1 проверена пробником и закрыта тестами; 7 из 15 новых тестов падают на коде до правок |
| V12-01–V12-03 | [`ENGINEERING_AUDIT_V12.md`](audits/ENGINEERING_AUDIT_V12.md) | 11.10.2026 | 3 находки (1 ломающее изменение), хвосты покрытия и мёртвая публичная поверхность | **закрыт** — 1 правка кода, 2 закрыты покрытием и документацией; 13 новых тестов, 1 падает до правки |
| V13-01–V13-04 | [`ENGINEERING_AUDIT_V13.md`](audits/ENGINEERING_AUDIT_V13.md) | 11.10.2026 | 4 находки, хвосты `usage.js`, `check.ts`, `pseudo.ts`, каталоговой целостности | **закрыт** — 1 правка кода, 1 текст, 2 хвоста закрыты 23 тестами; дефектов в проверенном коде не найдено |
| V14-01–V14-04 | [`ENGINEERING_AUDIT_V14.md`](audits/ENGINEERING_AUDIT_V14.md) | 11.10.2026 | 4 находки, слой URL: маршруты, href, webpack-алиас, согласованность typegen с рантаймом | **закрыт** — правок кода не потребовалось, 21 тест; поправлена ошибка отчёта V13 про `LocalizedLink` |
| V15-01–V15-03 | [`ENGINEERING_AUDIT_V15.md`](audits/ENGINEERING_AUDIT_V15.md) | 11.10.2026 | 3 находки: ветви `client.js`, место вызова раньше переводчика, перечитывание `middleware.ts` | **закрыт** — правок кода не потребовалось, 13 тестов; `client.js` 70.2 → 87.8 % ветвей |
| V16-01–V16-04 | [`ENGINEERING_AUDIT_V16.md`](audits/ENGINEERING_AUDIT_V16.md) | 11.10.2026 | 4 находки (2 P1), сценарии вместо покрытия: чужой `Host`, CDN, `basePath` + домены, reverse proxy | **закрыт** — 3 правки кода, 7 тестов; 4 из 7 падают на коде до правок |
| V17-01–V17-05 | [`ENGINEERING_AUDIT_V17.md`](audits/ENGINEERING_AUDIT_V17.md) | 11.10.2026 | 5 находок (1 P1), ветви `rich.ts`/`bundle.ts`, слиение каталогов, сеть-инварианты | **закрыт** — 2 правки кода, 14 тестов; 4 из 14 падают на коде до правок |
| V18-01–V18-04 | [`ENGINEERING_AUDIT_V18.md`](audits/ENGINEERING_AUDIT_V18.md) | 12.10.2026 | 4 находки (1 P1), тихие отказы: каталоги-симлинки, порядок слияния, коллизия атрибутов, `redirect` без локали | **закрыт** — 4 правки кода и новый модуль, 12 тестов и гейт в Next-фикстуре; 8 из 11 юнит-тестов падают на коде до правок |
| V19-01–V19-03 | [`ENGINEERING_AUDIT_V19.md`](audits/ENGINEERING_AUDIT_V19.md) | 12.10.2026 | 3 пункта (1 P1): единственная невалидированная точка конфигурации, ложная находка про `prefetch`, отсутствие направления письма | **закрыт** — 2 поведенческие правки и новый экспорт, 12 тестов; 5 падают на коде до правок, ещё 3 ловят мутацию |
| V20-01–V20-04 | [`ENGINEERING_AUDIT_V20.md`](audits/ENGINEERING_AUDIT_V20.md) | 12.10.2026 | 1 пункт (1 P2): собственные Fluent-функции молча теряются на границе Server/Client Components | **закрыт** — диагностика в development и документация опции, 10 тестов; 1 падает на коде до правок. Отдельно опровергнута пометка V19 о недостижимости `back`/`forward`/`refresh`, а фаззинг маскера (106 случаев, 0 отказов) закреплён гейтом |
| V21-01–V21-04 | [`ENGINEERING_AUDIT_V21.md`](audits/ENGINEERING_AUDIT_V21.md) | 12.10.2026 | 1 пункт (1 P2): провайдер ронял четыре категории конфигурации, а сообщал об одной | **закрыт** — диагностика называет все четыре, 7 тестов; 1 падает на коде до правок. Отдельно: круговая пара префиксов прогнана фаззингом (2552 прохода, 0 отказов, 0 утечек валидатора), покрытие стало гейтом в CI (и выяснилось, что прежние цифры считались вместе с харнессом), а в §9 отчёта V20 исправлены два несуществующих имени |
| V22-01–V22-04 | [`ENGINEERING_AUDIT_V22.md`](audits/ENGINEERING_AUDIT_V22.md) | 12.10.2026 | 1 пробел: публичный `LRUCache.delete()` не вызывал ни один тест; подозреваемый дефект про причину ошибки не подтвердился | **закрыт** — 9 тестов, `dist/lru.js` доведён до 100/100/100; 2 падают без метода. Две дифференциальные пары прогнаны без расхождений (hreflang против `localizePath` — 21 сравнение; `parseFtl` против рантайм-бандла — 22 каталога) |
| V23-01–V23-03 | [`ENGINEERING_AUDIT_V23.md`](audits/ENGINEERING_AUDIT_V23.md) | 12.10.2026 | 1 правка: `console.warn` в кэше бандлов не мог сработать; 6 веток отказов без тестов | **закрыт** — ветка удалена (измерено по `@fluent/bundle`), 14 тестов; `cache.js` 98.25→100, `catalog-io.js` 95.00→97.73, `errors.js`→100, `nav-url.js`→100 по строкам. Две ветки в `catalog-io.js` признаны недетерминированными |
| V24-01–V24-03 | [`ENGINEERING_AUDIT_V24.md`](audits/ENGINEERING_AUDIT_V24.md) | 12.10.2026 | 1 пункт (1 P2): вотчер каталогов молча не смотрел ничего при `unref`; два модуля с неполным покрытием функций | **закрыт** — проверка каталога перенесена выше ветки `unref`, 12 тестов; 1 падает на коде до правки. `cache.js` → 100/100/100, `plugin.js` 60.00 → 100.00 функций |
| V25-01–V25-14 | [`ENGINEERING_AUDIT_V25.md`](audits/ENGINEERING_AUDIT_V25.md) | 12.10.2026 | 0 дефектов: 24 непокрытых ветки в `factory.js` (72.22 %) и `navigation.js` (72.92 %) при 100 % строк; цели взяты из сырых данных V8, а не по исходникам | **закрыт** — 14 тестов, код библиотеки не менялся. Ветки: `factory.js` 72.22 → 96.55, `navigation.js` 72.92 → 95.16; функции `factory.js` 88.89 → 100; `dist/` в целом 94.13 → 94.84 веток |

| V56-01–V56-02 | [`ENGINEERING_AUDIT_V56.md`](audits/ENGINEERING_AUDIT_V56.md) | 04.12.2026 | Дублирование atomic writer и отсутствие preflight для вложенных output paths | общий внутренний `catalog-output.ts`; перекрывающиеся пути отклоняются до mkdir; публичные экспорты не расширены; CI ожидается |
| V55-01–V55-03 | [`ENGINEERING_AUDIT_V55.md`](audits/ENGINEERING_AUDIT_V55.md) | 04.12.2026 | CI timeout из-за устаревших watcher-тестов; расхождения тестов и CLI/route diagnostics; fallback `formatter.list()` для primitive | исправлены тестовые ожидания и утечки polling timers; fallback ограничен безопасными primitive; CLI-подсказка добавлена; полная CI-матрица ожидается |
| V54-01 | [`ENGINEERING_AUDIT_V54.md`](audits/ENGINEERING_AUDIT_V54.md) | 04.12.2026 | Ошибка записи позднего pseudo output оставляла часть каталога обновлённой, часть старой | staged batch commit с backup/rollback, recovery data при ошибке rollback; failure-injection regression добавлена; initial CI gates пройдены, тестовая матрица блокировалась устаревшими тестами V55 |
| V53-01 | [`ENGINEERING_AUDIT_V53.md`](audits/ENGINEERING_AUDIT_V53.md) | 04.12.2026 | TOCTOU в CLI `pseudo`: подмена output после preflight могла усечь исходный каталог через symlink/hard link | исправлено атомарной заменой; 33 артефакта `dist/` синхронизированы; CI initial gates пройдены, тестовая матрица ожидается |
| V52-01 | [`ENGINEERING_AUDIT_V52.md`](audits/ENGINEERING_AUDIT_V52.md) | 04.12.2026 | TOCTOU между проверкой typegen output и `writeFileSync` мог повредить hard-linked catalog | добавлена атомарная замена через temp file + rename; `dist/` синхронизирован; CI initial gates пройдены, тестовая матрица ожидается |
| V51-01 | [`ENGINEERING_AUDIT_V51.md`](audits/ENGINEERING_AUDIT_V51.md) | 04.12.2026 | Usage scanner ошибочно принимал nested namespace и игнорировал влияние object spread | читаются только top-level properties; неопределённые формы становятся dynamic; регрессии добавлены; сборка и тесты ожидают CI |
| V50-01 | [`ENGINEERING_AUDIT_V50.md`](audits/ENGINEERING_AUDIT_V50.md) | 04.12.2026 | Usage scanner сравнивал raw source slice, а не runtime value escaped JS string literals | добавлено декодирование escape sequences; неподдержанные формы остаются dynamic; регрессии добавлены; сборка и тесты ожидают CI |
| V49-01 | [`ENGINEERING_AUDIT_V49.md`](audits/ENGINEERING_AUDIT_V49.md) | 04.12.2026 | Usage scanner принимал runtime expressions после `as`/`satisfies` за статические ключи | распознаются только полные type-only suffixes; регрессии добавлены; сборка и тесты ожидают CI |
| V48-01 | [`ENGINEERING_AUDIT_V48.md`](audits/ENGINEERING_AUDIT_V48.md) | 04.12.2026 | Пользовательские pseudo prefix/suffix могли сломать Fluent pattern structure | FTL delimiters валидируются; регрессии добавлены; сборка и тесты ожидают CI |
| V47-01 | [`ENGINEERING_AUDIT_V47.md`](audits/ENGINEERING_AUDIT_V47.md) | 04.12.2026 | Псевдолокализация повреждала HTML/Fluent overlay tags с `>` внутри quoted attributes | сканер тегов учитывает кавычки; регрессии добавлены; сборка и тесты ожидают CI |
| V46-01 | [`ENGINEERING_AUDIT_V46.md`](audits/ENGINEERING_AUDIT_V46.md) | 04.12.2026 | Проверка интервала polling watcher: исключение 1ms busy loop из-за некорректных значений | валидация добавлена; регрессионный тест добавлен; сборка и тесты ожидают CI |
| V45-01 | [`ENGINEERING_AUDIT_V45.md`](audits/ENGINEERING_AUDIT_V45.md) | 04.12.2026 | Защита публичного typegen writer, Next plugin и watcher от перезаписи исходных каталогов | исправление добавлено в общий writer; регрессии добавлены; сборка и тесты ожидают исполнения CI и синхронизации dist |
| V44-01–V44-03 | [`ENGINEERING_AUDIT_V44.md`](audits/ENGINEERING_AUDIT_V44.md) | 04.12.2026 | Защита CLI от перезаписи каталогов, коллизии выходов и валидация аргументов | исправлено в CLI; регрессии добавлены; тесты и сборка не запускались; публичный writer требует отдельной правки |
| V43-01–V43-04 | [`ENGINEERING_AUDIT_V43.md`](audits/ENGINEERING_AUDIT_V43.md) | 04.12.2026 | Коллизии JSON ID, границы FTL ресурсов, last-wins анализ и сложность typegen | исправлено в исходниках; регрессии добавлены; сборка и CI не подтверждены |
| V42-01–V42-04 | [`ENGINEERING_AUDIT_V42.md`](audits/ENGINEERING_AUDIT_V42.md) | 04.12.2026 | Точная идентичность локалей, snapshots фабрик, проверка Host, identity route в navigation | исправлено в исходниках; добавлены регрессии; штатная сборка и CI не подтверждены |
| V41-01–V41-03 | [`ENGINEERING_AUDIT_V41.md`](audits/ENGINEERING_AUDIT_V41.md) | 04.12.2026 | Коллизии slug между языками в middleware и hreflang, лишний redirect never, эквивалентные шаблоны | исправлено в исходниках; регрессии добавлены; сборка не подтверждена |
| V40-01–V40-04 | [`ENGINEERING_AUDIT_V40.md`](audits/ENGINEERING_AUDIT_V40.md) | 04.12.2026 | Второй request bundle cache обходил общий LRU, source equality и clearBundleCache; side snapshots/formatters наследовали ambient defaults; fallback каталоги грузились последовательно | исправлено в исходниках; добавлены Next-регрессии на мутацию каталога, сброс кеша, fallback function identity и alternate locale |
| V39-01–V39-04 | [`ENGINEERING_AUDIT_V39.md`](audits/ENGINEERING_AUDIT_V39.md) | 04.12.2026 | Первичный getFormats, locale-only fallback в RSC, пустой fallback, точная изоляция локалей и типов | исправления и регрессии подготовлены; официальная сборка и CI не подтверждены |
| V38-01 | [`ENGINEERING_AUDIT_V38.md`](audits/ENGINEERING_AUDIT_V38.md) | 04.12.2026 | 1 P2: `getNow()` и `getRequestConfigSnapshot()` отдавали ссылку на изменяемый Date из request store; компонент мог менять время для sibling components | Date валидируется и копируется на входе, snapshot/getNow возвращают независимые экземпляры; integration-регрессия проверяет мутации |
| V37-01 | [`ENGINEERING_AUDIT_V37.md`](audits/ENGINEERING_AUDIT_V37.md) | 04.12.2026 | 1 P2: custom-function bundle cache учитывал identity объекта, но не замену функций внутри того же объекта; возвращался bundle со старой реализацией | ключ кеша включает имена и identity текущих функций; добавлена регрессия на замену функции при неизменном объекте |
| V36-01 | [`ENGINEERING_AUDIT_V36.md`](audits/ENGINEERING_AUDIT_V36.md) | 04.12.2026 | 1 P1: загрузка конфигурации другого locale могла записать её side-channel значения в общий request store; snapshot другого locale перезаписывал `timeZone` и `now` активного запроса | запись ограничена активной локалью; добавлены Next 15/16 integration-регрессии на alternate-locale-first, snapshot и параллельные запросы; CI повторяется |
| V35-01 | [`ENGINEERING_AUDIT_V35.md`](audits/ENGINEERING_AUDIT_V35.md) | 04.12.2026 | 1 P2: `test:next:16` использовал POSIX-only env assignment и не запускался из Windows `cmd.exe` | добавлен Node wrapper для установки переменной окружения; package script теперь shell-independent; CI повторяется |
| V34-01 | [`ENGINEERING_AUDIT_V34.md`](audits/ENGINEERING_AUDIT_V34.md) | 04.12.2026 | 1 P2: `encodeURIComponent` не защищает `.`/`..` от URL-нормализации; dynamic params могли схлопывать или обходить сегменты маршрута | исправлена проверка single/catch-all значений; добавлены тесты пустых и dot-сегментов; CI повторяется |
| V33-01 | [`ENGINEERING_AUDIT_V33.md`](audits/ENGINEERING_AUDIT_V33.md) | 04.12.2026 | 1 P2: локализованные route templates сравнивали имена параметров, но не их cardinality (`one`/`many`/`optional`) | исправлена проверка сигнатуры параметров; добавлены тесты на четыре несовместимые пары и допустимую перестановку параметров; CI повторяется |
| V32-01 | [`ENGINEERING_AUDIT_V32.md`](audits/ENGINEERING_AUDIT_V32.md) | 04.12.2026 | 1 P1: TypeScript 7.1 не мог сузить внутренний generic key `FormattedMessage` после усиления публичных типов | generic-сигнатура заменена конкретным React props union; `dist/client.d.ts` синхронизирован; build/dist прошли, run `47292385256` выявил одну лишнюю type assertion в ESLint, удалена; CI повторяется |
| V31-01–V31-05 | [`ENGINEERING_AUDIT_V31.md`](audits/ENGINEERING_AUDIT_V31.md) | 04.12.2026 | 5 находок (1 P1, 4 P2): потерянный серверный loader, изменяемый глобальный список локалей, неверный контракт динамических маршрутов, ошибки ESLint и неточные типы аргументов | закрыт по исходному объёму; последующая правка consumer type-contract выявила build-регрессию, вынесенную в V32 |

## Что делать с открытыми пунктами

Двадцать четвёртый проход начался с одного числа — `cache.js` показывал 100 % строк при 88.89 % функций, что однозначно указывает на функцию с телом в одну строку. Оттуда дошли до `plugin.js` и нашли настоящую находку: проверка каталога в вотчере стояла после ветки `unref`, а плагин Next.js передаёт `unref: true` всегда, поэтому `typegen.input` на одиночном файле каталога давал молча мёртвый вотчер.

Двадцать третий проход добивал список «что осталось» из V22 и выбирал цели по таблице покрытия. Три цели из шести были определены неверно, и поймала это именно таблица: после первых тестов цифры не сдвинулись. «Несогласованный гейтинг» в `cache.ts` оказался мёртвым кодом — `addResource` при `allowOverrides: true` не возвращает ошибок никогда. Две ветки в `catalog-io.js` остались непокрытыми сознательно: они ловят гонку и отказ ядра, и тест на них был бы хрупким.

Двадцать второй проход дочитал четыре модуля, которые все предыдущие отчёты пролистывали, и выбирал цель не по вкусу, а по таблице покрытия из нового гейта. Нашёлся один пробел — публичный метод без единого теста. Два подозреваемых дефекта не подтвердились: заголовок hreflang совпадает с тем, что генерирует остальная библиотека, а причина ошибки форматирования приложена к ошибке списком и печатается дефолтным обработчиком со стеком. Правки в `src/` в этом проходе не вносились.

Двадцать первый проход проверял список «что осталось» из отчёта V20 — и проверял прогоном, а не рассуждением. Один пункт дал находку, два оказались названы по памяти: `buildLocalizeUrl` в репозитории нет, а `loadMessages` — колбэк пользователя из request-конфига, а не вторая реализация чтения каталога. Покрытие, которое в отчётах с V15 считалось вручную, теперь гейт в CI.

Двадцатый проход проверял в том числе выводы предыдущего отчёта. Пометка V19 о том,
что `back`/`forward`/`refresh` достижимы только внутри App Router, оказалась
неверной — это однострочные делегирования, и строки `dist/navigation.js` закрыты
до 100 %. Вопрос о каталоге-пространстве имён, который читается как псевдолокаль,
откладывали два прохода; теперь он закрыт измерением: BCP-47 считает `shared`,
`common`, `app`, `ui` корректными языковыми подтегами, поэтому отличить
`messages/shared/` от настоящей локали синтаксически нельзя и предупреждение
было бы эвристикой с ложными срабатываниями.

Открытых находок нет: V19 закрыт целиком (`configureServerI18n` была единственной
точкой конфигурации в пакете, которая не прогоняла `validateI18nConfig`, — и
именно она решала, какую локаль согласует сервер: вызов без `defaultLocale`
оставлял дефолт равным `'en'`, и каждый не зафиксированный запрос рендерился
на языке, которого приложение не везёт, а неверный тег всплывал позже ошибкой,
обвинявшей request config. Отдельно проход зафиксировал собственную неверную
находку: `prefetch` намеренно не строит сигнальный URL, который строит `push`,
потому что сигнальный канонизируется редиректом на тот самый адрес, что уже
прогрет, — асимметрия объяснена комментарием и закреплена тестами, чтобы её не
«починили» снова. Закрыт пробел в функционале: `getLocaleDirection` из CLDR для
`<html dir>`), V18 закрыт целиком (проход по приоритетам V17 §7 дал четыре
**тихих** находки — ни одна не бросает исключение и ни одна не краснеет без
намеренной проверки: `check` терял каталог-симлинк, выбирал неверную эталонную
локаль и не сообщал отсутствующий перевод, тогда как `typegen` в той же команде
читал тот же файл; `check` и рантайм сортировали каталоги по-разному
(`localeCompare` против кодовых единиц) и расходились в том, какой из дублей
«последний», — то есть валидатор отправлял удалять не ту запись; `jsonToFluent`
печатал один FTL-атрибут дважды и терял перевод молча, хотя коллизия id
сообщений защищена и причина записана в комментарии; `redirect()` всегда означал
`defaultLocale`, пока `push` тем же href держал текущую локаль. Отдельно
проверены и оказались верны: round-trip значений `jsonToFluent` на 12 350 входах,
валидация префиксов локалей, `t.has`, дедупликация `collectSourceFiles`. Цена
прохода в клиентском бандле замерена — +365 B minified, бюджет поднят ровно на
неё), V17 закрыт целиком (чтение по ветвям дало два дефекта: `check` отвечал «no issues» при отсутствующем переводе, потому что каталог-директория затирал уже собранные источники локали, а `t.attrs` сообщала об ошибке иначе, чем `t`, теряя имя виновного аргумента; десять непроверенных ветвей закрыты тестами без изменения поведения; блок `getLocale` в `server.js` признан измеренным ограничением, а не находкой — он исполняется внутри request scope и проверяется интеграционной фикстурой в CI), V16 закрыт целиком (сценарии вместо покрытия дали два настоящих дефекта в слое, который четыре прохода читался как проверенный: `trustedHosts` выключался одним заголовком `x-forwarded-host`, а `Host: example.com:443` отвергался как чужой, потому что парсер URL отбрасывает порт по умолчанию; закрыт пропуск `prefetch` на однодоменном сайте и добавлен гейт «каждый URL навигации каноничен для middleware»; CDN-сценарий и `basePath` + домены проверены и дефектов не выявили), V15 закрыт целиком (самообманка прошлых отчётов
исправлена: `client.js` объявлялся недостижимым в Node, а на деле требовал
рендерера только для тел `useEffect` — ветви провайдера, готовый бандл вместо
исходного текста, один `fallbackBundles` против массива, `className` у
`<FormattedMessage>` — обычный код рендера, который просто не был проверен;
закрыт запасной путь разрешения namespace, когда вызов стоит раньше связывания;
`middleware.ts` перечитан построчно — находок нет, все его инварианты уже
покрыты; три оставшиеся строки `client.js` записаны явно как решение, а не как
хвост: для них нужно решение владельца про `jsdom` или браузерный гейт), V14 закрыт целиком (слой, который строит URL, где ошибка
выглядит не как красный тест, а как 404: необязательный catch-all, знак процента
не как экранирование, query строкой и объектом, ошибки конфигурации; закрыта
непокрытая половина Next-плагина — алиас webpack, при поломке которого сервер не
загрузит конфиг запроса и приложение упадёт во время работы; подтверждено, что
объявления typegen совпадают с тем, что реально разрешает рантайм; и поправлена
ошибка прошлого отчёта: `LocalizedLink` покрыт браузерным гейтом CI, а не
«нулем тестов» — вывод был сделан по `grep` только по каталогу `test/`), V13 закрыт целиком (маскер разбора исходников — самый
опасный кусок библиотеки, потому что его ошибка не бросает исключение, а делает
живой ключ мёртвым, — проверен на девятнадцати входах, включая кавычку внутри
регулярного выражения, и закрыт тестами; README обещал список всех непроверяемых
мест вызова, а инструмент молчит там, где переводчик приходит из пропсов: граница
описана и закреплена тестом, а поведение оставлено — оно было выбрано сознательно;
удалён внутренний экспорт, которым никто не пользовался), V12 закрыт целиком (`FluentErrorCode` обещал диагностику
`ENVIRONMENT_FALLBACK`, которую библиотека не может выдать никогда, — код удалён,
а гейт теперь требует, чтобы каждый публичный код ошибки действительно
выдавался; форма `cause` в четырёх местах библиотеки описана и проверена;
диагностика парсера для мусора без ключа и фильтрация функций в
`FluentServerProvider` закрыты тестами; `client.js` и `navigation.js` оставлены
нетронутыми осознанно — их хвосты лежат в контексте App Router, которого здесь
нет, и придумывать для них проверку было бы фантазией), V11 закрыт целиком (`collectSourceFiles` — единственное
место во всей библиотеке, решающее, какие файлы считаются исходниками, — молчала
о симлинках и о `.mts`/`.cts`/`.mdx`, из-за чего `check --usage` называл живые
сообщения мёртвыми, а с `--strict-usage` ронял сборку; обход ссылок сделан с
защитой от циклов и двойного счёта; список приоритетов V10 §9 оказался неверным
в первом же пункте и исправлен; отдельно зафиксировано, что тест, написанный на
Linux, проверяется только матрицей CI — она поймала ошибку с разделителем пути,
невидимую локально), V10 закрыт целиком (`pseudo` затирал каталоги, которые ему
передавали, и делал это до сообщения об ошибке о другом файле — у команды, которая
пишет файлы, не было ни одного теста; определение локали на сервере не проверялось
ни в одной среде и закрыто маршрутом в Next-фикстуре, где request scope существует
по-настоящему; `configureServerI18n`, без которого `Accept-Language` не
используется вовсе, не был описан; `functions.js`, `factory.js` и цепочка
fallback-локалей проверены и оказались корректны — закрыты тестами без правок),
V9 закрыт целиком (проверочный контур оказался источником
двух P1: бюджет клиентского размера мерил две точки входа из семи, так что
1.67 kB, достижимые из приложения, не учитывал никто, а фасад пакета писался
в `scripts/build.mjs` поверх собственного исходника — правка `src/` молча не
попадала в поставку; плюс молчаливые отказы `Intl` в форматтере и FTL-функциях,
исчезавшее сообщение в JSON-каталоге, непроверяемая мажорная версия Next в
матрице CI, отсутствующий предел размера у edge-бандла и `fnv1a64`, отвечавший
32 битами), V8 закрыт целиком (шесть ложных вердиктов `--usage`,
дыра в нормализации href через символы, которые браузер выбрасывает из URL,
и ложный диагноз «неизвестная зона» в `dateTime` — все исправлены кодом с
регрессионными тестами; ставший тесным клиентский бюджет поднят на измеренную
величину, а не «на глаз»), V7 закрыт целиком (все четыре приоритета V6 §8:
браузерная диагностика каталога под `NODE_ENV`, бюджет клиента переведён на
фикстуру потребителя, V5-06 зафиксирован как правило, `publish.yml` проверен
`actionlint` и полным `npm publish --dry-run`; единственное, что осталось, —
первый живой `workflow_dispatch`, технически невозможный до мержа в `main`;
попутно найден и исправлен V7-05 — `npm publish --dry-run` ломал интеграционный
прогон через унаследованный `npm_config_dry_run`), V6 закрыт целиком
(V6-01…V6-09 исправлены кодом с регрессионными тестами, 13 из 16 новых тестов
падают на коде до правок), V5
закрыт целиком (включая V5-06, V5-10…V5-12 из второго захода), хвост V4-16
закрыт интеграционным прогоном на Next 15 и 16 (см. V5 §5a), оба внекодовых
пункта V3 закрыты тогда же:

- **политика версий** — сформулирована в `SECURITY.md` (патч не меняет
  наблюдаемое поведение, минор может ломать при major = 0, каждое ломающее
  изменение — отдельным заголовком в `CHANGELOG.md`, с 1.0.0 — строгий
  SemVer);
- **воркфлоу публикации** — `.github/workflows/publish.yml`: GitHub Release →
  полный `npm run check` → `npm publish --provenance`; вручную — dry-run по
  умолчанию. Порядок описан в README («Releasing»).

Что осталось непроверенным и вынесено в V8 §8: первый живой запуск
`publish.yml` (dispatch недоступен до мержа в `main`, 404 подтверждён),
браузерные прогоны (`test:next:browser`, `test:next:domains`) локально
по-прежнему недоступны (нет Chromium) и подтверждаются CI PR #7, а также
`actionlint` в CI (разовая проверка выполнена, в зависимости не заведён).
Проход V9 добавил вторую метрику клиентского размера — потолок всего
браузерно-достижимого графа, генерируемый из экспортов пакета (V9 §1), и поднял
обе цифры по замерам: фикстура 48.83 → предел 49.0 kB min, потолок 49.63 → 51.0 kB
min. Запас после пересчёта — 0.17 kB min у фикстуры и 0.49 kB у потолка; это
цена трёх диагностик и одного потолка, который эту цену делает видимой (V9 §11).

Покрытие после V10: 95.98 / 91.81, `functions.js` и `factory.js` — 100 % строк,
`server.js` поднят с 75.3 до 84.2 % строк. Request scope React'а, который
полгода оставался непроверяемым в песочнице, закрыт в V10 §3 маршрутом
интеграционной фикстуры — там он существует по-настоящему, а не воспроизводится
harness'ем.

Непроверенным осталось то, что в песочнице не воспроизводится по определению:
браузерные прогоны и живой dispatch `publish.yml` (перенесено из V8 §8).

## V26 — 2026-12-03

Закрыты пять находок: TypeScript 7.1-aware lint в typegen (P1), sparse arrays в каталогах и списке локалей (P2), authority injection через UrlObject.pathname/auth (P1), потеря сгенерированных деклараций при удалении watch-директории (P1), а также недостаточная валидация localePrefix, pathnames и basePath (P2). Добавлен test/audit-v26.test.mjs. Тесты и typecheck в этом проходе не запускались по просьбе владельца репозитория; текущий CI HEAD до правок проходил build/dist-sync, но останавливался на ESLint до шага TypeScript 7.1 typecheck.


## V27 — 2026-12-03

Закрыты ещё две находки: серверный defaultLocale теперь приводится к точному написанию локали из allow-list, а per-call getLocale валидирует локали, cookie/header names и cookieNames; middleware проверяет структуру localeCookie и RFC 6265 имя cookie. Добавлен test/audit-v27.test.mjs. Тесты, typecheck, lint и build не запускались по просьбе владельца репозитория.


## V28 — 2026-12-03

Закрыты ещё две ошибки P1: отсутствующий/неподдерживаемый input больше не превращается в пустой каталог и не перезаписывает существующие декларации; production Next build теперь останавливается при ошибке генерации типов, а не продолжает работу с устаревшим результатом. Добавлен test/audit-v28.test.mjs. Тесты и сборка не запускались по просьбе владельца репозитория.


## V29 — 2026-12-03

Закрыта P1-проблема Host-header injection: в production middleware теперь требует явный `trustedHosts`, если не настроен `domains[]`; домены автоматически становятся allow-list, когда явный список отсутствует. Проверка allow-list нормализует DNS/IDN/IPv6, учитывает эффективный порт, поддерживает wildcard только для поддоменов, отклоняет некорректные и повторяющиеся записи. Маршрутизация доменов нормализует явный :443, проверяет пересечения default-портов и не допускает неоднозначные записи. Если reverse proxy переписывает `Host`, явный список должен включать и внутренний Host, и публичный forwarded host. Недоверенные запросы получают 421 до редиректов и hreflang.

Добавлен `test/audit-v29.test.mjs`. Тесты, typecheck, lint и production integration не запускались по просьбе владельца репозитория.


## V30 — 2026-12-03

Закрыты три проблемы typegen watcher: отсутствующий каталог при старте больше не отключает наблюдение, отдельный `.ftl`/`.json` файл теперь отслеживается, а удалённый каталог может быть создан заново без перезапуска Next.js. Плагин запускает watcher даже после ошибки первой генерации; production по-прежнему завершает сборку ошибкой. Добавлен `test/audit-v30.test.mjs`. Полный тестовый прогон не выполнялся по просьбе владельца репозитория.


## V31 — 2026-12-04

Закрыты пять находок: восстановлен удалённый в `b962ccba` request-config resolver/loader, изолирован глобальный список локалей от последующей мутации исходного массива, а типы динамических маршрутов перестали принимать строковые шаблоны без параметров. CI HEAD до правок останавливался на build во всех восьми матричных jobs с шестью `TS2304: Cannot find name 'loadConfig'`. Добавлены `test/audit-v31.test.mjs` и type assertions в `test/types/consumer.ts`. GitHub Actions после исправления загрузчика успешно выполнил build, затем обнаружил 10 устаревших dist-артефактов от предыдущих проходов; их точные результаты сборки синхронизированы в follow-up commit. Локальные тесты, typecheck и lint не запускались по просьбе владельца репозитория.


## Как читать проход

1. **Резюме** — сколько находок и сколько исправлено.
2. **Методика** — какие команды реально прогонялись: без этого списка отчёт
   невозможно проверить.
3. **Находки по приоритетам** — P1 (неверный результат / блокировка сценария),
   P2 (архитектура и функциональные пробелы), P3 (качество, доки, гигиена).
   У каждой — воспроизведение, а не описание.
4. **«Что проверено и оказалось в порядке»** — список атак и проверок, которые
   устояли: его нужно перечитывать перед следующим проходом, чтобы не искать
   то же самое дважды.
5. **Изменения прохода** — какие файлы правились и чем это проверено.

# WarEra Implementation Blockers and Remaining Checks

As of 2026-12-02, after M3 organization data implementation. This list excludes questions answered by the supplied samples or checks that can be automated. Do not request duplicate endpoint samples. The current environment cannot reach the API; technical checks remain scriptable when connectivity returns.

## Owner decisions

| Decision | Why an owner must decide | Smallest decision needed | Scope held back |
|---|---|---|---|
| WarEra build-role policy | API exposes skill objects and point totals, but does not define Economic/Hybrid/Military grouping, costs, threshold, or Prestige treatment. AoN’s formula has no proven equivalent. | Approve skill groups, classifier rule/threshold, and Prestige handling after field semantics are verified; alternatively defer build roles and show raw skills only. | Build roles and UI controls. |
| WarEra rank-role policy | `militaryRank`, `stats.damagesCount`, and ranking values are distinct; provided data showed differing damage values. AoN’s rank ladder source/thresholds are game-specific. | Select the source metric (native militaryRank or damage-derived), plus thresholds, exclusivity and demotion grace if rank roles are wanted. | Automatic rank roles; display can proceed with clearly labeled fields. |
| Alliance server specification | The product scope explicitly says alliance rules are unspecified; one country `allianceId` is not a role model. | Define eligible roles/facts (membership, leadership/ownership, shared versus entity role mappings) and intended server behavior. | Alliance community functionality. |
| Approval and pending-member behavior | These are membership-policy choices, not API facts. | Decide Unverified role retention; optional Pending role; approval on rejoin; rejection/reapplication rules; reviewer authorization set and audit visibility. Per-guild isolation and proof/link separation are already settled. | New per-guild approval workflow release. |
| General community type | AoN implements `general`, while WarEra’s agreed community types list country/party/unit and leaves alliance separate. | Confirm omit general or preserve a non-game-specific general server. | General type only. |

## Technical checks that do not require user intervention

| M3 area | Implemented | Remaining technical limitation |
|---|---|---|
| Party | `party.getById` detail normalization and qualification strictly from its `members[]`; cursor-paged catalog; atomic save gate for complete scans | Existing pages both had `nextCursor`; no terminal live response or current API schema was obtained. |
| MU | Detail, paged list and `muMember.getByMu` normalization; owner/commanders/managers/member facts separate | Current-vs-former membership semantics and conflicts beyond the saved 23/23 sample remain unverified; membership qualification intentionally stays unknown. |
| Government | President, VP, Congress and structured minister fields retained, including machine title, rights and custom title | Machine-title taxonomy and office/currentness semantics remain unverified; no office-role mapping is implemented. |
| Persistence | Append-only snapshots, raw/normalized evidence, player-ID links, transactional batch writes | SQL passed PGlite only; no external WarEra PostgreSQL instance was migrated. |

| Check | Current evidence and gap | Automated next step | Safe implementation consequence until closed |
|---|---|---|---|
| Country roster completeness/current citizen meaning | `user.getUsersByCountry` returns `items,nextCursor`; only two pages sampled. No complete traversal or authoritative meaning/count. | Traverse known country to terminal cursor; detect loops/duplicates; compare several profile `country` values and known status changes; repeat snapshot. | Never infer non-citizen from omission in incomplete data. |
| Country catalog completeness | `country.getAllCountries` yielded 181 objects and no cursor in sample, no expected count. | Repeat call, compare IDs, inspect docs/input and response for pagination/limits. | Use for display/config candidate list; validate configured ID on fetch. |
| Party pages and country isolation | Two pages returned `items,nextCursor`; request filter schema and terminal completeness not proved. | Full cursor traversal for representative country; inspect actual inputs; local filter by each record’s `country`; measure API calls and snapshot stability. | Specific configured-party fetch can proceed only with country match; country aggregate waits. |
| Unit current/former membership and leader semantics | Sample MU list had 23 member IDs equal to 23 `muMember` rows; neither had active/former flag. Commanders/managers separate. | Compare multiple units, known former/current users and role changes; cross-check all returned rows and configured unit IDs; inspect any documented history semantics. | Mismatch is unknown; no leader inference from manager or `user`. |
| MU transfer/reclaim field timing | Saved post-takeover detail shows `mu.user == takeover.takenOverBy`; no before/after or reclaim response exists. Latest probe attempt failed DNS before reaching the API. | On the next reachable known owner transition, run the existing GET harness before and after and compare only `_id`,`user`,`takeover`,`roles`. | Non-blocking; M1 uses `mu.user` and keeps missing/invalid data unknown. |
| Company enumeration and proof | Player-specific `perPage:1` probe returned two company IDs across a cursor, details contain `user` and `name`; list completeness and owner meaning are unproven. | Probe multiple company counts, terminal pagination, empty/missing/deleted companies, renamed code visibility/cache delay, and compare owner field to target IDs. | Do not complete ownership verification until every page and authoritative ownership fact are established. |
| Government taxonomy/currentness | One response gives president/VP/congress IDs and minister titles/rights/customTitle, but not enum or null/acting semantics. | Capture several governments, enumerate exact `title` values, observe transitions/empty fields; inspect official docs/contract. | Map only validated machine title strings; custom text is never a formal position. |
| API auth/rate/errors | Calls without a key succeeded; supplied 200/min conflicts with live `ratelimit-limit:100`. No 401/403/429/5xx or global quota-scope evidence. | Securely test optional key behavior, controlled 4xx/429/5xx/timeouts and concurrent requests; record headers without secrets; confirm limit window/scope from docs/provider. | One shared conservative limiter; errors never mean negative eligibility. |
| Explorer/schema coverage | Explorer URL `/api` and `/api/` returned 404; official OpenAPI has 39 input descriptions and no response schemas versus 144 supplied names. | Recheck docs/export routes and relevant procedures automatically when available; keep response validators grounded in captured fixtures. | Does not block isolated skeleton or scoped read adapter; full catalog remains incomplete. |

## M3 status and remaining verification

- AoN generic architecture, safe reconciliation, global link constraints, dashboard OAuth security, scheduler patterns, and test patterns are inspectable and can be copied into an isolated project after approval.
- WarEra profile identity, username, level/XP, country ID, skill payload shape, government positions, party/unit entities, membership list shapes, company name/owner-like field, and pagination formats have real sample evidence suitable for read-only contract tests.
- No new endpoint samples need to be collected manually: use the smoke-test script against known IDs already present in its environment/config and saved fixtures.

## Implementation gate

M1–M3 data foundations are implemented and locally tested. No Discord role writes exist. Keep future role writes gated until the corresponding source has complete trustworthy negatives. Party membership follows configured-detail `party.getById.members[]`; MU owner uses `mu.getById.user`; MU current membership is unknown; government office roles are not inferred. Company proof, citizen removals, build/rank roles and alliance behavior remain gated. Uncertainty in one feature must not block unrelated implementation.

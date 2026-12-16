# FEATURE_COMPATIBILITY.md — API capability matrix (evidence: probe v2 fixtures)

Status legend: **R** reusable unchanged · **A** adapt · **W** rewrite · **R?** needs more research before it can be finalised.
"Confirmed" = observed in a real response in `API_FIXTURES/`. Request cost = HTTP calls (100 req / 60 s limit).
Preserved by agreement: **every** AoN feature stays; "drop" is never proposed. Where WarEra has no 1:1 equivalent the matrix proposes a mapping and flags the decision.

## A. Identity, verification, approval (game-light)
| AoN feature | WarEra procedure(s) | Required fields | Confirmed? | Missing | Approach | Status |
|---|---|---|---|---|---|---|
| Resolve player by name for `/link` | `search.searchUsers{searchText}` → ids; `user.getUserLite{userId}` | `_id`, `username` | ids list ✔; case-insensitive for 1 name ✔ | partial-match/multi-hit behaviour | search → fetch Lite for each id (cap 5) → **exact (case-insensitive) username compare** → user confirms | A, R? |
| Stable player id | `user.getUserLite._id` (24-hex ObjectId) | `_id` | ✔ | – | store as `player_id` text; local regex `^[0-9a-f]{24}$` before any call (malformed ⇒ HTTP 500) | R |
| **Company-code verification** | `company.getCompanies{userId,perPage}` → ids; `company.getById{companyId}` ×N | `items[]`, `name`, `user` (owner) | list ✔; `getById.name/user` ✔ for 1 company; owner==player ✔ | all 10 owned? managed companies in list? pagination >perPage; rename propagation delay; max name length | list → getById each → require `user === playerId` (string equality) **and** code ⊂ `name`; any non-ok ⇒ `incomplete`; compare via existing hashed-code check | A, **R?** |
| Ticket limits, hash storage, locking, expiry | – | – | n/a | – | unchanged (code prefix/length may change) | R |
| Global link, uniqueness both ways, unlink, recovery | – | player_id opaque text | n/a | – | unchanged; new migration only if evidence columns added | R |
| Duplicate-company-as-proof protection | `company.getById._id` | `_id`, `user` | ✔ | – | store proof `company_id` in attempt (additive column) | A |
| Optional staff approval, review queue, audit/verification logs, unverified role | – | – | n/a | – | unchanged; later generalised to `approval_requests` | R/A |

## B. Role qualification (per member)
Per-member data comes from **1 `user.getUserLite` call** (`country`, `mu`, `stats.damagesCount`, `militaryRank`, `infos.presidentOf/congressMemberOf`, `isActive`, `leveling`) plus **country-/entity-level snapshots shared by all members** (1 call each).
| AoN feature | WarEra source | Required fields | Confirmed? | Missing | Approach | Status |
|---|---|---|---|---|---|---|
| Citizen role | `user.getUserLite.country` | `country` | ✔ (Egypt id) | citizenship vs residence semantics | compare to server's country id; list scan `user.getUsersByCountry` only for roster-style needs | A, R? |
| Citizens index / "players" page | `user.getUsersByCountry{countryId,limit}` | `items[{_id,createdAt}]`, `nextCursor` | page 1–3 ✔ | **full scan never completed** | cursor walk until `nextCursor` absent; completeness only then; ids only ⇒ names need Lite calls | A, **R?** |
| Proxy-citizen roles | `user.getUserLite.country` + `region/location` (full) | – | partially | whether residence/citizenship distinguishes | research first; keep feature, map after R3 | **R?** |
| President | `government.getByCountryId.president` (id) ; cross-check `user.infos.presidentOf` | `president` | ✔ | – | roster from 1 shared call per country | A |
| Vice president | `government.getByCountryId.vicePresident` (id) | ✔ | ✔ | – | same | A |
| Minister defense / economy / foreign / "ministers" | `government.ministers[{user,title}]` | `title` | `minOfDefense`, `minOfCommunication`, `advisor` ✔ | **codes for economy & foreign affairs unobserved** | census all 181 countries to enumerate real `title` values; map `MINISTERIAL_OFFICES` from evidence only; `advisor` ≠ minister | A, **R?** |
| Congress member | `government.congressMembers[]` / `getCongressSeats[{user,party,hasLeftParty}]` / `infos.congressMemberOf` | ids | ✔ | meaning of `hasLeftParty` | use `congressMembers[]` as authority; `hasLeftParty` informational | A |
| Generic government role (`government_role`) | `ministers[].title` / `customTitle` | – | ✔ shape | – | raw title string, as AoN surfaced unknown roles | A |
| Party member | `party.getById.members[]` (ids); user `party` (full profile only) | ✔ | ✔ | – | per country: `party.getManyPaginated{countryId}` → one member→party index; **never** use inactive ids as removal proof | A |
| Party leader / treasurer / council | `party.leader`, `treasurer`, `councilMembers[]` | ✔ | ✔ (leader absent in 4/23 parties) | role precedence (is leader ∈ members/council?) | derive roles from fields; absent ⇒ no holder; "officer" has no WarEra equivalent (kept configurable, dormant) | A, R? |
| Country identity roles (any party/unit of the country) | party list by country; MU list by country | – | party ✔ | **MU list by country** | party side as above; unit side blocked on §5 R6 | A, **R?** |
| Unit member | `user.getUserLite.mu` ; `mu.getById.members[]`; `muMember.getByMu` | ✔ | ✔ | – | `user.mu` for the member check; unit roster from `mu.getById` | A |
| Unit leader / unit owner | `mu.getById.user` (owner) ; `roles.commanders[]`, `roles.managers[]` | ✔ | ✔ | **which WarEra concept equals AoN "leader"** | `unit_owner` = `mu.user` (confirmed). Proposed: `unit_leader` = commander **(decision D3)**; add `unit_manager`/`unit_commander` kinds additively. Ownership ≠ membership | A, decision |
| Alliances | `alliance.getManyPaginated` (+ getById) | `leader`, `memberCountries[]` | shape ✔ | – | stays dormant (as AoN); optional later | R (dormant) |
| Role removal safety (`Fetched`, `planRoleChanges`) | – | – | n/a | – | unchanged; WarEra mapping: 404 *user not found* ⇒ `not_found`; 4xx/5xx/malformed/timeouts ⇒ `error`; HTTP 500 never means absence | R |

## C. Damage ranks
| AoN feature | WarEra source | Confirmed? | Approach | Status |
|---|---|---|---|---|
| Lifetime-damage rank ladder (17 starter ranks, per-guild editable, `minDamage`) | **`user.getUserLite.stats.damagesCount`** == `rankings.userDamages.value` == ranking-row value (60,575,311) | ✔ (one player, one instant) | feed `evaluateRankRules` unchanged; use Lite (live) not ranking rows (snapshot, only ranked players; absence = unknown) | **A** (engine R, input A) |
| Weekly damage (not in AoN) | `rankings.weeklyUserDamages.value` | ✔ | optional later | – |
| Starter thresholds | AoN numbers were chosen for AoN's scale (test player = 60.6 M ⇒ Brigadier) | – | keep editable seed; **decision D2**: confirm/replace WarEra defaults | decision |
| Confirm `damagesCount` is lifetime & never reset | – | [I] | monitor 2 snapshots over time (R7) | R? |

## D. Builds, profile, nickname, misc
| AoN feature | WarEra equivalent | Confirmed? | Approach | Status |
|---|---|---|---|---|
| Builds (War/Eco/Hybrid) | `user.getUserSkills.skills.{attack,criticalChance,criticalDamages,armor,precision,dodge,health,…,companies,production,management}` each `{level,value,total,prestige}` | shape ✔ | **Kept.** Keep the evaluator framework and sync wiring; skill codes/thresholds are game rules supplied by the owner (**decision D4**) — nothing invented | A, decision |
| `/profile` card | Lite: level (`leveling.level`), `militaryRank`, damage, rankings (tier/rank), country, mu, party (full), `createdAt`, avatar | ✔ | rebuild card fields from Lite (+ full for party); settings engine reused | A |
| Nickname sync | `username` | ✔ | unchanged | R |
| Custom rules | any field above | – | rule engine reused; field catalogue re-pointed to WarEra fields | A |
| Panels / i18n / RTL / per-guild settings / bot-admin roles / country reservations / scheduling / Sync-now / audit | – | n/a | unchanged (text only) | R |
| Entity pickers (countries, parties of a country, units) | `country.getAllCountries` (181) ✔; `party.getManyPaginated{countryId}` ✔; units: `mu.getManyPaginated{search}` ; by country ✘ | ✔/✘ | countries+parties direct; units via search (+ `country` field filter client-side) until a by-country listing is found | A, R? |
| API diagnostics / shape probe page | `describeShape` + new endpoints | ✔ | re-point | A |

## E. Planned extensions (architecture only, per agreement)
| Feature | WarEra data | Status |
|---|---|---|
| Embassy applications (President, VP, Foreign Affairs Minister) | `government.president`, `vicePresident`, `ministers[].title` for the **verified** country; foreign-affairs code **unobserved** | extension points only; blocked by census |
| Server templates (Country / Party / Military Unit) | Discord-side only (no API data) | architecture only; contents from owner. Existing `community_type` already has `country`, `party`, `military_unit` |

## F. Capacity check (does the API budget fit?)
Per sync, per member: 1 Lite call; shared per country: 1 government + 1 party list; per unit: 1 `mu.getById`. At the observed 100 req/min a 1,000-member country needs ~10–11 min of pure API time → the existing durable scheduler, shared cache (TTL), in-flight dedup and a **header-driven limiter** (`ratelimit-remaining/reset`, keep ≥20 % headroom, shared across guilds) are mandatory; AoN's fixed 45/min limiter is replaced by this. Batch cost per N procedures is **unknown** (R9) and could cut this sharply.

---
## G. Rev 3 — owner decisions applied (these OVERRIDE the "decision" rows above)
| Feature | Decision / change | Evidence status |
|---|---|---|
| Company-code verification (A) | TTL **10 min** (was 30); everything else unchanged; owner must be **proven** (`getById.user == player`) | ownership for 1 company verified; all-companies + pagination → Probe v3 `companies` |
| Damage ranks (C) | 17 ranks/thresholds unchanged (`DEFAULT_RANKS` 10 000 … 250 000 000); only input = `stats.damagesCount` | field verified (1 player); reset/season → R7 |
| Unit roles (B) | exactly `unit_owner` (`mu.user`) and `unit_leader` (`roles.commanders[]`); **no `unit_manager`** | owner/commanders shapes verified in v2 |
| Builds (D) | explicit WarEra build field if exists (search in Probe v3), else 70 % rule. **`core/builds.ts` constants do not transfer**: AoN uses `entrepreneurship`, cost schedule 1,1,2,3,4,5,6,8,9,10, budget 4×(level−1); WarEra has no `entrepreneurship`, the test player's spent points match a **triangular** cost, and `leveling.totalSkillPoints` (=4×level for the sample) is exposed directly. Plan: read the budget from the API, mapping subject to owner approval | one sample [I]; Probe v3 `skills` |
| Government roles (B) | standard President/VP/Defense/Economy/Foreign **plus dynamic custom mappings** (dashboard: display name + WarEra position autocomplete + Discord role). `advisor` is not a standard minister. Unknown/unavailable ⇒ no revoke | custom representation → Probe v3 `census` |
| Rate budget (F) | shared ≈80 req/min; header-driven (`ratelimit-limit/remaining/reset`) | batch cost → R9 |

---
## H. Rev 4 (2026-12-04) — status after probe v3 (supersedes "R?" marks above)
| Feature | Status now | Notes |
|---|---|---|
| Company-code verification | **A — ready** | cursor-walk + per-company owner proof; `null` list = unknown; TTL 10 min |
| Citizen / proxy-citizen | **A — ready** | `user.country` = nationality (20/20); citizen scan PROVEN complete (554 ids); proxy = compare `country` with configured country |
| President / VP / ministers / congress | **A — ready** | 7 title types; several holders per type; vacancy = absent key |
| Custom government roles (D5) | **A — design ready** | `DESIGN_D4_D5.md` |
| Party roles | **A — ready** | leader/treasurer may be absent; council ⊂ members; a user can be in 2 parties; inactive ids ≠ removal |
| Unit roles | **A — ready** | `unit_owner` = `mu.user` (owner often not a member), `unit_leader` = `commanders[]` (168/600 units have none); no manager role |
| Country identity roles | **A — ready** | party via country list; unit via `user.mu` → `mu.getById.country` |
| Damage ranks | **A — ready** | engine unchanged; absent `damagesCount` ⇒ unknown; regression guard |
| Builds | **A — ready, table pending** | triangular cost, budget from `leveling.totalSkillPoints`, AoN grouping to confirm |
| `/link` by name | **A** | prefix search ≤ 5 hits → Lite → exact compare; player-id fallback |
| Entity pickers | **A** | countries ✔, parties by country ✔, units by search + client-side country filter |
| API budget | **A** | batch = 1 unit (≤ 10 verified) |

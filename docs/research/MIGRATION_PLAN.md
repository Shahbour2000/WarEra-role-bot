# MIGRATION_PLAN.md — revision 4 (2026-12-04): research complete, implementation plan
Constraints (unchanged): full migration, every AoN feature preserved/adapted/replaced; dashboard look and function unchanged (AR/EN, RTL); **separate WarEra DB, `.env`, Discord application**; forward-only additive migrations; `@aon/*` names kept until Stage 11; unknown/incomplete/failed data NEVER removes a Discord role.
Decisions in force: D1 10-min code (AoN hashing/locks/limits kept) · D2 17 ranks unchanged · D3 unit owner + commander only · D4 70 % builds (WarEra data) · D5 standard + custom government roles · D6 shared ≈80 req/min.

## Stage status (UPDATED 2026-12-05 — actual state; revision 5 of the status table, the stage texts below are unchanged)
| # | Stage | Status | Commit(s) |
|---|---|---|---|
| 1 | Probe v3 | DONE | — (data in `docs/probe-v3/`) |
| 0 | Isolation & baseline | DONE | 48121f2 (tags `aon-baseline-v1`, `aon-final`), 2b91272 |
| 2 | `@warera/client` | DONE (180→211 tests incl. later stages) | 5444790, d7a0c5a, a2ca899 |
| 3 | Builds (D4), damage guard, verification constants | DONE | 4f56aa3 |
| 4 | Company-code verification + duplicate-company guard | DONE | 54b0fda |
| 5 | Sync rules, neutral types, WarEra adapter, admin damage-baseline action | DONE | 2446b05, d2e3c20 |
| 5 owner decisions | chiefOfStaff/advisor count as ministers; stamina excluded + `stamina_invested` review flag | DONE | 5b6ec61 |
| 5b | Custom government positions (core, db 0020, sync, bot-REST role create/delete, dashboard API + UI) | DONE (2026-12-08) | see `docs/WARERA_STAGE5B.md` and `git log` |
| 6–11 | Texts & pickers · approvals · embassy hooks · templates · staging · rename | NOT STARTED (do not start before the owner approves the 5b report) | — |

Deviations from the stage texts below are listed in `docs/WARERA_STAGE3.md`, `WARERA_STAGE4.md`, `WARERA_STAGE5.md` (e.g. `verification_attempts.company_id` already existed, so no migration; transport failures return `error` instead of `incomplete`).

## Stage 0 — isolation & baseline (no behaviour change)
New repo/branch `warera-role-bot` from the AoN source; tag `aon-final` on the original; new `.env.example` names (`WARERA_API_BASE_URL`, new `DATABASE_URL`, new Discord app/token, new cookie names); never point at the AoN database. Baseline on **your** machine (sandbox cannot finish PGlite suites): `npm ci; npm test; npm run typecheck`; record each non-green item. *Accept:* baseline numbers written down (core 147, client 74, db 193, bot 156, sync 237+1 skipped, web 20 files, typecheck).
## Stage 2 — `@warera/client` (AoN client untouched)
- Transport: GET `?input=` plain JSON; envelope/error parser: 404 `<X> not found.` ⇒ `not_found`; 404 `No procedure found` ⇒ `error` (contract break); 400/500 ⇒ `error`; 200 `null` from `company.getCompanies`/`manager.getByCompanyId` ⇒ **unknown**; 429 ⇒ `rate_limited` (+`Retry-After`); local `^[0-9a-f]{24}$` validation; strict unknown-shape ⇒ `error`.
- **Shared header-driven limiter:** target ≈ 80 units/min across all guilds (≥ 20 % headroom of `ratelimit-limit`), uses `ratelimit-remaining/reset` as truth; one process-wide queue; TTL cache + in-flight dedup; on 429 stop dispatch until `Retry-After`/`ratelimit-reset`.
- **Batching:** up to 10 procedures per request (cost 1 unit, verified), 207 per-item results mapped individually; on batch failure split in halves then single; request cost observed from header deltas and fed back to the limiter.
- Per-procedure pagination adapters: cursor-only, complete ⇔ `nextCursor` absent and page < limit, otherwise `incomplete`; `page/offset` never sent; limits ≤ 100 (ranking ≤ 50).
- Tests: fixture-driven mappers from probe fixtures; failure injection (400/404/500/429/timeouts/malformed JSON/null/unknown procedure/207 partial); coverage "no cursor on a full page ⇒ incomplete", "null ≠ empty".
## Stage 3 — neutral types, ranks, builds, verification constants
Move roster/profile/party/unit types into `core`; damage → unchanged rank engine from `stats.damagesCount` (absent ⇒ unknown; stored-damage regression ⇒ no removal + audit event); `classifyBuild` WarEra variant (DESIGN_D4_D5); `core/verification.ts`: TTL 10 min, WarEra prefix, same hashing/limits. *Accept:* AoN suites still pass; rank tests with 63,688,974 and with absent damage; build tests built from the 21 real profiles incl. prestige and unknown-skill cases.
## Stage 4 — company verification
`company.getCompanies` (cursor-walk to terminal signal) → batched `company.getById` → require `user === playerId` string equality and code ⊂ `name`; any non-ok/`null`/incomplete walk ⇒ `incomplete`, no attempt consumed, no failure recorded; additive `verification_attempts.company_id`; duplicate-company proof guard. *Accept:* tests for code present/absent, renamed, deleted (404), foreign owner, missing `user`, `null` list, page failure mid-walk, > perPage, stale name, duplicate use, API down.
## Stage 5 — sync rules (complete-or-unknown)
Citizen (complete citizen scan **or** Lite.country), proxy-citizen (`country` equals configured country), president/VP/ministers/congress, party member/leader/treasurer/council (index from `party.getManyPaginated{countryId}`; a user may be in several parties; `getInactiveMemberIds` never used), unit **owner** (`mu.user`) and **leader** (`commanders[]`) independent of `user.mu` membership, identity roles (`user.mu` → batched `mu.getById.country`), damage ranks, builds, custom rules, nickname. Per rule: positive, negative-from-complete-data, and unknown-data ⇒ **no removal** tests.
## Stage 5b — custom government roles (D5)
Additive migration `government_role_mappings`, API + dashboard panel (autocomplete from live government snapshot), sync rules as in `DESIGN_D4_D5.md`. *Accept:* AR/EN texts, no free-text mapping, zero-holder custom ⇒ unknown, standard kinds independent, normalisation/collision tests with real labels (Arabic, Cyrillic, emoji, case duplicates).
## Stages 6–11 (unchanged in scope)
6 bot texts/profile card/pickers (countries `getAllCountries`; parties by country; units by `search` + client-side country filter) · 7 generic approval requests · 8 embassy extension points · 9 template engine skeleton · 10 staging on a test server/real API · 11 mechanical rename `@aon/*`→`@warera/*`.

## Capacity (D6)
Per sync cycle: shared snapshots (citizens 6 req/553 citizens, government 1, parties 1/country, MU by id batched) + linked members' Lite in batches of 10 ⇒ ~1 unit per 10 members. A guild with 500 linked members ≈ 50 units; skills for build roles ≈ another 50. Fits ≈ 80/min with the durable scheduler.
## Risks (ranked)
1. Rate limits at 429 (never observed) → conservative limiter + stop-on-429. 2. Skill-group confirmation (D4) — default AoN grouping, roles disabled until confirmed. 3. Damage reset unknown → regression guard. 4. Company-list ownership unknown → ownership proven per company. 5. Game changes fast → contract test job; unknown shapes ⇒ `error`.

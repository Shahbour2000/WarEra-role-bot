# REPOSITORY_AUDIT.md — AoN Role Bot (source: AoN-role-bot-main.zip)

Scope: read-only audit of the actual source. No application file was modified. Baseline run in the sandbox:
`@aon/core` 147/147 tests pass, `@aon/client` 74/74 pass. `db`, `sync`, `bot`, `web` suites and `npm run typecheck` were **not** completed
(the PGlite-based suites exceed the sandbox's 300 s command limit when run together) — **unverified baseline**, to be re-run locally before Stage 1.

## 1. Architecture (confirmed from code + docs)
TypeScript npm-workspaces monorepo, one deployable Node process (bot + Fastify dashboard) + PostgreSQL.

| Package | Src lines | Role | Game coupling |
|---|---|---|---|
| `core` (`@aon/core`) | ~990 | pure rules: `Fetched<T>` result type, `planRoleChanges`, rank engine, community-type tables, company-code verification, panel settings, search, nickname | mixed (see §3) |
| `aon-client` (`@aon/client`) | ~750 | REST client (`AonHttp`: rate limiter, TTL cache, in-flight dedup, Retry-After, backoff) + `mappers.ts` (the ONLY file that knows response shapes) + `AonClient` façade | **100 % AoN** |
| `db` | ~1,430 | 19 forward-only checksummed SQL migrations, repositories, scheduler claims, audit, pg adapter | almost none (strings, `aon_search_norm` SQL fn) |
| `sync` | ~900 | `member-sync` (per-member reconcile), `guild-sync`, unverified-role removal, panel publishing, verification-log outbox | `member-sync` + `ports.ts` depend on AoN response types |
| `bot` | ~1,700 | discord.js commands, handlers, scheduler, embeds, profile card, verification ticket flow | texts + profile card + `/link` wording |
| `web` | ~1,350 (+ static SPA) | OAuth2 dashboard backend (Fastify), sessions, API; static frontend without build step | texts, cookie names, `@aon/client` option lists |

Tables: `guilds, account_links, global_links, verification_attempts, verification_panels, verification_log_events, role_mappings, military_ranks, retired_rank_roles, custom_rules, sync_jobs, audit_events, bot_admin_roles, country_reservations, dashboard_sessions, profile_card_messages`.

Key design properties worth preserving (all confirmed in code/docs):
- `Fetched<T>` = `ok | not_found | rate_limited | error | incomplete`; only `not_qualifies` from a **complete** dataset can remove a role (`sync-decision.ts`). Unknown never revokes.
- Global identity: partial unique indexes on `global_links(discord_user_id)` and `(player_id)`; trigger guards per-server links.
- Company-code verification: code `AON-XXXXXXXXXX` (31-symbol alphabet, 10 chars), only `sha256(attemptId+code)` stored, 30 min TTL, 10 checks/ticket, 20 s spacing, 8 tickets/24 h, constant-time compare, locked row transactions.
- Durable schedule (`guilds.next_sync_at`, atomic claim), outbox-style verification log, audit log append-only, Administrator/ManageGuild/ManageRoles roles never managed.

## 2. Where the AoN API is touched (complete list)
`AonClient` methods → endpoints: `/countries`, `/countries/{id}/summary|units|parties|citizens|government/members`, `/parties/{id}`, `/units/{id}`, `/units?search=`, `/alliances`, `/players/by-name/{u}`, `/players/{id}`, `/players/{id}/stats`, `/players/{id}/companies`.
Consumers: `sync/ports.ts` (`GameData`), `bot` (profile card, verification), `web/app.ts` (entity pickers, diagnostics probe), `scripts/probe-api.sh`, `scripts/recover-link.ts`.

## 3. AoN-specific assumptions by component (dependency map)

| Component | Verdict | Why |
|---|---|---|
| `core/sync-decision.ts` (`Fetched`, `planRoleChanges`) | **Reusable unchanged** | game-neutral; `evaluateRankRules` is neutral too but fed by AoN damage |
| `core/panel.ts`, `search.ts`, `names.ts`, `nickname.ts`, `profile-card-settings.ts`, `shape.ts` | **Reusable** (panel default text mentions "Age of Nations", `shape.ts` HINT_KEY list is AoN-skill oriented → cosmetic) | |
| `core/verification.ts` | **Adapt (tiny)** | `CODE_PREFIX='AON'` and hash salt `aon-verify:v1`; logic game-neutral. Changing the prefix changes hashes → only affects *open* tickets (30 min TTL) |
| `core/community.ts` | **Adapt** | role-kind tables encode AoN concepts (party roles `leader/treasurer/council/officer/member`, `ministerDefense/Economy/ForeignAffairs` codes, one party + one unit per player). WarEra codes unknown (see API research). Alliance deliberately excluded here; WarEra *has* alliance endpoints |
| `core/ranks.ts` | **Reusable; input adapt** | damage ladder; WarEra input `user.getUserLite.stats.damagesCount` (verified == ranking value) |
| `core/builds.ts` (War/Eco/Hybrid) | **Adapt (kept; changed after API evidence)** | AoN `skills[{code,level,maxLevel}]` → WarEra `skills.{code:{level,value,total,prestige}}` (verified); rules supplied by owner (D4) |
| `aon-client/http.ts` | **Adapt** | rate limiter/cache/dedup/Retry-After reusable; transport is GET REST with `offset`; WarEra is tRPC (POST/GET `?input=` JSON, optional batching, cursor pagination, optional API key header) |
| `aon-client/client.ts`, `mappers.ts` | **Rewrite** | every endpoint and shape differs |
| `sync/member-sync.ts` (447 l.), `guild-sync.ts`, `ports.ts` | **Adapt** | orchestration, serialisation, retry, nickname sync reusable; rule evaluators read AoN shapes (`rolesByPlayer`, `citizenshipOf`, roster, citizens index, `party.role`, `militaryUnit.role`) |
| `sync/unverified.ts`, `panel.ts`, `verification-log.ts` | **Reusable** | strings only (`'AoN role bot: …'` audit reasons) |
| `db/*` | **Reusable + extend** | IDs are opaque `text`; WarEra ObjectIds (24 hex) satisfy the existing `^[A-Za-z0-9_-]{1,80}$` id guard. Needs additive migrations (approvals, embassy, templates) |
| `bot/verification.ts`, `handlers.ts`, `messages.ts`, `profile-card.ts` | **Adapt** | flow reusable; texts, `ownerId` handling, profile card fields (AoN stats) need rework |
| `web/app.ts` + static SPA | **Reusable** (kept visually unchanged per brief) | strings, cookie names `aon_session`/`aon_oauth`, entity pickers fed by client |
| Tests | ~70 % reusable | client/mapper/fixture tests must be re-pointed to WarEra fixtures; core/sync/db tests largely unchanged |
| Docs, README, `.env.example`, `AON_API_BASE_URL`, `AON_MEDIA_BASE_URL`, `probe-api.sh` | **Rewrite/rename** | |

## 4. Specific risks found in the existing code that matter for WarEra
1. `extractCompaniesPage` accepts a company with **no owner field** and silently skips companies whose `ownerId/userId` differs. For WarEra (managers feature, v0.27) ownership must be **proved by data**: require an owner field equal to the player id, otherwise `incomplete`. This is a behaviour change to the verification extractor (small, test-covered).
2. Pagination helpers (`countryCitizens`, `playerCompanies`) are offset-based; WarEra documents `cursor` pagination → new loop, same "complete-or-incomplete" contract.
3. Global rate limiter default 45/min is an AoN number; WarEra limits are undocumented in what I could read.
4. `GameData` port exposes AoN-shaped types from `@aon/client`; the clean fix is to move neutral domain types into `core` (Stage 3), so `sync` stops importing client types.
5. Alliance: AoN code treats alliances as unsupported; WarEra has `alliance.*` → new optional capability, not needed for the brief.


## 5. Baseline update (separate runs, sandbox)
core 147/147 · client 74/74 · db 193/193 · bot 156/156 · sync 237 pass + 1 skipped (cause not identified) · web: 7 of 20 files green (auth, arabic-review, dashboard-resilience, entity-roles-api, m2b-web, m3-ui, m3-web), `api`/`ui` exceeded 60 s (inconclusive), 11 not run · `typecheck` not run. **Not yet a full green baseline.**

---
## 6. Rev 3 notes (source re-inspected on 2026-12-04, targeted)
- `packages/core/src/verification.ts`: `CODE_PREFIX = 'AON'`, `ttlMs: 30 * 60_000` → change to 10 min (D1); body 10 chars from a 31-symbol alphabet; unchanged otherwise.
- `packages/core/src/ranks.ts`: `DEFAULT_RANKS` = the 17 starter ranks (Soldier 10 000 … Field Marshal 250 000 000), per-guild configurable → unchanged (D2).
- `packages/core/src/builds.ts`: AoN-specific groups (`energy, companies, entrepreneurship, production, management` = eco; `health, hunger, attack, criticalChance, criticalDamages, armor, precision, dodge, lootChance` = war; `stamina` non-investable), cost schedule `[1,1,2,3,4,5,6,8,9,10]`, budget `4×(level−1)`, 70 % rule in integer arithmetic, prestige≠0 ⇒ `insufficient`. Safety design reusable; constants need WarEra evidence (§G of FEATURE_COMPATIBILITY).
- Probe v2 lived outside the repo (`D:\WarEra-API-Probe\scripts\probe-warera.mjs`); the repo's `scripts/probe-api.sh` is AoN-only.

## 7. Rev 4 additions (after probe v3)
- `core/builds.ts` needs three WarEra substitutions only: points per level (triangular), budget (`leveling.totalSkillPoints`), input shape without `maxLevel`; remove the `maxLevel`/`MAX_SKILL_LEVEL` checks (no such field). Prestige rule is already AoN-conservative.
- `core/community.ts`: government kinds become data-driven (`title` type, `custom`), `unit_manager`/`party officer` stay out; unit kinds = `unit_member`, `unit_owner`, `unit_leader`.
- `extractCompaniesPage` (AoN) accepts companies without an owner field → WarEra extractor must prove ownership (see Stage 4).
- `sync/member-sync.ts`: evaluators must treat `null`/absent/incomplete as unknown (already the `Fetched` contract).

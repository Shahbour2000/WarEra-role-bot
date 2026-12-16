# STATUS UPDATE 2026-12-08: Stage 5b is DONE (see `docs/WARERA_STAGE5B.md`); sections 5 and 11 below describe the state at handoff and are historical. Next: owner approval, then Stage 6.

# WARERA_HANDOFF.md — authoritative handoff (written 2026-12-05, supersedes `docs/handoff/WARERA_HANDOFF_v1_original.md`)

Read this file FIRST, then `NEXT_CHAT_PROMPT.md`, then the documents listed in section 12. Do not rely on the old chat history. Communicate with the owner in ARABIC; keep code, identifiers and API names in English.

## 1. Project and final goal
Full MIGRATION (not a rewrite) of an existing Age of Nations (AoN) Discord role bot (TypeScript monorepo, discord.js, PostgreSQL, Fastify dashboard) into the **WarEra Role Bot**.
Every AoN feature must be preserved or adapted (global account linking, duplicate-link prevention, company-code verification, optional admin approval, Unverified role, role sync, audit/verification logs, per-server settings, 17 damage ranks, builds, nickname sync, dashboard in Arabic/English/RTL). Planned later: Embassy Applications (President, Vice President, Foreign Affairs Minister only) and server templates (Country / Party / Military Unit — the owner supplies the specs later; never invent them).
WarEra must be completely separate from AoN: own database, `.env`, Discord application and bot token. Never touch the AoN production database/Discord app. Keep `@aon/*` package names until the final rename stage.
API: https://api2.warera.io/trpc (docs https://api2.warera.io/docs/ , explorer https://warera.realmarijn.nl/api-explorer). Anonymous, ~100 req/min server limit; shared budget used: 80/min.
Golden rule: **unknown / incomplete / failed data never removes a Discord role.**

## 2. Repository state (verify with `git`, section 9)
Repo root = the ZIP root. Branch `warera/main` (created from tag `aon-baseline-v1` = tag `aon-final`, the pristine AoN source, commit 48121f2). Never rewrite or squash history.
Commits (oldest → newest): 48121f2 AoN baseline · 2b91272 Stage 0 · 5444790 / d7a0c5a / a2ca899 Stage 2 · 4f56aa3 Stage 3 · 54b0fda Stage 4 · 2446b05 + d2e3c20 Stage 5 · 5b6ec61 Stage 5 owner decisions · then a docs-only "Handoff" commit (this file, `docs/research`, `docs/probe-v3`, `docs/handoff`, `docs/WARERA_STAGE5B.md`, `NEXT_CHAT_PROMPT.md`).
**UNCOMMITTED work-in-progress (Stage 5b, 9 files)** is in the working tree: see `docs/WARERA_STAGE5B.md` and `docs/handoff/WIP_FILES.txt` (paths + sha256). Do not discard it and do not commit it until Stage 5b is finished and tested.

### Packages (`packages/`)
| Package | Role |
|---|---|
| `core` (`@aon/core`) | pure logic: ranks, builds (AoN `builds.ts`, WarEra `builds-warera.ts`), verification, sync decisions, neutral roster/profile types (`roster.ts`), damage guard, custom positions (WIP) |
| `aon-client` (`@aon/client`) | AoN API client — UNTOUCHED (re-exports the neutral types from core) |
| `warera-client` (`@warera/client`) | NEW: transport, shared rate limiter, batching, cache, cursor pagination, strict mappers, `WareraVerificationSource`, `WareraGameData` (the sync engine's game port) |
| `db` (`@aon/db`) | PostgreSQL schema/migrations (additive, forward-only, 0001–0019 committed, 0020 WIP), repos, audit |
| `sync` (`@aon/sync`) | member/guild sync engine (grant/revoke/unknown), ports |
| `bot` (`@aon/bot`) | Discord bot, verification tickets, messages (EN/AR) |
| `web` (`@aon/web`) | dashboard (Fastify + vanilla JS, EN/AR/RTL) |

## 3. Owner decisions (stated by the owner — not assumptions). Never re-ask.
- **D1** verification: random code placed in a company name, valid **10 minutes** (renaming is free); AoN hashing/locks/limits kept (10 checks, 20 s apart, 8 attempts/day). Display prefix **`WAR`** (approved), salt `warera-verify:v1`.
- **D2** the 17 AoN damage ranks unchanged; input = `stats.damagesCount` of `user.getUserLite`.
- **D3** military units: only two roles, Unit Owner (`mu.user`) and Unit Commander (`mu.roles.commanders`).
- **D4** builds War/Economy/Hybrid (70 % rule, triangular cost L(L+1)/2, budget = `leveling.totalSkillPoints`). War = attack, criticalChance, criticalDamages, armor, precision, dodge, health, hunger, lootChance. Economy = companies, production, management, energy. **Stamina is excluded**: level 0 ignored; level > 0 only records `stamina_invested` for review, never disables the classification. Prestige > 0 / unknown invested skill / inconsistent points ⇒ `insufficient` (no role change). No more confirmation about skills.
- **D5** government roles via dashboard: standard title vacant in a COMPLETE government ⇒ revoke from the previous holder. `chiefOfStaff` and `advisor` count as Ministers (all 7 titles do) and can each also have their own Discord role. Custom positions: ≥1 holder ⇒ proven; ZERO holders ⇒ UNKNOWN (API cannot tell vacant/deleted/renamed) ⇒ no revoke, mapping not deleted, clear admin warning; failed/incomplete data ⇒ UNKNOWN. Mapping deletion is manual. Discord role deletion only if the bot created it for that mapping, no other mapping uses it, no privileged permission, no members the bot does not manage; NEVER an administrator-selected role.
- **D6** shared request budget ≈80 units/min, header-driven limiter, protection against HTTP 429.
- **Damage guard**: a stored damage higher than the new value is never an automatic reset: UNKNOWN + audit; an explicit, audited ADMIN action re-accepts the baseline (implemented: API + dashboard button).
- **Company reuse guard**: a company backing an active proven link cannot prove another player (kept; owner confirmed).
- Neutral types in core: done in Stage 5 (owner's condition satisfied). Dashboard look and function must stay; add WarEra features without breaking AoN ones. Do not touch AoN repo/DB; no real-server syncs.

## 4. Completed stages and test results (last full runs)
| Stage | Result |
|---|---|
| 0 baseline (AoN, sandbox) | core 147, aon-client 74, db 193, sync 237+1 skipped, bot 156, web 332+72, typecheck OK (`docs/WARERA_BASELINE.md`) |
| 2 `@warera/client` | 152 tests then; 211 now (`docs/WARERA_CLIENT_PLAN.md`) |
| 3 | `docs/WARERA_STAGE3.md` |
| 4 | `docs/WARERA_STAGE4.md` |
| 5 | `docs/WARERA_STAGE5.md` |
Totals at commit 5b6ec61 (before the WIP): core 215 · @warera/client 211 · @aon/client 74 · db 204 · sync ≈268 + 1 skipped (passes on real PostgreSQL) · bot 158 · web 408 (`ui.test.ts` 72 with `--pool=threads`) · `npm run typecheck` exit 0 on 7 workspaces.
Mutation checks were run for each stage's key rules (injected faults all detected except one equivalent mutant).

## 5. Current stage and exact stopping point
**Stage 5b (custom government positions) is partially implemented and uncommitted.** Done: core module (45 tests), migration 0020, db repo (untested), engine case. Not done: db repo tests, engine tests, bot-REST create/delete role, web routes, dashboard UI, regression, commit. Exact ordered list and design: `docs/WARERA_STAGE5B.md`.
Right now `packages/db/test/migrate.test.ts` has 5 failing tests (they hardcode the migration list; add `0020_custom_government_positions.sql`). Typecheck passes; core 260/260 with the WIP.

## 6. Pending decisions / open points for the owner
- None blocking 5b. Flag in the 5b report: a custom position's Discord role cannot be shared with any other mapping (my choice); one mapping per position; labels ≤ 60 chars after normalisation.
- Stage 6+ will need owner specs (templates, embassy workflow). Do not invent them.

## 7. Known problems and risks
1. 429 response shape / `Retry-After` never observed (defensive handling, UNVERIFIED).
2. No raw 200 fixtures for `user.getUserSkills`, `company.getById`, `party.getById`, and no list fixture for `country.getAllCountries` (not implemented). Mappers rely on dataset summaries; first staging run must confirm.
3. Composition roots are NOT wired: `bot`/`web` entry points still construct the AoN client. Wiring `WareraClient` + `WareraGameData` + `WareraVerificationSource` is the first step of Stage 6/7. Until then nothing talks to WarEra in production paths. UI/bot texts, profile-card office labels and some strings still say AoN.
4. `playerByName` uses prefix search (≤5 hits): saturated search ⇒ `incomplete`; a pasted 24-hex player id is accepted.
5. Sync cost: full citizen scan and a full military-unit scan (no country filter in the API) per sync; results reused 2 min (`WareraGameData.listTtlMs`). Measure on staging.
6. `npm audit`: 9 untriaged vulnerabilities (2 critical). No change made.
7. `web/test/ui.test.ts` crashes the default vitest `forks` worker in the sandbox after ~20 tests but passes 72/72 with `--pool=threads` (not an assertion failure; owner has not yet confirmed on Windows).
8. PGlite-based suites are slow (~1 s/test): the sandbox kills a command after 300 s, so run suites in batches (section 10).
9. Bot test harness gives each player a distinct company id (`c-<playerId>`); the duplicate-company guard would reject a shared id.

## 8. Safety rules for sync (never weaken)
Missing/incomplete/failed/rate-limited/malformed data ⇒ UNKNOWN ⇒ no removal, no mapping/role deletion. Only remove a managed role when complete data proves the member no longer qualifies. Never touch unmanaged Discord roles; never grant privileged permissions; no destructive migrations (additive, forward-only); no secrets in code/logs/fixtures; no connection to production services.

## 9. How to verify the repository against this report
```
git branch --show-current          # warera/main
git log --oneline                  # 5b6ec61 on top (+ the docs "Handoff" commit); older hashes as in section 2
git tag                            # aon-baseline-v1, aon-final
git status --short                 # expect exactly the Stage 5b WIP files listed in docs/handoff/WIP_FILES.txt (+ nothing else)
```

## 10. Running and testing (Node 22, npm workspaces)
```
npm ci
npm run typecheck                                  # all 7 workspaces, must exit 0
cd packages/<pkg> && npx vitest run [test/<file> ...]
```
Batch the slow suites (≤ ~250 s per command): db = {builds features m3-history m5c migrate panel proxy-identity-admin company-guard damage-baseline} then {repos reservation schedule unverified-role verification-log verification}; sync = {builds features guild-sync m5c-integration m5c-roles member-sync ministers warera-engine} then {nickname panel preview proxy-identity reconcile strict-membership unverified verification-log}; web = {api arabic-review auth dashboard-resilience entity-roles-api m2b-web m3-ui m3-web} · {m4-pages m4-ui m5c-ui m5c-web panel-api panel-ui phase2-api redesign-ui verification-api damage-baseline} · {phase2-ui setup} · `ui` with `--pool=threads`. bot and core, warera-client, aon-client run whole.
The one skipped sync test (`strict-membership`) needs a real PostgreSQL: `TEST_DATABASE_URL=postgres://<throw-away superuser URL> npx vitest run test/strict-membership` (never a production DB). Windows PowerShell: `$env:TEST_DATABASE_URL="..."; npm test -w @aon/sync`.
Environment template: `.env.example` (WarEra: separate DB URL, Discord app, `WARERA_API_BASE_URL`, `WARERA_RATE_BUDGET_PER_MIN=80`).

## 11. What to do after receiving the project (in order)
1. Read this file, `NEXT_CHAT_PROMPT.md`, `docs/WARERA_STAGE5B.md`, `docs/research/DESIGN_D4_D5.md` (final decisions at the end), `docs/research/MIGRATION_PLAN.md` (status table at the top).
2. Verify git state (section 9) and that the WIP files match `docs/handoff/WIP_FILES.txt`; run `npm ci` and `npm run typecheck`.
3. Continue Stage 5b from `docs/WARERA_STAGE5B.md` "NOT DONE" step 1 onward. Do NOT redo Stages 0–5 and do NOT change AoN behaviour without a demonstrated need.
4. Finish 5b with full regression, docs, ONE separate commit, and a report to the owner (Arabic). Wait for approval before Stage 6.
5. Later (needs owner go-ahead): Stage 6 = wire real clients into bot/web, WarEra texts/pickers (incl. 7 title labels), then approvals, embassy hooks, templates (specs from owner), staging test on the owner's test Discord server + real API, final rename `@aon/*` → `@warera/*`.

## 12. Documents in the repo
`docs/research/` (MIGRATION_PLAN, DESIGN_D4_D5, WARERA_API_RESEARCH, FEATURE_COMPATIBILITY, REPOSITORY_AUDIT, OPEN_QUESTIONS, REMAINING_RESEARCH — rev 4 + status updates) · `docs/probe-v3/` (REPORT.md, analysis.json, fixtures, datasets, probe scripts) · `docs/WARERA_BASELINE.md`, `WARERA_CLIENT_PLAN.md`, `WARERA_STAGE3.md`, `WARERA_STAGE4.md`, `WARERA_STAGE5.md`, `WARERA_STAGE5B.md` · `docs/handoff/WARERA_HANDOFF_v1_original.md` (original context, API findings) · AoN docs (`docs/*.md`, `README.md`) kept.
Test entity ids: Egypt `6813b6d546e731854c7ac845`, user `6a5c1e58e6be3b582b0baf3e`, company `6a681e1da0e39dcd5116cdeb`, party `6a79de6975f7e0a849585df8`, military unit `69f562f5747ceee9f38d631d`.

## 13. Explicit warning
Do not re-implement completed stages, do not rewrite working AoN code, do not change AoN behaviour unless a concrete WarEra need is demonstrated and documented, and do not skip tests to look finished. Report exactly what changed and what is unverified.

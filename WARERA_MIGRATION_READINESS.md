# WarEra Bot Migration Readiness Plan

> **M1–M3 update (2026-12-02):** This planning snapshot predates implementation. M1 foundations, M2 player profiles and M3 Party/MU/Government data foundations are implemented and locally tested. Party qualification uses configured-detail `party.getById.members[]`; MU owner uses `mu.getById.user`. No Discord role writes exist. See `WARERA_WORK_LOG.md` and the compatibility audit. M4 has not started.

Status: **M1 foundation implemented and tested locally**. No AoN source or behavior was modified, and no production DB migration or Discord deployment was performed. Source of truth for AoN behavior is the inspected repository at `D:\Abdallah\Games\Age Of Nations\aon-role-bot\aon-role-bot`; WarEra API evidence is in the companion API catalog, audit, test results, supplied samples, and saved raw JSON.

## Readiness summary

READY means the architecture or data contract is sufficiently evidenced to start that bounded work. PARTIAL means work can be designed or prototyped but production behavior depends on unresolved evidence. BLOCKED means the requested behavior cannot yet be implemented safely. NOT APPLICABLE means there is no intended WarEra equivalent.

| Feature | Status | Readiness conclusion |
|---|---|---|
| Player identification | READY | Search and profile-by-ID are observed; `userId` GET shape validated. Lookup ambiguity/username matching still needs tests before link flow. |
| Ownership verification and global account linking | PARTIAL | AoN already has robust global link/attempt machinery, and WarEra company responses expose `name` and `user`; full company-list proof and owner semantics/pagination are not yet established. |
| Country membership / citizen role | PARTIAL | Current profile `country` and paginated country list exist; only two pages tested. Completeness and “citizen” semantics are not established. |
| Player levels and experience | READY for profile display | `leveling.level`, `xp`, `totalXp` returned as numbers in full/lite profiles. Any eligibility or rank use beyond display would need separate policy. |
| Skill/build classification | BLOCKED | WarEra has a different object skill model and visible skill-point totals, but no verified equivalence to AoN’s investment-point formula, skill taxonomy, point costs, maxima, or Prestige treatment. |
| Military damage and ranks | PARTIAL | `militaryRank`, `stats.damagesCount`, and `rankings.userDamages.value` exist but are not interchangeable; source and classification thresholds are unresolved. |
| Government positions | PARTIAL | President, vice president, congress IDs, and minister records are observed. Full supported title set and whether `title`, `rights`, or arbitrary `customTitle` should map to roles are not established. |
| Party membership and positions | PARTIAL overall | Specific-party member qualification is agreed: use configured party `members[]`, regardless of inactive list. Position semantics and full country party enumeration still need validation. |
| Military unit membership / leadership | PARTIAL | `members[]` and `roles.commanders[]` are observed; role semantics/currentness and complete country lists need validation. |
| Military unit ownership role | SUPPORTED WITH ADAPTATION | Use `mu.user` as current owner. Saved post-takeover data matches it to `takeover.takenOverBy` and separates former owner/manager. Transition/reclaim timing was not observed. |
| Alliance | BLOCKED | Country has an `allianceId`; Explorer inventory lists alliance procedures, but no alliance entity or player membership/leadership sample or role specification is available. |
| Company name and owner data | PARTIAL | Company detail has `_id`, `user`, `name`; company listing returns IDs and docs describe `userId`/cursor inputs. Page completeness and `company.user` current-owner meaning need proof. |
| Discord role synchronization | PARTIAL | AoN’s generic safe reconciliation can be reused, but WarEra-specific positive/negative evidence sources are not complete enough for safe role removals. |
| Scheduled synchronization | READY for architecture; PARTIAL for API operation | Durable per-guild schedule, atomic job claims, and serial work are implemented in AoN. WarEra must add a process-wide limiter/caching and validate API-window behavior. |
| Multi-server support | READY for architecture | AoN already has guild-scoped config/data with global game-account links and transactional writers. WarEra needs a separate deployment/database and tests proving its own guild isolation. |
| Dashboard and OAuth | READY for reusable structure; PARTIAL for WarEra UI | AoN has Discord OAuth, session/CSRF/security, bilingual dashboard and administration. Entity selectors and all game-derived text/data need WarEra mapping. |
| Database patterns and migrations | READY for patterns; PARTIAL for WarEra schema | SQL migration runner, constraints, transactions, audit and repositories are strong reuse patterns. A separate WarEra database needs its own namespace/history and guild-specific approval state model. |
| Payment/subscription functionality | NOT APPLICABLE now | Explicitly excluded. No billing tables, provider integration, entitlements, or premium gates in the current scope. |

## What the AoN repository actually provides

The repository is a TypeScript npm-workspaces monorepo. It contains `packages/core` for pure classification/decision logic; `packages/aon-client` for HTTP transport and AoN-specific mapping; `packages/db` for PostgreSQL repositories and 19 forward-only migrations; `packages/sync` for guild/member reconciliation and scheduling ports; `packages/bot` for Discord commands, panels, buttons/interactions, verification and workers; and `packages/web` for Fastify APIs, Discord OAuth, sessions, and static dashboard UI. The bot process wires the Discord gateway, web service and background workers. Dependencies include TypeScript/Vitest, discord.js 14, Fastify 5, Zod 3, `pg`, PGlite tests, `@fastify/cookie`, and `tsx`; the workspace lockfile should not be copied with old package identity assumptions.

AoN’s protection model is central to reuse: API data is `ok`, `not_found`, `rate_limited`, `error`, or `incomplete`; a role decision is per managed role as `qualifies`, `not_qualifies`, or `unknown`. Only reliable negative evidence removes a mapped role. Unrelated roles are untouched; privileged/integration/managed-above-bot roles are rejected; overlapping work is serialized. These rules are evidenced in `packages/core/src/sync-decision.ts`, `packages/sync/src/member-sync.ts`, `packages/sync/src/guild-sync.ts`, the adapters/mappers, and sync tests.

Current AoN role behavior is not a generic-role scheme: country government/citizen roles, proxy nationality roles, per-party and per-unit membership roles, country-wide party leader and unit leader/owner aggregation, party-server roles and unit-server member/leader roles all use independent game facts. Country-wide mappings are scoped to configured country entities. Build roles (War/Economic/Hybrid) and military ranks are optional cross-community modules. **Difference required for WarEra:** AoN unit-server lacks a separate owner mapping; WarEra needs independent Unit Member, Unit Leader and Unit Owner qualifications, with Unit Owner sourced from WarEra `mu.user`.

AoN account verification already has a panel/button flow, unique expiring attempts, one-time code hash storage, throttling/locking, transactional link completion, global active-link uniqueness, global↔guild link materialization, legacy-link recovery/displacement rules, unlink protection and an audit/log outbox. `packages/db/src/verification-repo.ts`, `global-links-repo.ts`, `0009_global_links_verification.sql`, `packages/bot/src/verification.ts` and `packages/bot/src/handlers.ts` are key evidence. Its game-proof adapter is AoN-specific: WarEra should adapt the challenge/verifier boundary to a company-name code proof while preserving global link invariants.

The current AoN review queue concerns link claims/proof conflicts; it does **not** implement “ownership proven, membership awaiting approval in this one guild.” That must be modeled separately from global ownership and must not let approval in one guild imply approval in another. The requested per-guild switch, private staff destination, templated notice and approve/reject transitions need a distinct membership decision state/queue with audit and concurrency handling.

## Mapping detail

See [WARERA_FEATURE_MAPPING.md](</D:/Abdallah/Games/Age Of Nations/WarEra Role Bot/WARERA_FEATURE_MAPPING.md>) for procedure/field/type/meaning tables, where evidence is confirmed versus inferred, and the status rationale. Read the [API audit](</D:/Abdallah/Games/Age Of Nations/WarEra Role Bot/WARERA_API_AUDIT.md>) for the full capability matrix.

Key currently observed WarEra paths include:

| Domain | Procedure / observed fields | Key limitation |
|---|---|---|
| Identity | `search.searchUsers` sample returns ID strings; `user.getUserById` returns `_id`, `username`, `country`, `leveling`, `skills`, `militaryRank`, `stats`, `party`, `mu` | Search input schema and exact-match/ambiguity semantics not in OpenAPI. |
| Country list | `country.getAllCountries` returned 181 records with `_id`, `name`, `code` | One time slice, no demonstrated pagination. |
| Government | `government.getByCountryId`: `president`, `vicePresident`, `congressMembers[]`, `ministers[] {user,title,rights,customTitle?}` | Arbitrary custom display labels and rights cannot be treated as formal game positions without an owner rule. |
| Party | `party.getById`: `country`, `members[]`, `councilMembers[]`, `leader?`, `treasurer?`, `primaryWinner?` | Missing optional fields and full list filtering semantics unverified. |
| Unit | `mu.getById`: `country`, `user`, `members[]`, `roles.managers[]`, `roles.commanders[]`, optional `takeover` | Use `mu.user` as owner; commander/manager and takeover transition timing are separate facts. |
| Company | `company.getCompanies`: `items[]`; `company.getById`: `_id`, `user`, `name` | List returned no cursor for tested player; must establish complete enumeration and authoritative current owner. |
| Paging/rate | `user.getUsersByCountry`: `{items,nextCursor}`; response headers showed 100/min | Two pages only; actual global quota scope unknown, provided 200/min differs. |

## Architecture recommendation

Create a separate WarEra project/repository by copying the AoN monorepo as a starting point, renaming package identities and branding before any deployment. A clean target split is:

```text
packages/core            neutral decision/state machines; WarEra policy adapters kept out
packages/warera-client   GET tRPC transport, typed procedure inputs, response validators,
                         pagination, global limiter, cache, normalized WarEra DTO mappers
packages/db              WarEra-only migrations/repositories and durable jobs/audit
packages/sync            generic safe reconcile orchestration + WarEra-specific qualification
packages/bot             interactions, global verify challenge, per-guild membership review
packages/web             OAuth/dashboard, configuration/admin APIs, Arabic + English
```

Use a distinct WarEra PostgreSQL database and distinct credentials, bot application/token, OAuth registration, callback URL, API key secret, deployment and environment. Do not point either bot at the other bot’s DB or reuse an applied AoN migration history. Keep all `X-API-Key` access server-side. One API key means one shared API budget; rate limiting, caching, request deduplication and concurrency must be global to the WarEra process/worker fleet, not per guild. The observed 100/minute header is provisional; don’t promise hosting capacity/server count until quota scope and load are measured. Keep payment/subscription code absent.

Suggested server environment names: `WARERA_API_BASE_URL=https://api2.warera.io/trpc`, `WARERA_API_KEY` (secret, server only), `DATABASE_URL` (WarEra DB only), `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `APP_BASE_URL`, `DISCORD_OAUTH_REDIRECT_URI`, `SESSION_SECRET`, `PORT`/provider `SERVER_PORT`, `DATABASE_SSL`, and optional operational settings for shared request ceiling, cache TTL, worker polling, public game data limits. No secret belongs in public JS, URLs, logs, or per-guild settings. Validate names/defaults against the new runtime before deployment.

## Work that can start versus gated work

M1–M3 are implemented in this folder: independent package/lockfile, validated read-only client, evidence normalization, pagination and limiter, migration foundation, tri-state qualification/role planner, OAuth/CSRF/guild-isolated dashboard foundation, normalized player profiles, and Party/MU/Government data snapshots. They did not modify AoN or apply a production database migration. M4 has not started.

Production role sync remains gated for citizen-list completeness, build/rank policy, government taxonomy, alliances, and company proof. Party membership uses the approved `members[]` source; unit owner uses `mu.user`. The roadmap names remaining evidence and acceptance criteria.

## Minimal owner-intervention checklist

These are the only remaining decisions/checks that automation cannot settle on its own:

1. **Explorer schema source:** the provided Explorer route `/api` returned 404 (with and without trailing slash), and OpenAPI covers only 39 of the supplied 144 procedure names. Smallest action: provide the current working Explorer URL or a machine-readable router/schema export; no endpoint-by-endpoint samples are requested.
2. **Build-role policy:** the API gives WarEra skill levels/totals and `leveling` points but does not define an equivalent economic/hybrid/military formula or budget cost schedule. Smallest action: provide the intended three-class rule/skill grouping/threshold and how Prestige is treated, or approve a separate proposal after the exact skill fields are validated. Do not inherit AoN thresholds by default.
3. **Alliance scope:** the product brief intentionally leaves alliance structure unspecified. Smallest action: supply a role and eligibility specification (membership, leadership/ownership, shared/entity-specific roles) before alliance implementation; meanwhile it stays out of milestones.
4. **Membership approval policy:** some choices are product behavior, not API facts. Smallest action: decide Unverified-role retention and optional Pending role; whether rejoin reuses approval; whether rejection can be re-submitted and after what conditions; and reviewer authorization/audit visibility. Global link reuse and per-guild approval isolation are already clear and need no repeat decision.

API key handling, pagination completion, response semantics, error/retry behavior and full-list tests do **not** require manual endpoint-by-endpoint work: they are machine-testable when the API schema source is available, and should be added to the smoke/contract harness. A securely configured key is needed only to verify authenticated behavior if the API owner says authentication is required; no secret should be sent in chat.

## Release gate

M1–M3 isolated data foundations are implemented. Feature-complete release remains gated by live cursor completeness, current/former MU semantics, government taxonomy, country roster semantics, WarEra build policy, guild-level membership approval transitions, independent production resources, and reliability/load testing. MU owner field mapping remains `mu.getById.user`; only transfer/reclaim timing remains a follow-up. Current evidence does not support a multi-server capacity estimate.



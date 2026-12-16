# Stage 5 — sync rules: complete-or-unknown (done 2026-12-05)

## What was built
1. **Neutral types in `@aon/core`** (`core/src/roster.ts`): `PlayerProfile`, `Membership`, `Affiliation`, `GovernmentRoster/Member/Kind`, `CitizensIndex/Citizen`, `PartySummary`, `UnitSummary`,
   `citizenshipOf`, `rolesByPlayer` — moved VERBATIM from the AoN client (which re-exports them: AoN code and its 74 tests are untouched). `@aon/sync` no longer imports `@aon/client` (devDependency for tests only).
   New neutral additions: `PartyMembershipEntry {id, name, roles[]|null}`, `partiesOf(profile)`, `PlayerProfile.parties` / `.multiParty` / `.skillData`.
2. **Sync engine generalised, AoN behaviour unchanged**: party rules read memberships through `partiesOf()` (a WarEra player can be in several parties); the one-party conflict guard is skipped when `multiParty`;
   `GameData.playerProfile(userId, ProfileOptions)` lets the engine ask only for what enabled rules need (skills / country parties / specific parties / unit) — the membership re-check now passes the SAME options.
   (Bug found by the end-to-end test: the per-run cache wrapper in `guild-sync.ts` dropped the options and the damage flag; fixed and covered.)
3. **Government codes = WarEra**: standard titles `minOfDefense, minOfEconomy, minOfForeignAffairs, minOfInterior, minOfCommunication, chiefOfStaff, advisor`;
   ministerial allow-list = the five `minOf*`. Vacant standard position (complete roster, nobody holds it) => revoked from the previous holder; any failed/incomplete roster => unknown => nothing revoked.
4. **Builds**: the engine uses `classifyWareraBuild` when the profile carries `skillData` (AoN keeps `classifyBuild`). Stamina: ignored; if invested (> 0) the build is still classified AND `seen.buildReview = ['stamina_invested']` is recorded.
5. **Damage guard + admin baseline**: for games with `damageNeverDecreases` (WarEra) a lower value is UNKNOWN (rank untouched, stored baseline untouched), note `damage_regression`, audit `sync.damage_regression` (at most once per day per member, never in explain/dry-run).
   Explicit admin action `acceptDamageBaseline` (db) + `POST /api/guilds/:g/players/:u/damage-baseline` (write permission, rate limited) + a button in the player dialog (EN/AR, confirm dialog) shown only when the engine reported a regression; audit `link.damage_baseline_accepted`.
6. **`WareraGameData`** (`@warera/client/src/game-data.ts`): the sync engine's `GameData` port for WarEra (government roster, complete citizen scan, profile with parties/unit/skills, damage, country parties, country units).
   Complete lists only are reused (2 min); failures never. Unit membership with unreadable commanders / inconsistent unit => UNKNOWN. Parties: leader / treasurer / council / member roles per party.

## Files
New: `core/src/roster.ts`, `core/src/builds-warera.ts` (review flag), `warera-client/src/game-data.ts`, `warera-client/test/{game-data,e2e-sync}.test.ts`, `sync/test/warera-engine.test.ts`, `db/test/damage-baseline.test.ts`, `web/test/damage-baseline.test.ts`.
Modified: `core/src/{index,community,verification}.ts`, `aon-client/src/mappers.ts` (types now imported from core, re-exported), `sync/src/{member-sync,guild-sync,ports}.ts`, `sync/package.json`,
`db/src/guild-repo.ts` (+acceptDamageBaseline, hasRecentAudit), `warera-client/src/{mappers,index}.ts` + package.json (dev deps), `web/src/app.ts`, `web/public/{app.js,i18n.js}`,
tests carrying AoN office codes (`ministerDefense` -> `minOfDefense` etc. in 7 core/sync test files) and `core/test/ministers.test.ts`.

## Results
core 215/215 · @warera/client 211/211 (game-data 21, e2e 9) · @aon/client 74/74 · db 204/204 (+damage-baseline 6 and company-guard 5 earlier) · sync 267 + 1 skipped (passes 12/12 on real PostgreSQL) incl. 30 new WarEra engine tests ·
bot 158/158 · web 408/408 (ui.test.ts 72/72 with `--pool=threads`) · typecheck exit 0 (7 workspaces). Mutation checks: 5 engine faults (4 detected, 1 equivalent), 2 wrapper faults detected.

## Not done / open (see report)
- Composition roots (`bot`, `web` entry points) still construct the AoN client: wiring `WareraClient` + `WareraGameData` + `WareraVerificationSource` is the first step of Stage 6/7.
- Custom government positions (Stage 5b), dashboard text for WarEra titles, profile-card office labels (Stage 6).

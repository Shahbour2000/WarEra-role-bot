# Planned role features for both bots — implementation spec

Written 2026-12-28 by the assistant, from the owner's list of seven ideas dictated in Arabic on 2026-12-27, plus one measurement taken against the live game API on 2026-12-28.

This is a specification for Claude to execute, not a plan waiting for approval. Every item states the rule, the exact files, the database change, the edge cases and the tests. Nothing here is deployed: no migration applied anywhere, no branch pushed to `main`, no production change.

The seven items apply to **both bots** (Age of Nations and WarEra). Both games expose the buff state the owner asked for, under different field names; item 1 has the measurement for each.

---

## 0. Ground rules for every item

1. **Two products, one codebase.** `packages/core`, `packages/db`, `packages/sync`, `packages/web` are shared. The AoN bot is `packages/aon-client` + `packages/bot`; WarEra is `packages/warera-client` + `packages/warera-bot`. The same `packages/*` layout exists in the `AoN-role-bot` repo, which carries its own migrations (it is at `0030`; the WarEra repo is at `0028`). Every change below is made in both repos with the same code, and each repo numbers its new migrations from its own last one.
2. **Three-value evidence, always.** `qualifies` / `not_qualifies` / `unknown`. Only a trustworthy `not_qualifies` removes a role. A failed request, a rate limit, a missing field, an unreadable value or an ambiguous state is `unknown` and changes nothing. This is the rule the whole engine is built on (`packages/sync/src/member-sync.ts`, `docs/SYNC_AND_SCHEDULING.md`).
3. **Strings.** Every new user-visible string goes into `packages/web/public/i18n.js` under both `ar` and `en`, and into each of `packages/web/public/i18n-{de,es,fr,hr,id,it,nl,pl,pt-BR,ro,sv,tr}.js`. `packages/web/test/i18n-locales.test.ts` fails unless every locale carries exactly the English keys with the same `{placeholders}`.
4. **Role families that are not module-gated.** Today `moduleOf()` in `member-sync.ts` maps every kind that does not start with `party_` / `unit_` / `alliance_` to the `government` module, so a new kind is silently switched off when that module is off. Build roles already escape this by being filtered out before the module check. The new kinds in items 1 and 6 must escape it the same way: they belong to no module and are managed whenever they are configured.
5. **Anything the bot manages is a role nobody else may reuse.** Any new table of mapped roles must be added to `roleIsManagedByBot` (`packages/db/src/guild-repo.ts:95`), to the conflict query in `setUnverifiedRole` (`:109`), and to the reverse checks in the mapping writers. Otherwise the Unverified role could be set to the same Discord role and the verification flow would strip a role the bot just granted.
6. **Checks before a branch is offered for review:** `npm ci`, `npm run typecheck`, `npm test`. Each item lists the new tests it must bring.

---

## 1. Buff role and debuff role (item 1)

### 1.1 What the game does — measured, not assumed

Measured 2026-12-28 against the live public API (no player session, no account touched):

- `GET https://api2.warera.io/trpc/gameConfig.getGameConfig` returns the game's own configuration. Under `result.data.items.cocain.flatStats`:

  ```json
  { "percentAttack": 60, "buffDurationHours": 8, "debuffDurationHours": 15.5 }
  ```

  `cocain` (the pill) is the **only** entry in the whole item catalogue that carries `buffDurationHours` / `debuffDurationHours`; every other item in `items` was checked.
- The player document carries the live state. Two real profiles sampled from Egypt:
  - buff phase: `"buffs": {"buffCodes": ["cocain"], "buffEndAt": "2026-12-28T16:52:41.372Z"}`
  - debuff phase: `"buffs": {"debuffCodes": ["cocain"], "debuffEndAt": "2026-12-28T17:02:01.811Z"}`
  - profiles in neither phase have no `buffs` key at all.
- `user.getUserLite` already carries `buffs` (and `dates`), so the role costs **no extra API request**: the sync reads the lite profile anyway.
- **Age of Nations** exposes the same state on the public player profile under a different field name. `GET https://app.ageofnations.world/api/v1/players/{userId}` returns a `stimulant` object whose `percent` is **signed**: positive during the buff, negative during the after-effect (the debuff), with `endsAt` = the end of the current phase. Two real profiles compared on 2026-12-28:
  - buff: `AbuDujana` → `"stimulant": {"percent": 50, "endsAt": "2026-12-28T16:03:57.497Z"}` (3.4 h left, inside the 6 h buff), and the same player shows `"buffPercent": 50` in the leaderboard of battle `btl_4gdcgc1bqrjtuasn`;
  - debuff: `Kisuke Urahara` → `"stimulant": {"percent": -50, "endsAt": "2026-12-28T22:16:18.945Z"}` (9.6 h left, which a 6 h buff can never have), and `"buffPercent": -50` for the same player in that battle;
  - a profile in neither phase has no `stimulant` key at all (checked on dozens of profiles).
- **Age of Nations durations:** the game's own client catalogue (the item table inside `app.ageofnations.world/assets/index-*.js`) carries `cocain: {flatStats: {percentAttack: 50, buffDurationHours: 6, debuffDurationHours: 12}}` — +50 % for 6 h, then −50 % for 12 h, exactly as the owner described. `/api/v1/game` and `/api/v1/market` do not carry item durations, so the client catalogue is the source; the role code does not need the numbers anyway.
- The AoN client already fetches that endpoint: `AonClient.playerProfile` (`packages/aon-client/src/client.ts:102`) reads `GET /players/{id}`, so `stimulant` is already in the payload and the mapper drops it today. No extra request.
- Cross-checks, all agreeing: `https://warera.wiki/en/items/pill` (+60 % for 8 h, then −60 % for 15.5 h), the official patch notes `v.0.25.1-beta` ("Debuff duration reduced from 16h to 15.5h"), and the game's own guides on warera.io.

So the numbers are: **buff 8 hours at +60 % attack, then debuff 15.5 hours at −60 % attack** — 23.5 hours from taking the pill.

The implementation does **not** hard-code those numbers. The role follows `buffEndAt` / `debuffEndAt`, so a future rebalance changes nothing in the code. The durations matter only for the staleness discussion in 1.4.

### 1.2 The rule

Two new role kinds, `buff` and `debuff`, one Discord role each per server, forming **one exclusive group** like the military-rank group: a member holds at most one of the two, and a member in neither phase holds neither.

Evidence for one member, from the profile:

| Game state | `buff` | `debuff` | why |
|---|---|---|---|
| `buffs` absent or null | `not_qualifies` | `not_qualifies` | the game omits the object when nothing is running: a definite answer |
| `buffCodes` non-empty and `buffEndAt` parses and is in the future | `qualifies` | `not_qualifies` | |
| `buffCodes` non-empty and `buffEndAt` in the past | `not_qualifies` | (as computed) | the phase is over |
| `debuffCodes` non-empty and `debuffEndAt` in the future | `not_qualifies` | `qualifies` | |
| codes present but the end timestamp missing or unparseable | `unknown` | `unknown` | `buff_end_unreadable` |
| both phases provably active at the same time | `unknown` | `unknown` | `buff_state_conflict`, plus a `notes` entry. Never seen; do not guess which one wins |
| profile failed / rate limited / deleted | `unknown` | `unknown` | `profile_<status>` |

Per game, the adapter maps its own payload into that one model:

- **WarEra:** `buffs.buffCodes` + `buffEndAt` → `buff`; `buffs.debuffCodes` + `debuffEndAt` → `debuff`; no `buffs` object → both `inactive`.
- **Age of Nations:** one `stimulant` object. `percent > 0` → `buff` active with `endsAt`; `percent < 0` → `debuff` active with `endsAt`; absent or null → both `inactive`; present with an unreadable `endsAt`, or `percent === 0` → both `unknown`. One object means exactly one phase: the game allows one stimulant at a time and its own client derives the phase from the sign of `percent`.

Time is compared against `ctx.now()`, the same clock the rest of the engine uses, never `Date.now()` inside a pure function: the decision function stays pure and testable.

Nothing else changes: the two kinds are offered on **all four** server types and are independent of `modules`.

### 1.3 Files

- `packages/db/migrations/00XX_buff_debuff_roles.sql` (next free number per repo)
  - re-create `role_mappings_kind_check` with `'buff','debuff'` added to the current list (copy the list from `0026_unit_owner_role.sql` verbatim and append; the CHECK only ever grows);
  - `CREATE UNIQUE INDEX role_mappings_one_per_buff_state ON role_mappings (guild_id, kind) WHERE kind IN ('buff','debuff');`
  - `CREATE UNIQUE INDEX role_mappings_buff_role_unique ON role_mappings (guild_id, discord_role_id) WHERE kind IN ('buff','debuff');`
- `packages/core/src/community.ts` — add `'buff','debuff'` to `KINDS_BY_TYPE` for `general`, `country`, `party`, `military_unit`; keep them out of `party`/`unit` module grouping by naming them plainly (`buff`, `debuff`).
- No product flag: both games expose the state, so `buff` and `debuff` are offered on every server type of both bots (`customPositions` stays WarEra-only, it is a different question).
- `packages/core/src/roster.ts` — `PlayerProfile` gains
  ```ts
  /** The stimulant's two phases, mapped by each game's adapter (WarEra: `buffs`; AoN: `stimulant`). Absent = the adapter did not read it. */
  buffs?: { buff: BuffPhase; debuff: BuffPhase };
  ```
  with `type BuffPhase = { state: 'active'; endsAt: Date } | { state: 'inactive' } | { state: 'unknown'; reason: string }`.
- `packages/core/src/buffs.ts` (new, pure) — `evaluateBuffRoles({ buffs, now }): { buff: RuleEvaluation; debuff: RuleEvaluation }`-shaped helper (no Discord, no DB), so the dashboard preview and the engine share one rule.
- `packages/warera-client/src/mappers.ts` — `mapUserLite` reads `buffs`: `buffCodes` / `buffEndAt`, `debuffCodes` / `debuffEndAt`. A non-empty code list with a missing/unparseable end is `unknown`; a null/absent object is `inactive`; an empty list is `inactive`. Accept ISO strings only (`Date.parse` must produce a finite number).
- `packages/warera-client/src/game-data.ts` — pass `buffs` into the `PlayerProfile` it builds in `playerProfile()`.
- `packages/aon-client/src/mappers.ts` — `extractPlayerProfile` reads `stimulant` into the same model: the sign of `percent` decides the phase, `endsAt` the end, a missing key means neither phase.
- `packages/sync/src/member-sync.ts`
  - add the two kinds to the "never module-gated" set (they are filtered out of `enabled` before the `cfg.modules[moduleOf(...)]` check, and evaluated separately, like `build_*`);
  - `needProfile` must include them;
  - in `computePlan()`, push the two evaluations from the shared helper;
  - the exclusive group falls out of the evidence (both can never be `qualifies`); the `unknown` case changes nothing.
- `packages/web/public/app.js` — a new group on the roles page (`grp_buff`) with the two kinds, or a card on the country-roles page for country servers and on the roles page for the rest. Simplest: keep it on the **roles** page, in its own group, for every type.
- `packages/web/public/i18n.js` + every locale — `k_buff`, `k_debuff`, `grp_buff`, one hint line.

### 1.4 Edge cases

- **Staleness.** There is no timer: the role changes at the next sync. With the current 3-hour minimum a buff can end and the role survive up to three hours, which defeats the purpose. Item 2 (30-minute interval) is what makes this usable; at 30 minutes the worst case is half an hour. Anything tighter needs a real mechanism, not a shorter interval: store the next phase end on `account_links` (`buff_ends_at`, `debuff_ends_at`) and let the scheduler claim those members for a single-member sync when the timestamp passes. That is **phase 2** and is an owner decision (see §9).
- A member who is debuffed and then takes another pill: `buffCodes` returns and the debuff ends — the API is the truth, nothing to do.
- A member the bot cannot read (profile error) keeps whatever they hold. Never strip a role because the game did not answer.
- The buff role is a *state* role like a rank: a member who is buffed but has no Discord role mapped for `buff` gets nothing and the sync reports it, exactly like an earned rank with no role.

### 1.5 Tests

- `core/test/buffs.test.ts` — every row of the table in 1.2, both phases, boundary at `now === endsAt` (equal is **over**: the phase ended), unparseable timestamps, conflict.
- `warera-client/test/mappers.test.ts` — the two real payloads from 1.1 as fixtures, plus `buffs: null` and a codes-without-end payload.
- `sync/test/buff-roles.test.ts` — grant, swap buff → debuff, removal when the phase ends, nothing on a failed profile, nothing when only one of the two roles is configured, and no interference with ranks / builds / citizen roles.
- `db/test/roles.test.ts` — the two unique indexes (two `buff` rows refused, one Discord role for `buff` and `debuff` refused).

### 1.6 Acceptance

Two roles exist on every server type, only one is ever held, they follow the live pill phase, and a player in neither phase holds neither.

---

## 2. Sync every 30 and every 60 minutes (item 2)

### 2.1 The rule

Add `30` and `60` minutes to the allowed automatic-sync intervals, next to the existing 3 / 6 / 12 / 24 hours. Nothing else about scheduling changes: the schedule still lives in `guilds.next_sync_at`, still claims atomically, still re-anchors on a change.

### 2.2 Files

- `packages/db/migrations/00XX_sync_intervals_30_60.sql`
  ```sql
  ALTER TABLE guilds DROP CONSTRAINT guilds_sync_interval_allowed;
  ALTER TABLE guilds ADD CONSTRAINT guilds_sync_interval_allowed
    CHECK (sync_interval_minutes IN (30, 60, 180, 360, 720, 1440));
  ```
  Forward-only, no data change: every stored value stays valid.
- `packages/db/src/guild-repo.ts:317` — `SYNC_INTERVALS_MINUTES = [30, 60, 180, 360, 720, 1440]`. The re-anchor logic (`max(last scheduled run + interval, now + 5 min)`) needs no change.
- `packages/web/src/app.ts:336` — the settings schema currently accepts `z.union([z.literal(3), z.literal(6), z.literal(12), z.literal(24)])` on `syncIntervalHours`. Keep hours as the wire format and allow `0.5` and `1` as well.
- `packages/web/public/app.js:1094` — the interval `<select>` is built from `[3, 6, 12, 24]`; make it `[0.5, 1, 3, 6, 12, 24]` with a label map `{0.5: 'sy_every_30m', 1: 'sy_every_1', 3: 'sy_every_3', 6: 'sy_every_6', 12: 'sy_every_12', 24: 'sy_every_24'}` (the overview line at `:300` and the sync page at `:1108` use `sy_every_<hours>`; route them through the same map).
- `packages/web/public/i18n.js` + every locale — `sy_every_30m`, `sy_every_1`.
- `docs/SYNC_AND_SCHEDULING.md` — the allowed set, and the capacity note below.

### 2.3 Capacity — the reason this is not just a dropdown

The game reports `ratelimit-limit: 100`, `ratelimit-policy: 100;w=60`; the process paces itself at `WARERA_API_BUDGET_PER_MINUTE` (default 80, `packages/warera-bot/src/config.ts:19`). One member costs 1 request for the lite profile, up to 3 more when build roles (skills), unit membership or a party lookup are needed; country-level lists are fetched once per run (`memoizeCountryData` in `packages/sync/src/guild-sync.ts`). Guilds are synced **one at a time** because that budget is shared.

So a 30-minute interval fits roughly `30 × 80 / 3 ≈ 800` member-reads, and in practice fewer because a big server also pays for its citizens list and party/unit lists. Therefore:

- the sync page must show a warning when the chosen interval cannot cover the server's active link count (`activeLinks × 3 > intervalMinutes × budget`), with the numbers, and let the administrator save anyway;
- the claim model already degrades safely: a run that overruns advances `next_sync_at` from the last scheduled slot, so a long run causes one catch-up run, not a pile of them (`claimDueGuilds`);
- a failed run is retried within 30 minutes; at a 30-minute interval that equals the interval, so the retry must not be able to starve the next slot. Verify `scheduleRetry` cannot set `next_sync_at` earlier than the claimed slot (it does not today; add a test that pins it).

### 2.4 Tests

- `db/test/schedule.test.ts` — 30 and 60 accepted, 45 and 0 refused by the constraint; re-anchor still monotonic; a retry never moves a guild ahead of its claimed slot.
- `web/test/config.test.ts` / settings API test — `syncIntervalHours: 0.5` accepted, `0.25` and `2` refused, `0.5` round-trips as 30 minutes.
- i18n parity test covers the two new keys automatically.

### 2.5 Acceptance

An administrator can pick every 30 minutes or every hour; the stored value is 30 / 60 minutes; the dashboard warns when the server's size does not fit.

---

## 3. A player who has not opened the game for a month (item 3)

### 3.1 The rule

When a linked player's last login is **30 days old or older**:

- if the server has the Unverified role configured (`guilds.unverified_role_enabled` and `unverified_role_id`, migration `0013`), the player loses the citizen role and receives the Unverified role;
- if the server has no Unverified role, the player loses the citizen role only.

"Citizen role" here means the server's own-country citizen mapping (`role_mappings.kind = 'citizen'` with `game_ref = ''`), and the proxy-country roles are untouched. The rule is one evaluation inside the member sync, so it obeys the same three-value rule: an unreadable login date is `unknown` and removes nothing.

### 3.2 Where the date comes from

- **WarEra:** `user.getUserLite` → `dates.lastConnectionAt` (ISO). Verified on two live profiles on 2026-12-28.
- **AoN:** the citizens list the engine already fetches for the citizen rule carries `lastActiveAt` per citizen (`packages/aon-client/src/mappers.ts:13-14`). `Citizen` in `packages/core/src/roster.ts` currently keeps `active` and `level` but drops `lastActiveAt`; add it (`lastActiveAt: string | null`) and fill it in the AoN mapper.

### 3.3 Files

- `packages/core/src/roster.ts` — `PlayerProfile` gains `lastConnectionAt: string | null`; `Citizen` gains `lastActiveAt: string | null`.
- `packages/warera-client/src/mappers.ts` + `game-data.ts` — read `dates.lastConnectionAt` into the profile.
- `packages/aon-client/src/mappers.ts` — read `lastActiveAt` into `Citizen` and into the profile when it is present.
- `packages/core/src/inactivity.ts` (new, pure) — `evaluateInactivity({ lastConnectionAt, now, thresholdDays: 30 })` returning `active | inactive | unknown` with a reason; a date in the future is `unknown` (clock or data problem), never `inactive`.
- `packages/db/migrations/00XX_inactive_citizen_removal.sql`
  - `ALTER TABLE guilds ADD COLUMN inactive_citizen_removal_enabled boolean NOT NULL DEFAULT false;`
  - `ALTER TABLE account_links ADD COLUMN inactive_unverified_at timestamptz;` — the provenance marker: the bot only ever removes an Unverified role **it** granted for inactivity.
- `packages/db/src/guild-repo.ts` — read the switch into `GuildConfig`; add it to the settings whitelist and the settings view.
- `packages/sync/src/member-sync.ts` — after the citizen evaluation, when the switch is on and the evidence says inactive:
  - the citizen mapping becomes `not_qualifies` with `why: 'inactive_30d'`;
  - if the Unverified role is configured and assignable, add it and set `inactive_unverified_at`; if it is not assignable, still remove the citizen role and report `unverified_not_assignable`;
  - when the player becomes active again, remove the Unverified role **only if** `inactive_unverified_at` is set, and clear the marker; the citizen rule then grants the citizen role again in the same pass;
  - the marker is written through `recordLinkSync`-style persistence, not by a second ad-hoc update.
- `packages/web/public/app.js` + i18n — one switch on the verification page next to the Unverified role setting, with the rule spelled out.

### 3.4 Edge cases

- No citizen role configured: nothing happens, and the sync reports `inactive_no_citizen_role` (the rule is about the citizen role, not about punishing people).
- Unverified role enabled but equal to a role the bot manages: `setUnverifiedRole` already refuses that, so this cannot be saved.
- The player is inactive **and** their citizenship cannot be read: `unknown` wins, nothing is removed.
- The player leaves and rejoins the server: the marker dies with the link.
- An unlink removes the roles the bot granted, including the Unverified role it added (it is in `managed_role_ids` once added).
- The 30-day threshold is fixed in code, not per server: the owner asked for one month.

### 3.5 Tests

- `core/test/inactivity.test.ts` — 29 days / 30 days / 31 days boundaries, missing and malformed dates, future dates.
- `sync/test/inactivity.test.ts` — citizen removed and Unverified added; citizen removed with no Unverified configured; nothing on unknown; the Unverified role is **not** removed on reactivation when the bot did not grant it; it is removed when it did; the switch off means no change at all.
- `db/test/unverified-role.test.ts` — the new column and switch round-trip.

### 3.6 Acceptance

With the switch on, a linked member who has not logged in for 30 days loses the citizen role (and wears Unverified where the server uses it), and gets both back on their next login after a sync.

---

## 4. Military ranks and build roles only for members (item 4)

### 4.1 The rule

Military ranks, the three build roles and (item 6) level roles are granted only to a player who belongs to the community the server is:

| Server type | Gate |
|---|---|
| country | citizen of the server's own country (the complete citizens list) **or** a national of a configured proxy country (the profile's current `countryId` is one of the `proxy_citizen` mappings) |
| party | member of the server's party (`profile.party` / `parties` contains `cfg.partyId`) |
| military unit | member of the server's unit (`profile.unit.id === cfg.unitId`) |
| general | see §9 — proposed: no gate (today's behaviour) |

Evidence mapping: gate `qualifies` → the rank / build / level rules decide as they do today; gate `not_qualifies` → every rank role, every build role and every level role becomes `not_qualifies` (so an existing one is removed); gate `unknown` → they all become `unknown` and nothing changes.

This changes behaviour for real servers: a foreigner who was linked and held a rank loses it at the next sync. That is the owner's intent ("ما تتديش غير للمواطن"), and it is the same remove-and-add pass the engine already does for offices.

### 4.2 Files

- `packages/core/src/membership-gate.ts` (new, pure) — `membershipGate({ cfg, profile, citizens, proxyCountryIds })` returning a `RuleEvaluation`-compatible verdict with a `why` (`not_citizen`, `not_proxy_national`, `not_party_member`, `not_unit_member`, `citizens_unavailable`, `profile_unavailable`).
- `packages/sync/src/member-sync.ts`
  - compute the gate once in `computePlan()`, after the lookups;
  - `needCitizens` must become true when `rankRoles.length > 0` or `buildMaps.length > 0` or level roles exist on a country server (today it is only true for a citizen mapping);
  - apply the gate to the build block, to the rank block (`evaluateRankRules` output is overridden to `unknown` / `not_qualifies` when the gate is not `qualifies`) and to the level block;
  - the demotion clock (`rankBelowSince`) must not start while the gate is `unknown`.
- `packages/web/public/app.js` + i18n — one line under the ranks page and the builds page stating the rule, so an administrator is not surprised when a role disappears.

### 4.3 Edge cases

- Proxy countries are exactly the configured `proxy_citizen` mappings; a server with none has no proxy allowance.
- A party server whose `cfg.partyId` is empty cannot evaluate the gate: `unknown`, nothing changes, and the settings page already refuses that state.
- A member whose profile fails keeps everything (`unknown`).
- The gate never touches government, party, unit, embassy, Unverified or buff roles.
- A country server whose citizens list is incomplete (a failed page) is `unknown` — it must never strip a rank because a page 429'd.

### 4.4 Tests

- `core/test/membership-gate.test.ts` — each server type × qualifies / not_qualifies / unknown, proxy allowed and not allowed, missing configuration.
- `sync/test/membership-gate.test.ts` — a foreigner with a rank and a build role loses both in one pass; a party-server member keeps them; a member of another party loses them; unknown keeps everything; the demotion clock does not start under `unknown`; government roles untouched.

### 4.5 Acceptance

On a country server, only citizens and proxy nationals hold ranks, builds and level roles. On a party server only members of that party. On a unit server only members of that unit.

---

## 5. An embassy grant removes the Unverified role (item 5)

### 5.1 The rule

When an embassy authorization is granted — the moment the ambassador role is actually added — the server's Unverified role is removed, even though the member is receiving a role. Nothing changes when the application is opened, submitted or reviewed: only the grant acts.

### 5.2 Files

- `packages/sync/src/embassy.ts` — `grantEmbassyAccess()` (`:315`). After the role add succeeds (and after the channel access is recorded), call the existing `removeUnverifiedRole` from `packages/sync/src/unverified.ts` with `{ guildId, userId, syncOk: true, actor: 'embassy-grant' }`, and store its outcome on the authorization row (new jsonb column `unverified_outcome` in the same migration as 5.3, or reuse the grant-details column if one exists in migration `0022`/`0023`).
- A failure of the removal is **not** a failure of the grant: the member already has the ambassador role, so a failed removal is a warning in the authorization record plus an audit event (`embassy.unverified_removal_failed`), and the lifecycle retry may try again.
- `completeEmbassyApplication()` already ends in `grantEmbassyAccess()` (`:396`), so one place covers both the automatic and the reviewed path. Do not add a second call site.
- `packages/sync/src/embassy-lifecycle.ts:113` already restores the role on revocation; the two must stay symmetric (restore only when the member has no verified account in this server — already the rule there).

### 5.3 Edge cases

- The Unverified role is not configured: `removeUnverifiedRole` returns `disabled` and nothing happens.
- The role is not assignable/removable (above the bot, deleted): reported, the grant stands.
- The member is also being verified in the same flow: verification's own removal may already have taken it; the second call is idempotent (`absent`).
- A grant that is retried after a Discord failure must not double-audit; the outcome is written once, on success.

### 5.4 Tests

- `sync/test/embassy-grant-unverified.test.ts` — grant removes the role; a configured-but-unassignable role leaves the grant `ok` with a warning; no role configured changes nothing; revocation still restores it; a repeated grant is idempotent.
- `db/test/embassies.test.ts` — the outcome column round-trips.

### 5.5 Acceptance

A newly granted ambassador never keeps the Unverified role, and a revoked one gets it back under the existing rules.

---

## 6. Level roles (item 6)

### 6.1 The rule

One Discord role per level band, the highest band the player's level reaches, exclusive:

| Player level | Role |
|---|---|
| below 10 | none |
| 10–14 | level 10 |
| 15–19 | level 15 |
| 20–24 | level 20 |
| 25–29 | level 25 |
| 30–34 | level 30 |
| 35–39 | level 35 |
| 40–44 | level 40 |
| 45–49 | level 45 |
| 50 and above | level 50 |

Only the earned band's role is held; every other configured level role is removed in the same pass. A band with no Discord role mapped grants nothing (never a neighbouring band's role). Levels are gated by item 4.

### 6.2 Files

- `packages/db/migrations/00XX_level_roles.sql`
  ```sql
  CREATE TABLE level_roles (
    guild_id        text NOT NULL REFERENCES guilds(guild_id) ON DELETE CASCADE,
    level           integer NOT NULL CHECK (level IN (10,15,20,25,30,35,40,45,50)),
    discord_role_id text NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (guild_id, level),
    UNIQUE (guild_id, discord_role_id)
  );
  ```
  The fixed level list lives in the CHECK on purpose: the owner's ladder has exactly these nine rungs, and a tenth would be a new decision, not a typo.
- `packages/core/src/levels.ts` (new, pure) — `LEVEL_THRESHOLDS = [10,15,20,25,30,35,40,45,50] as const` and `computeLevelRole(level, roles)` → `{ status: 'ranked', level } | { status: 'unranked' } | { status: 'unknown', reason }`, mirroring `computeRank` in `packages/core/src/ranks.ts` (strict number, whole number, `0 ≤ level`, missing → `unknown`).
- `packages/db/src/level-roles-repo.ts` (new) — `getLevelRoles(db, guildId)`, `saveLevelRoles(db, guildId, roles, actor)` under `lockGuild`, with the same conflict checks the ladder has: a Discord role used twice refused, a role already used by a mapping / rank / Unverified role refused.
- `packages/db/src/guild-repo.ts:95` and `:109` — add `level_roles` to `roleIsManagedByBot` and to the `setUnverifiedRole` conflict query; and refuse a level role that is already a mapping / rank role in the save path.
- `packages/sync/src/member-sync.ts` — `SyncContext` gains `levelRoles: readonly { level: number; discordRoleId: string }[]`; the group is evaluated like the ranks (one target, everything else `not_qualifies`, `unknown` on a missing level), added to `managed`, and gated by item 4.
- `packages/sync/src/guild-sync.ts:69` — load it in `loadContext` next to `ladder`.
- `packages/web/src/app.ts` — `GET` / `PUT /api/guilds/:g/level-roles` (owner-level not required: a trusted bot administrator may edit them, like ranks), returning the nine levels with the mapped role or `null`.
- `packages/web/public/app.js` + i18n — a `levels` page in the roles nav group: nine rows, each with the level, the band, a role picker and a "remove" action; plus the rule line.
- `packages/bot/src/profile-card.ts` — optional: show the level band next to the build class. Not required by the owner; skip unless it costs nothing.

### 6.3 Edge cases

- Level missing or malformed on the profile: `unknown`, no change (the build classifier already treats the same field this way).
- Level above 50: the level-50 role.
- Level exactly 10, 15, 50: the band it starts (`>=`).
- A player who drops below a band (a level cannot fall in either game, but data can be wrong): the ladder is exclusive, so the role follows the computed band; the same "untrusted data changes nothing" rule applies.
- Nine bands with no roles mapped: nothing is managed, the sync says so.

### 6.4 Tests

- `core/test/levels.test.ts` — every boundary (9/10, 14/15, 49/50, 120), missing/fractional/negative level, no roles mapped.
- `sync/test/level-roles.test.ts` — grant, promote (one removal + one grant), demote, unranked removes all, unknown changes nothing, gate from item 4 applies, no interference with ranks/builds.
- `db/test/level-roles.test.ts` — the CHECK on `level`, the unique Discord role, the conflicts with `role_mappings` / `military_ranks` / the Unverified role, and the guild lock.

### 6.5 Acceptance

A member holds exactly the role of their band, the old one is gone, and a non-member holds none.

---

## 7. The dashboard follows the server type (item 7)

### 7.1 The rule

The dashboard shows what the server type can actually use, and hides the rest. From the owner's list:

- **Every type:** build roles (war / economy / hybrid), military ranks, level roles.
- **Country server:** citizen, congress, government, president — plus the party and unit roles of that country, proxy countries, and the country-wide leadership roles (party leader of any party, unit leader and unit owner of any unit of that country).
- **Party server:** party members, party council, treasurer, party leader.
- **Military-unit server:** unit members, unit commanders, unit owner.
- The role-mapping page shows **only the kinds of the selected type**; the others are hidden, not merely disabled.
- The country-roles page (proxy countries, the country-wide leadership roles, per-party/per-unit membership) and the embassies page (verification and tickets) appear **only on country servers**.

Most of the kind filtering already exists: `allowedKinds()` in `packages/core/src/community.ts` drives `kindOk()` in `packages/web/public/app.js:412`. What is missing is the **navigation**: `PAGES` / `NAV_GROUPS` (`app.js:109-110`) render every page for every type, and the country-only pages load and then show an "unavailable" notice.

### 7.2 Files

- `packages/web/public/app.js`
  - the shell caches `GET /api/guilds/:g/settings` once per guild (it already calls it on several pages), and `NAV_GROUPS` is filtered through a `pagesFor(type)` map:
    - country-only: `proxy`, `embassies`, `applications`, `templates`;
    - everything else: `overview`, `setup`, `verify`, `roles`, `builds`, `ranks`, `levels`, `players`, `card`, `admins`, `sync`, `audit`, `diag`.
  - `route()` (`:80`) refuses a hidden tab: unknown or hidden tab → `overview` with a toast (`page_not_for_type`).
  - the roles page groups (`KIND_GROUPS`, `:389`) are filtered by `allowedKinds`, so a party server never shows the country group and a unit server never shows the party group. `IDENTITY_KINDS` (`country_party_president`, `country_unit_leader`, `country_unit_owner`) stay on the country-roles page, which is country-only by the rule above.
  - the levels page (item 6) is in the `nav_roles` group.
- `packages/web/public/i18n.js` + every locale — `tab_levels`, `nav_levels` label, `page_not_for_type`, and the group headings that are new.
- `packages/web/test/m4-pages.test.ts` / a new `dashboard-by-type.test.ts` — per type: the nav lists exactly the expected tabs; a hidden tab URL falls back to the overview; the roles page shows only the type's kinds.

### 7.3 Edge cases

- A server whose type changes while a page is open: the next render re-reads the settings and drops the page.
- A legacy `alliance` server type (not configurable any more): treat it like `general` for navigation and keep the existing "alliance not supported" notice.
- Deep links in messages already sent (a link to `#/g/<id>/embassies` on a party server) must not 404: they fall back with a clear toast.
- Hiding a page must not delete or change any configuration on it; the data stays, only the entry point is hidden.

### 7.4 Acceptance

A party server's sidebar has no country or embassy pages, a unit server shows only unit roles, and a country server sees everything the owner listed.

---

## 8. Order of work

One item per branch, one migration per item, each branch green on `npm run typecheck && npm test` before it is offered for review, and never pushed to `main`.

1. **Item 5** — smallest, isolated, no schema risk beyond one column.
2. **Item 2** — unblocks item 1's usefulness and is a two-line change plus tests.
3. **Item 1** — the buff roles (needs item 2 to be honest about timing).
4. **Item 3** — inactivity, with its provenance marker.
5. **Item 4** — the membership gate; it changes existing behaviour, so it lands after the additive items.
6. **Item 6** — level roles (new table, new page).
7. **Item 7** — navigation and the last page; it depends on item 6's page existing.

Items 3 and 4 both change what a member loses at a sync. Land them separately so the owner can watch one behaviour change at a time on the real servers.

---

## 9. Open decisions for the owner

1. **Item 3 default.** Should the inactivity rule be **on** for existing servers (roles start disappearing at the next sync) or **off** until an administrator enables it? The spec ships it off.
2. **Item 1 timing.** Is "the role follows the next sync, at worst 30 minutes late" enough for the war-time ping, or is the phase-2 expiry re-sync (a single-member sync at `buffEndAt`) wanted? The spec ships the simple version.
3. **Item 4 on general servers.** A `general` server has no country, party or unit, so the gate cannot be evaluated. Proposed: no gate there. Confirm.
4. **Item 6 ladder.** The nine bands are fixed exactly as dictated. Confirm that no band may be added, removed or re-thresholded per server.
5. **Item 2 limit.** Allow 30 minutes everywhere with a size warning, or refuse 30 minutes on a server whose linked members cannot be read within the budget?

---

## 10. What was checked and what was not

- Checked live on 2026-12-28, WarEra: the item configuration (the pill's 8 h / 15.5 h / 60 %), the shape of `buffs` in two real profiles (one in each phase) and in profiles with none, and that `user.getUserLite` carries both `buffs` and `dates.lastConnectionAt`.
- Checked live on 2026-12-28, Age of Nations: `GET /api/v1/players/{userId}` for a player in the buff phase (`stimulant.percent` +50, 3.4 h left) and one in the after-effect (`percent` −50, 9.6 h left), the same two players' `buffPercent` (+50 / −50) in the leaderboard of battle `btl_4gdcgc1bqrjtuasn`, the absence of `stimulant` on profiles in neither phase, the `cocain` entry in the game's own client catalogue (50 % / 6 h / 12 h), and that the AoN client already calls that endpoint for the profile.
- Checked in the repository at `main` = `e619c08`: the file paths, the engine's evaluation points, the role-kind CHECK constraint, the interval constraint, the settings schema, the nav structure, and the Unverified-role guards named above.
- Not checked: anything against real Discord, a real deployed dashboard, or a real scheduled run. No migration in this document has been applied anywhere, and no branch has been pushed.

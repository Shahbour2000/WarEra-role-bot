# WarEra Role Bot — runtime architecture, evidence levels and limitations

Branch `warera/integration` (baseline: the latest Age of Nations archive, Phases 4–6.1, tag `aon-latest-baseline`).
Every statement below is labelled with how it is known. **Nothing in this repository has been run against a real Discord server or the live WarEra API.**

## 1. Two independent products, one shared engine

| | AoN | WarEra |
|---|---|---|
| entry point | `packages/bot/src/main.ts` | `packages/warera-bot/src/main.ts` (`npm run start:warera`) |
| game client | `@aon/client` | `@warera/client`: `WareraGame` = `WareraClient` + `WareraGameData` + `WareraVerificationSource` |
| environment template | `packages/bot/.env.example` | `packages/warera-bot/.env.example` |
| image | the AoN repository's own image | `Dockerfile.warera` (the root `Dockerfile` is the same image) |

`runBot()` (`packages/bot/src/run.ts`) is the former AoN `main()`, parameterised by `{product, adoptExistingDb, label, brand, cfg, game}`. There is no `GAME=` switch: a process is one product.

### Product profiles (set once at startup by the entry point; the default is always Age of Nations)
| Profile | AoN (default) | WarEra |
|---|---|---|
| Brand (`core/brand.ts`) | "Age of Nations" / "AoN Role Bot", player page `app.ageofnations.world/player/{id}` | "WarEra" / "WarEra Role Bot", **no player-page link** (no verified WarEra page exists) |
| Office codes (`core/office-codes.ts`) | `ministerDefense`, `ministerEconomy`, `ministerForeignAffairs` | the 7 WarEra titles (`minOfDefense`, …, `chiefOfStaff`, `advisor`); custom government positions enabled |
| Verification (`core/verification.ts`) | `AON-` codes, 30 min, salt `aon-verify:v1`, no duplicate-company guard | `WAR-` codes, 10 min, salt `warera-verify:v1`, duplicate-company guard on |

### Database product identity (`db/src/product-identity.ts`)
Runs **before any migration**. Read-only probe first; claiming happens in one transaction under an advisory lock (nothing is created if the start is refused).
Marker equal → continue; other product → refuse; no marker + empty database → claim; no marker + non-empty database → WarEra refuses, AoN adopts (its databases predate the marker).
Note for AoN operators: the first AoN start after this release adds one small table, `product_identity`.

## 2. Data flow (WarEra)
```
Discord bot / Dashboard / Sync engine / Embassy+applications
        └─ WareraGame ─┬─ WareraGameData ── governmentRoster, countryCitizens, playerProfile, playerAllTimeDamage,
                       │                     countryParties, countryUnits, allUnits
                       ├─ WareraVerificationSource ── playerByName, playerCompanies
                       └─ playerCard, searchUnits, entityName, unitOwner, http.stats
        WareraClient: shared limiter (80/min default), TTL cache, retry, cursor paging, strict mappers → https://api2.warera.io/trpc
```
Fail-safe contract everywhere: missing, incomplete or failed data = UNKNOWN = no role is granted or removed.

## 3. Implemented (code exists and is wired to the WarEra runtime)
Own entry point and configuration (no `AON_*` is ever read); database identity guard; verification by company name (ID or username → companies → code in a company the player owns; unreadable company ⇒ incomplete, never a verdict);
government roster, citizens, party and unit roles (member / leader / treasurer / council / commander / owner), per-unit owner role `unit_owner` (migration 0026), custom government positions (migration 0025),
damage ranks from the all-time total with a regression guard, War/Economy/Hybrid classification from skill points, player card, unit search and entity names for the dashboard, diagnostics counters,
branding of messages / slash-command text / card footer / dashboard text assets, embassy and application engines (inherited from AoN, with WarEra office codes), multi-instance claims and fencing (inherited).

## 4. Automated-tested (executed; exact counts at the end of this section)
Environment: Node 22, PGlite for DB-backed suites, **PostgreSQL 16.16 (local, real server)** for the DB suite and the gated concurrency tests, `faketime '2026-12-06 12:30:00'` because AoN's embassy/application tests hard-code that date.
Covered, among others: identity guard incl. a real two-connection race; configuration validation; `WareraGame` (card states, search, names, owner, diagnostics); branding is byte-identical for AoN; AoN-coded baseline tests for ministers, embassy and verification run under the AoN defaults;
`unit_owner` sync and migration 0026 on top of the exact 0025 schema; multi-party fail-safe; AoN does not receive WarEra-only features; all 78 dashboard UI tests.

| Suite (run from the package directory) | Result |
|---|---|
| `npm run typecheck` | exit 0, 0 TypeScript errors, 8 packages |
| core · aon-client · warera-client · warera-bot · bot | 323 · 74 · 227 · 6 · 219 passed |
| sync (28 files) | 541 passed (540 on PGlite + the one `REAL_PG`-gated test, run on PostgreSQL) |
| db (25 files) | 335 passed on PostgreSQL 16; 332 on PGlite + 3 gated race tests skipped there (they run only with `TEST_DATABASE_URL`) |
| web (31 files) | 476 passed |
| web `ui.test.ts` (78 tests, 17 describe groups, run one group at a time) | 78 passed |
Total ≈ 2,279 distinct tests, 0 failing. The one real-PostgreSQL-only artefact: `db/test/damage-baseline.test.ts` mixes the database clock with `Date.now()`, so it must run **without** faketime on a real server (6 passed).
Known test-environment constraints (not product defects, they also occur on the untouched AoN archive): AoN's embassy tests fail on any date but 2026‑12‑06 without a pinned clock; `ui.test.ts` exhausts jsdom memory when run as one file.

## 5. Manually verified (observed by hand on a real PostgreSQL server, production-style install `npm ci --omit=dev` + `tsx`)
Empty environment → configuration error, exit 1 · empty database → claimed by `warera`, all migrations applied · AoN-owned database → WarEra refuses before any write (migration count and marker unchanged) · WarEra-owned database → AoN refuses ·
WarEra restart on its own database → `confirmed`, no migrations pending. (Repeated on the final source ZIP, see the delivery manifest.)

## 6. Live / staging only — NOT verified
Real Discord (role grant/revoke, hierarchy and permission behaviour, slash-command registration, DMs, review channels, RTL rendering) · the live WarEra API (every response shape is known only from recorded probe data) ·
a real proxy-citizenship player · `docker build -f Dockerfile.warera` and its `HEALTHCHECK` (**Docker was unavailable**; only the install steps and the entry point were reproduced in a clean directory) · several OS processes sharing one database · load / rate-limit behaviour against the real server.

## 7. Unsupported or unknown (never invented)
| Item | State |
|---|---|
| Country list and country names (`country.getAllCountries`) | offered by `WareraGame.countryOptions()` / `countryName()`, tested against the recorded response `029_country.getAllCountries__default.json` (181 countries). Unknown id or unreadable list -> the name is null and the id is shown. Not yet tried on the deployed bot |
| Daily / weekly / monthly damage | no documented source → "unavailable", never 0 |
| XP vs total XP | meaning not established → not shown |
| Offices on the player card | not derivable from a user record → not shown |
| Work and Trade statistics | out of scope (owner decision) → not shown |
| Can a WarEra player be in several parties? | **conflicting evidence** (research file vs handoff errata) → a player listed by two or more parties is UNKNOWN for every party rule |
| `search.searchUsers`, `user.getUserSkills`, `party.getById`, `party.getManyPaginated` | behaviour confirmed by probe data. **Formally undocumented**: the official OpenAPI document (v0.17.4-beta) describes only 39 of the 144 procedures the API Explorer lists, and none of these four is among the 39 (`archive/legacy-prototype/WARERA_API_CATALOG.md`). They work today but may change without notice. |
| WarEra player-page URL | none verified → no link is shown (AoN keeps its own) |
| `http.stats.lastSuccessAt` | the transport does not track it → reported as unknown (`null`), never invented |
| Server templates (Country / Party / Military Unit) | engine inherited from AoN; **no definitions** until the owner supplies them |
| **Logo / brand images** | see §8 |
| WarEra wording beyond name substitution | messages that explain AoN-specific mechanics keep AoN's explanation with the game name replaced; a full wording review of both languages is still to be done |

## 8. Image and logo assets (decision)
`packages/web/public/brand/*` (favicon, logo, mark, apple-touch icon, 1024 px bot avatar) are the **preliminary Age of Nations artwork**; `brandify` rewrites text only. The dashboard under the WarEra brand therefore shows AoN artwork.
This is **acceptable for development and staging** (no functionality depends on it) but **must be corrected before any public WarEra release**: replace those files with WarEra-owned artwork using the same file names (no code change needed), and set the bot avatar in the Discord developer portal. I did not create or copy WarEra artwork.

## 9. Remaining verification procedure for staging
1. Empty PostgreSQL + a WarEra-only Discord application and test guild; `cp packages/warera-bot/.env.example .env`; `npm run start:warera`.
2. Link a real player by company-name code; run a sync; check government / party / unit / `unit_owner` roles against the game.
3. Observe a player listed by two parties (decides the multi-party rule); check a proxy-citizen; check Arabic RTL screens.
4. Build and run `Dockerfile.warera`; check the health check.

## 10. Where things are
Documentation map: [`README.md`](README.md). Historical material (first standalone prototype, stage reports, chat hand-offs, old smoke runs) is in [`archive/`](archive/README.md); the evidence that is still needed
(unit-owner / takeover cases, party members, official-API catalogue, country-list response) is either automated in `packages/warera-client/test/legacy-evidence.test.ts` or listed in the archive README with its exact path.

## Discord permissions and role order

The invite link built by the dashboard asks for: Manage Roles, Manage Channels, View Channel, Send Messages, Embed Links, Read Message History. Nickname sync additionally needs Manage Nicknames.

**The bot's own role must sit above every role it gives or removes** (Server Settings -> Roles, drag it up). Discord refuses to manage a role that is equal to or higher than the bot's highest role, and integration-managed roles and `@everyone` can never be assigned. It also cannot change the nickname of the server owner or of a member whose highest role is not below the bot's.

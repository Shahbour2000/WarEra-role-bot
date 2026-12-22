# Status

Current state of this repository. Written to be checked, not believed: every "done" line names the file that carries it and the test that proves it. Anything that exists only as a claim in an older document is listed under "Not in the repo".

Last verified: 2026-12-22 against `main` at `d477d9c`.

## Current phase

Stage 6. The platform that came over from the AoN project is complete and tested; the WarEra-specific gap is the country list, and that is the next item.

## How it runs

Deployed on 2026-12-22. The bot runs on FadeHost as the app `WarEra Role Bot`, at `warera-role-bot.fadehost.app`. In front of it sits a static Vercel project named `warerarolebot` whose only file is a catch-all rewrite to that address, so the public URL is https://warerarolebot.vercel.app. Nothing executes on Vercel.

- **Start and build commands are set by hand; the auto-detected ones do not work.** Start `npm run start:warera`, build `npm install --include=dev`. Auto-detect picks the root `npm start`, which is `npm start -w @aon/bot` and runs the Age of Nations package. And `tsx` is a devDependency in every package, so with no build command the host installs production dependencies only and the start dies with `sh: 1: tsx: not found` (exit 127).
- **`DATABASE_URL` is the Supabase session pooler string with `?ssl=no-verify` appended.** The direct host `db.<ref>.supabase.co` resolves to IPv6 only while the FadeHost container is IPv4, which fails with `getaddrinfo ENOTFOUND`. The pooler's chain roots at "Supabase Root 2021 CA", a self-signed root, and `packages/db/src/pg.ts` passes `ssl: { rejectUnauthorized: true }` whenever `DATABASE_SSL=true`, which fails with `self-signed certificate in certificate chain`. The URL parameter overrides that object (checked against the pinned pg 8.23.1): the connection stays encrypted and the certificate is not verified. `DATABASE_SSL=true` stays as it is.
- **Ports agree at 8080.** `SERVER_PORT` is 8080 and the host's web-address port is 8080; the host injects `PORT` from that field. The process logs `dashboard + health on :8080`.
- **Dashboard environment.** `APP_BASE_URL=https://warerarolebot.vercel.app` and `TRUST_PROXY=true`, and the Discord application's OAuth2 redirect is exactly `https://warerarolebot.vercel.app/auth/callback`. Without `APP_BASE_URL` the process starts with the health endpoint only.
- **The free tier sleeps the address, not the bot.** The web address stops when idle and wakes on the next request in a few seconds; the bot process never sleeps.

## History note

The history is squashed: the platform arrived in one import commit. So the commit column below names the import that carries each item (`588949c`, "WarEra role bot source 0b62cc5") rather than the commit that originally wrote it, and provenance for the original work lives in the AoN repository, not here. `d477d9c` is the cleanup patch on top.

## Done, with the artefact that proves it

| Item | Artefact | Test that proves it | Commit |
| --- | --- | --- | --- |
| Database schema, migrations 0019-0026 | `packages/db/migrations/0019_review_queue_profile_card.sql` … `0026_unit_owner_role.sql` | `packages/db/test/` (PGlite and PG16 suites) | `588949c` |
| Role model and membership rules (one party role, one unit role, country isolation, duplicate protection) | `packages/db/src/`, `packages/sync/src/` | `packages/db/test/company-guard.test.ts`, `packages/db/test/custom-positions.test.ts`, `packages/sync/test/citizenship.test.ts` | `588949c` |
| Proxy countries and country roles | `packages/web/src/app.ts` (`/api/guilds/:g/proxy-countries`), `packages/sync/src/member-sync.ts` | `packages/sync/test/proxy-identity.test.ts`, `packages/web/test/custom-positions-api.test.ts` | `588949c` |
| Dashboard pages and API (roles, builds, ranks, country roles, bot administrators, applications) | `packages/web/src/app.ts` | `packages/web/test/api.test.ts`, `packages/web/test/applications-api.test.ts`, `packages/web/test/custom-positions-ui.test.ts`, `packages/web/test/auth.test.ts` | `588949c` |
| Discord bot runtime, embeds, names instead of ids | `packages/bot/src/` | `packages/bot/test/handlers.test.ts`, `packages/bot/test/m2b-embeds.test.ts`, `packages/bot/test/m3-names.test.ts` | `588949c` |
| WarEra API client: transport, limiter, cache, pagination, mappers, fixtures | `packages/warera-client/src/` | `packages/warera-client/test/client.test.ts`, `mappers.test.ts`, `pagination.test.ts`, `limiter.test.ts`, `transport.test.ts` | `588949c` |
| WarEra game adapter for the dashboard and bot | `packages/warera-client/src/warera-game.ts` | `packages/warera-client/test/warera-game.test.ts` | `588949c` |

## Not in the repo, needs doing

- **The country list, in the dashboard.** The client side is done and merged (`63e3361`): `country.getAllCountries` with a mapper, and a recorded fixture of a successful response at `packages/warera-client/test/fixtures/029_country.getAllCountries__default.json` (181 countries, captured 2026-12-01). What is still missing is the dashboard half: `packages/warera-client/src/warera-game.ts` still says `countryOptions` and `countryName` are deliberately absent, so the dashboard asks for a country id by hand and the bot prints ids, and there is no picker. `PROJECT_STATUS.md` line 17 records that gap.
- **Real-Discord verification.** The Discord adapter is exercised against a mock only (`packages/bot/test/bot-harness.ts`); `PROJECT_STATUS.md` line 45 says so plainly. Treat any "verified on Discord" claim in older documents as unproven.
- **Logged-in dashboard area is unverified.** The dashboard is live at https://warerarolebot.vercel.app, served by FadeHost at warera-role-bot.fadehost.app and proxied by a Vercel project named warerarolebot. On 2026-12-22 these were checked from outside: `/` returns the landing page, `/app` returns the dashboard shell, the static assets return 200 with the right content types, `/healthz` returns `{"database":true,"discord":true}`, `/auth/login` redirects to Discord with `redirect_uri=https://warerarolebot.vercel.app/auth/callback`, and `/auth/callback` reaches the bot. Nobody has signed in through Discord as the owner, so every page behind the login has never been exercised. Treat the authenticated dashboard as unproven, not as working.

## Next items, in order, each as an acceptance test

1. **Expose the country list in the client.** *Done in `63e3361`.* Add a `country.getAllCountries` method and mapper to `packages/warera-client/src/client.ts` and `mappers.ts`.
   - Acceptance: `npm test -w @warera/client` passes with a new test that maps a recorded fixture and returns every country's `_id`, `name` and `code`; the test fails today because no such method exists.
2. **Record the fixture.** *Done in `63e3361` as `029_country.getAllCountries__default.json`.* Add a successful `country.getAllCountries` response under `packages/warera-client/test/fixtures/`, in the same numbered style as the existing `009_country.getCountryById__nonexistent.json`.
   - Acceptance: the fixture is loaded by the test from item 1, and the file exists with a `__default` suffix in that directory.
3. **Provide it to the dashboard.** Implement `countryOptions()` and `countryName()` on `WareraGame` (`packages/warera-client/src/warera-game.ts`), which the dashboard already reads at `packages/web/src/app.ts` lines 32 and 738-758.
   - Acceptance: `packages/warera-client/test/warera-game.test.ts` asserts both methods exist and that `countryName(id)` returns the fixture's name; today the file states they are absent.
4. **Show names in the picker.** Replace the manual country-id entry with a real country picker in both languages.
   - Acceptance: a jsdom test under `packages/web/test/` asserts the selector renders country names from `countryOptions()` rather than an id field, in Arabic and English.
5. **Brand the public landing page for WarEra.** *Deferred by the owner on 2026-12-22: he wants the identity changed, but not now. Kept here so it is not lost.* The landing page served by `packages/web` still carries Age of Nations branding and copy. Seen live on 2026-12-22 at https://warerarolebot.vercel.app: the hero logo image reads `AON ROLE BOT` and is served from `/static/brand/`, the same assets the AoN product uses; the hero heading is the AoN line `اربط حسابات اللاعبين بديسكورد، ودع الرتب تُدار تلقائياً`; the paragraph under it is AoN's role-management copy. Only two strings on that page are already WarEra's: the tab title `WarEra Role Bot` and the small badge `بيانات WarEra للقراءة فقط`. The WarEra entry point does pass `brand: { game: 'WarEra', bot: 'WarEra Role Bot', playerUrl: null }`, so the gap is in the shared landing page and its brand assets, not in `packages/warera-bot/src/main.ts`.
 - Acceptance: the page at `/` shows a WarEra brand mark (no `AON ROLE BOT` asset) and WarEra-specific copy in both Arabic and English, with no AoN string or AoN brand asset left in the rendered HTML or the static files it references; a test under `packages/web/test/` asserts the rendered landing page contains no AoN brand string and that the mark it references is a WarEra asset.

## Open decisions

- Whether the country list is cached like the other entity lists (the client has a cache; the dashboard already caches options per request via `cachedOptions`).
- What to do when `country.getAllCountries` fails: the current pattern for other pickers is a 503 with `game_unavailable` rather than a guess.
- The AoN section of `PROJECT_STATUS.md` stays, labelled as AoN background; it is not deleted.

## Constraints that must not be broken

- Claude never pushes to `main`; it delivers a pushed branch, which is reviewed and merged.
- No deployment, no migration applied anywhere, no production change without the owner's say-so.
- The model for delivery work is Sonnet 5.6.
- `unit_member` stays in D3, with its stated reason.

## How to run the checks

```
npm ci
npm run typecheck      # all workspaces
npm test               # all workspaces
npm test -w @warera/client
npm test -w @aon/db    # database suites; PG16 for the real engine, PGlite for the fast path
```

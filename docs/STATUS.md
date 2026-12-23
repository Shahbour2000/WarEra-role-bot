# Status

Current state of this repository. Written to be checked, not believed: every "done" line names the file that carries it and the test that proves it. Anything that exists only as a claim in an older document is listed under "Not in the repo".

Last verified: 2026-12-23 against `main` at `aecad56` (readiness audit; the fixes from it are listed below).

## Current phase

Readiness. The country list and the picker by name are built. The open work is verification against real Discord and the live WarEra API.

## How it runs

Deployed on 2026-12-22. The bot runs on FadeHost as the app `WarEra Role Bot`, at `warera-role-bot.fadehost.app`. In front of it sits a static Vercel project named `warerarolebot` whose only file is a catch-all rewrite to that address, so the public URL is https://warerarolebot.vercel.app. Nothing executes on Vercel.

- **Start and build commands are set by hand; the auto-detected ones do not work.** Start `npm run start:warera`, build `npm install --include=dev`. Before this audit the root `npm start` was `npm start -w @aon/bot` and ran the Age of Nations package; it now starts WarEra, but the hand-set commands stay the documented ones. And `tsx` is a devDependency in every package, so with no build command the host installs production dependencies only and the start dies with `sh: 1: tsx: not found` (exit 127).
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

## Plan items

| # | Item | State | Evidence |
| --- | --- | --- | --- |
| 1 | Country list in the client | done | `packages/warera-client/test/client.test.ts`, `mappers.test.ts` |
| 2 | Recorded fixture | done | `packages/warera-client/test/fixtures/029_country.getAllCountries__default.json` |
| 3 | `countryOptions()` / `countryName()` on `WareraGame` | done | `packages/warera-client/test/warera-game.test.ts` |
| 4 | Country picker by name, Arabic and English | done | `packages/web/test/country-picker-ui.test.ts` |
| 5 | WarEra identity on the landing page | **open, deferred by the owner (2026-12-22)** | the page still carries AoN branding and copy (`packages/web/public`). Acceptance: `/` shows no AoN brand asset or string in either language, proven by a test under `packages/web/test/`. Do not start it without the owner |

## Fixed by the 2026-12-23 audit

- Embassy tests in `sync` and one verification-log test in `db` failed once the real date passed their fixed clocks (test-only).
- Root `npm start` and `Dockerfile` started the **AoN** bot; on an empty database that would mark it `aon` and lock the WarEra bot out. `packages/warera-bot/test/entry-points.test.ts`.
- Empty variables copied from the env template were used as values (empty redirect URI, zero session lifetime). `packages/web/test/config.test.ts`.
- `United Korea` and `Central Africa` had no flag, so their embassy channel could not be created. `packages/warera-client/test/country-flags.test.ts`.
- CI ran only the `client` and `web` tests; it now runs `npm test`.

## Open, not provable without the real services

- **Real Discord.** Command registration, role grant and removal, hierarchy and permission behaviour, review channels, embassy channels and DMs have only run against fakes. Run `docs/SMOKE_TEST.md`.
- **Live WarEra API.** Checked against recorded responses of 2026-12-01 to 2026-12-04 only. No successful `user.getUserSkills` response is recorded. The 429 response shape was never observed.
- **Signed-in dashboard on the deployed site.**
- **Docker images** have never been built.
- **Host build command.** `tsx` is a devDependency, so the host must install with `npm install --include=dev`.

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

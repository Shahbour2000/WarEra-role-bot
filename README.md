# Discord Role Bots — Age of Nations (AoN) and WarEra

One monorepo, **two independent products** that keep Discord roles in step with the current data of linked game players.
They share a game-independent engine (synchronisation, role planning, dashboard, applications, embassies, server templates, scheduler, audit log)
and differ only in their **game client, configuration, Discord application and database**.

| | **Age of Nations (AoN) Role Bot** | **WarEra Role Bot** |
|---|---|---|
| entry point | `packages/bot/src/main.ts` | `packages/warera-bot/src/main.ts` |
| game client | `packages/aon-client` | `packages/warera-client` |
| start | `npm start -w @aon/bot` | `npm start` (= `npm run start:warera`) |
| environment template | `packages/bot/.env.example` | `packages/warera-bot/.env.example` |
| container image | the AoN repository's own image (both images in this repository build WarEra) | `Dockerfile.warera` (the root `Dockerfile` is the same image) |
| product docs | [`docs/AON_BOT.md`](docs/AON_BOT.md) | [`docs/WARERA_RUNTIME.md`](docs/WARERA_RUNTIME.md) |

> **Documentation:** [`docs/README.md`](docs/README.md) is the map of everything under `docs/`.
>
> **Status:** see [`PROJECT_STATUS.md`](PROJECT_STATUS.md) and the status tables in [`docs/WARERA_RUNTIME.md`](docs/WARERA_RUNTIME.md).
> The WarEra bot is wired to its own client and has been exercised against fakes, recorded WarEra fixtures and real PostgreSQL;
> it has **not** been run against a real Discord server or the live WarEra API. Nothing is deployed.

## Repository layout
```
packages/core          game-independent rules: role-plan engine, ranks, builds, roster/community types, branding
packages/db            PostgreSQL migrations (forward-only), repositories, scheduler claims, product-identity guard
packages/sync          member + guild synchronisation engine, applications, embassies, server templates
packages/bot           Discord bot runtime (`runBot`) + the AoN entry point
packages/web           dashboard backend (Fastify, Discord OAuth2) + static frontend (no build step)
packages/aon-client    Age of Nations API client            (AoN only)
packages/warera-client WarEra API client, game-data adapter, verification source, `WareraGame`   (WarEra only)
packages/warera-bot    WarEra entry point + WarEra configuration                                  (WarEra only)
docs/                  documentation map (docs/README.md): design docs, WarEra research and API evidence, docs/archive for history
scripts/               API probe and brand-asset helpers
```

## Two products, never mixed
* **Separate Discord applications / tokens, separate databases, separate `.env` files.** Use the template that belongs to the product
  (`packages/bot/.env.example` for AoN, `packages/warera-bot/.env.example` for WarEra). The WarEra configuration never reads any `AON_*` variable.
* **Database product identity.** On start, before any migration, the bot checks a one-row marker in the database. A database marked for the other
  product — or any non-empty database without a marker — is **refused** (WarEra never adopts an existing database; AoN adopts its own pre-marker databases).
  A refused start changes nothing in the database.
* **Branding.** The shared runtime ships AoN wording; the WarEra entry point sets a brand so messages, slash-command text, the profile card and dashboard pages say "WarEra".
  (The logo images are still the preliminary AoN artwork.)

## Configure and run
Requires **Node 22** and a **PostgreSQL** database dedicated to the product.

```bash
npm ci

# --- WarEra ---
cp packages/warera-bot/.env.example .env      # fill in WarEra's OWN database + Discord application
npm run start:warera

# --- Age of Nations ---
cp packages/bot/.env.example .env             # (a different checkout/host, or a different .env — never the same values)
npm start -w @aon/bot
```
Migrations in `packages/db/migrations` are applied automatically and forward-only at startup (checksummed; there is no reset path). **Back up the database before upgrading.**
The dashboard is enabled only when `APP_BASE_URL`, `DISCORD_CLIENT_SECRET` and `SESSION_SECRET` are all set; otherwise only the health endpoint runs.

Containers: `docker build -f Dockerfile.warera -t warera-role-bot .` (the root `Dockerfile` builds the same WarEra image; this repository no longer builds an AoN image, that one is in the AoN repository).
(both Dockerfiles here are written without a Docker daemon at hand — see "Verification status" in `docs/WARERA_RUNTIME.md`).

## Development and tests
```bash
npm run typecheck                         # tsc --strict in every package (also the project's "lint")
npm test -w @aon/core                     # run packages one at a time: core, db, sync, bot, web, aon-client, warera-client, warera-bot
```
* DB-backed suites use in-process PostgreSQL (PGlite) by default. To run them — including the multi-connection product-identity race tests — on a real server:
  `TEST_DATABASE_URL=postgresql://postgres:<password>@127.0.0.1:5432/postgres npm test -w @aon/db` (a superuser URL; every test creates and drops its own database).
* The embassy/application tests hard-code the date **2026-12-06**; on any other day run them under a pinned clock, e.g. `faketime '2026-12-06 12:30:00' npx vitest run` (package `libfaketime`).
* `packages/web/test/ui.test.ts` is memory hungry (jsdom); on small machines run it alone with more heap (`NODE_OPTIONS=--max-old-space-size=3072`).

## History
The WarEra work was developed on branch `warera/integration`, rebased onto the latest AoN code (AoN baseline tag `aon-latest-baseline`). The full Git history
(AoN import, original WarEra stages, the rebase and every later commit) is preserved in the separate Git bundle delivered with each release; this repository's `main`
starts from the source snapshot.

## Deploy

Every push to `main` publishes the static site through the Vercel project `warerarolebot` (root directory `packages/web`). The build runs `node tools/export-static.mjs --in-place`, which applies the product brand to the text assets before they are served, because the static host does not run the server that normally does it.

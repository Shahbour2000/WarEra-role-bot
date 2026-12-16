# Architecture

## Runtime and data flow

`Discord Gateway (Node WebSocket) → command/interaction handler → WarEra API client + PostgreSQL repositories → localized response`.

`src/bot/main.ts` registers commands over Discord REST and starts a single-shard Gateway with identify/resume, heartbeat acknowledgements, reconnect and shutdown handling. Interactions are acknowledged/deferred before database/API calls. Reads use the evidence-backed WarEra GET allowlist and normalization services. Player reads upsert global profiles; Party/MU/Government reads append snapshots. `/server community` verifies selected country/party/MU through the API. `/role-map` persists guild-scoped mappings in `warera_guilds.config` and checks actual Discord role safety/hierarchy. Settings changes are audited.

No Discord role writes exist. `src/core/role-plan.ts` remains a pure tri-state plan. Community mappings are configuration only; there is no member qualification-to-mapping pipeline, preview, member enumeration, queue, or scheduler yet.

Global identity and guild membership are separate. `src/db/account-linking.ts` stores globally unique links and expiring proof attempts; `/link` delegates proof to `WarEraCompanyVerifier`. Both `WARERA_COMPANY_VERIFICATION_ENABLED` and `WARERA_COMPANY_OWNERSHIP_CONFIRMED` must be `true` before any company API requests can establish proof. Unknown/incomplete company enumeration never counts as a failed attempt. Verified identities create per-guild membership/approval requests. `src/db/approval-requests.ts` is the shared request engine; its durable outbox is not yet delivered by a worker. Embassy eligibility reads current profile and government data and accepts only direct President/VP IDs or the exact foreign-affairs machine title. Review approval re-fetches eligibility.

## Modules

- `src/bot`: command definitions, Discord REST, Gateway, interaction orchestration, guild config/mappings and EN/AR messages.
- `src/api`: WarEra tRPC GET client, allowlisted inputs, schemas, shared rate limiter, cursor pagination and service fetchers.
- `src/domain`: normalized evidence-carrying player and organization models/qualifications.
- `src/db`: migration runner, profile/snapshot repositories, global links and attempts, per-guild approval requests/outbox, embassy mappings.
- `src/core`: side-effect-free role plan; unknown never removes.
- `src/web`: OAuth sessions, CSRF, guild access and dashboard foundation.
- `test`: unit and integration fakes; `scripts`: read-only API smoke runner.
- `api-smoke-results`: ignored local evidence; retain it.

## Operations / isolation

Run `npm run migrate`, then `npm run start:bot`; dashboard uses `npm run start:web`. Environment variables are in `.env.example`. Runtime requires Node 22+ global WebSocket. Bot currently runs one shard. No production credentials, live Discord connection, remote or deployment are part of local tests.

AoN ZIP is read-only reference. Its API mappers, formulas and game-specific semantics are not imported. WarEra package, credentials, DB, migrations and deployment remain independent.

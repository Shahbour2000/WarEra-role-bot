# WarEra Role Bot — Work Log

## Scope / isolation
- Work only in `D:\Abdallah\Games\Age Of Nations\WarEra Role Bot`.
- AoN ZIP `D:\Abdallah\Downloads\AoN-role-bot-main (8).zip` is read-only reference; untouched.
- Separate WarEra package, credentials, DB, migrations and deployment. No remote configured or publishing.

## Current status
- M1–M3 API, normalized player/org data, DB snapshots, tri-state qualification and pure role plan remain intact.
- Discord single-shard Gateway, command REST registration and usable read commands implemented under `src/bot`.
- Per-guild language, community/entity selection, and audited role mapping configuration implemented. Selected entity and mapped role safety are checked.
- Qualification preview, dashboard approval/Embassy screens, outbox delivery, scheduler and role mutation path remain incomplete. No Discord roles have been written.

## Rules retained
- Party member source is configured `party.getById.members[]`; inactive IDs never subtract it.
- MU owner is only `mu.getById.user`; commanders/managers/former owner remain separate.
- Government machine titles shown verbatim; no inference from customTitle/rights.
- Unknown/incomplete evidence cannot remove roles. Builds/ranks/Prestige/alliance/company verification remain gated.

## Git / recovery
- Local-only repository initialized in WarEra; recovery commit `0063f35`.
- `.gitignore` excludes environment/secrets, raw API outputs, DB files, logs and build outputs. `git remote -v` returned no remote.
- Installing `discord.js` timed out without installing it; Runtime uses Node's built-in WebSocket (Node >=22).

## This session
- Added `src/bot/{commands,discord-rest,gateway,interaction-handler,messages,guild-config,main}.ts`.
- Added player search/profile and country/party/MU/government read interactions; player profiles and organization snapshots persist through M2/M3 repositories.
- Added `/server language`, `/server community`, `/role-map set/list/remove`. Role mapping validates community scope and selected country ownership, then checks Discord role is not @everyone/managed/privileged and is below bot hierarchy. No role assignment/removal path exists.
- Added test suites `test/bot-runtime.test.ts`, `test/gateway.test.ts`, `test/guild-config.test.ts`.
- `npm run typecheck`: passed. `npm test`: passed, 14 files / 41 tests. `npm run build`: passed.
- Live Discord start/API probes not run: no local credentials provided; previous environment reported WarEra DNS unavailable.

## Next exact step
Complete the approval outbox worker and private-channel checks; build Embassy role/channel settings; then connect verified identity and community qualifications to dry-run `/sync preview`. Keep production role writes disabled.

## Account linking / approval / Embassy progress (2026-12-02)
- Reviewed AoN verification core, bot flow, link/attempt repositories and docs. AoN source has no Embassy module or reusable generic ticket engine; existing review concerns guild-local links.
- Added migrations `0004_global_verification.sql` and `0005_requests_and_embassies.sql` for proof attempts, proof metadata, per-Guild approval settings/requests/outbox and Embassy mappings.
- Added hashed attempt-bound codes, expiry/check/attempt limits, one active attempt, check leases, global uniqueness-backed linking/unlinking, and guild-local membership reuse in `src/db/account-linking.ts`.
- Added `WarEraCompanyVerifier`; both company proof gates default off. Missing cursor, duplicate IDs and incomplete company details produce Unknown. Existing fixtures do not prove exhaustive enumeration or ownership semantics; no live API verification this session.
- Added generic audited approval requests with durable outbox; `/link` including a Done button, `/approval`, and `/embassy apply` commands. Embassy eligibility and review require fresh profile/government data and exact President/VP or machine title `minOfForeignAffairs`.
- No customTitle/rights inference. No production role writes, reviewer notification worker, ticket closing, or Embassy role/channel grant yet.
- Tests: targeted verification suite 6/6 passed; full suite 15 files / 47 tests passed; `npm run typecheck`, `npm run build`, and `git diff --check` passed after the final code changes.
- Live Discord/API not tested: no credentials, and company proof remains explicitly gated.

## Final Readiness Audit (2026-12-02)
- **Runtime state:** source contains a single-shard Gateway, global slash-command registration, player/org read commands, `/link`, `/approval`, `/embassy`, per-Guild language/community/mappings, OAuth/CSRF and migrations. No Discord/API/real-Postgres session has been run from this workspace.
- **Locally ready:** previous local verification recorded 15 test files / 47 tests, typecheck and build passing. Installed runtime is Node `v24.15.0`; dependencies are already installed. No tests were rerun for this read-only audit.
- **Requires setup:** this environment has no `.env`, Discord bot token/application ID, PostgreSQL URL, OAuth client secret/session secret, or WarEra API key. Install/configure a separate PostgreSQL DB, run migrations, then start bot; Dashboard OAuth also needs registered redirect URI and the OAuth secrets. README now shows PowerShell commands that explicitly load `.env` with Node `--env-file` because npm scripts do not load it.
- **Feature blockers:** company proof cannot complete: `company.getCompanies` completeness and `company.getById.user` ownership semantics remain insufficiently proven; both gates default false. Approval review stores/decides requests but lacks outbox delivery, verified private review channel, requester notification and ticket closure. Embassy has eligibility/application checks but no mapping UI or role/channel grant. Role mappings are configuration only; qualification preview, member enumeration and safe role synchronization are absent. Dashboard currently provides OAuth/guild listing and locale only.
- **First real test path:** configure Discord + WarEra credentials and PostgreSQL; run migrations; start bot; test `/player search` and `/player profile` first. Do not enable company proof gates until API evidence resolves the blocker. Then implement approval delivery and privacy verification, Embassy mapping, `/sync preview`, and finally dry-run-tested role reconciliation before any production role writes.
- **Audit result:** first startup/read-command trial is blocked only by missing local credentials/database configuration; end-to-end linking and approvals are blocked by the issues above. No development stage was started after this audit.
- **Configuration inventory:** bot requires `DISCORD_BOT_TOKEN`, `DISCORD_APPLICATION_ID`, `DATABASE_URL`; WarEra calls require `WARERA_API_KEY` for authenticated access (the client can technically send requests without it). Dashboard additionally requires `APP_BASE_URL`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, and `SESSION_SECRET` (32+ chars); `DISCORD_OAUTH_REDIRECT_URI` is optional with a derived localhost default; `PORT` and `DATABASE_SSL` have defaults. No values are present in this workspace environment, and `.env` is absent. `.env.example` values are placeholders, not credentials.
- **Guild bootstrap:** run `/server language en` or `/server community ...` once per Guild before `/link` or `/approval`; those write Guild-scoped audit/settings rows and this runtime does not auto-create the Guild row on arbitrary interactions.
- **Ready-test split:** local contract/migration/normalization/runtime fakes are tested; the actual Discord gateway, global command propagation, WarEra API calls, OAuth provider flow, and PostgreSQL migrations have not been exercised with real services. `npm ci` is the reproducible package step (package lock exists); no install was performed for this audit.
- **Implementation estimate:** about five ordered milestones remain for a useful trial: (1) obtain credentials, provision PostgreSQL, apply migrations and validate boot/search, (2) verify company API semantics and complete linking lifecycle tests, (3) deliver/secure approval notifications and request closure, (4) Embassy mapping and qualification preview, (5) safe dry-run then reviewed role reconciliation. Build/rank/alliance remain separate API/product blockers beyond this first usable slice.

# WarEra Role Bot — Work Log

## Scope / isolation
- Work only in `D:\Abdallah\Games\Age Of Nations\WarEra Role Bot`.
- AoN ZIP `D:\Abdallah\Downloads\AoN-role-bot-main (8).zip` is read-only reference; untouched.
- Separate WarEra package, credentials, DB, migrations and deployment. No remote configured or publishing.

## Current status
- M1–M3 API, normalized player/org data, DB snapshots, tri-state qualification and pure role plan remain intact.
- Discord single-shard Gateway, command REST registration and usable read commands implemented under `src/bot`.
- Per-guild language, community/entity selection, and audited role mapping configuration implemented. Selected entity and mapped role safety are checked.
- No qualification preview, dashboard settings UI, verification workflow, scheduler or role mutation path yet. No Discord roles have been written.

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
Implement read-only `/sync preview` that loads configured scope and saved global link/profile/org facts, returns tri-state evidence and planned mapped roles, and is tested for guild isolation and unknown safety. Then surface identical configuration in dashboard. Keep role writes disabled.

# WarEra Role Bot — Work Log

## Scope / isolation
- Work only in `D:\Abdallah\Games\Age Of Nations\WarEra Role Bot`.
- AoN reference: `D:\Abdallah\Downloads\AoN-role-bot-main (8).zip`, read-only. No files extracted into or written back to AoN.
- WarEra credentials, DB, migrations and deployment stay independent.

## Current status
- M1–M3 API client, player/org data, database snapshots, tri-state qualification/role planning and dashboard OAuth foundation exist.
- Full parity is not achieved: no Discord bot runtime, role mapping UI, verification workflow, or production synchronization.
- Current direction: port actual AoN functionality using evidence-based WarEra adapters; production role writes remain gated.

## Key references
- `ARCHITECTURE.md`, `FEATURE_PARITY_MATRIX.md`, `WARERA_IMPLEMENTATION_ROADMAP.md`, `DECISIONS.md`.
- API: `WARERA_API_REFERENCE.md`, existing `WARERA_API_*`, and retained `api-smoke-results/`.
- Code: `src/api`, `src/domain`, `src/db`, `src/web`, `src/core/role-plan.ts`.

## Verified rules
- Party membership uses configured `party.getById.members[]`; inactive IDs do not subtract it.
- MU owner uses only `mu.getById.user`; commanders/managers/former owner are separate facts.
- Government machine titles are retained verbatim; do not infer from customTitle/rights.
- Unknown/incomplete evidence cannot remove roles; no production Discord role writes.
- Builds/ranks/Prestige/alliance/company verification remain gated pending rules/evidence.

## This session
- Inspected AoN ZIP inventory (189 package source/config/test entries) and representative core, API mapper/client, sync, bot, verification, scheduler and web implementation. ZIP remained read-only.
- Reviewed WarEra code/migrations/package setup; preserved fixtures and API evidence.
- Created the six concise handoff/reference documents listed above and removed only ignored, reproducible `dist/` build output. No application code or schema changed.
- `npm run typecheck`: passed.
- `npm test`: passed, 11 files / 31 tests.
- `npm run build`: passed.

## Next exact action
Implement independent Discord runtime with read-only commands/interactions and tests (roadmap item 1). Do not implement role writes until guild mappings, full scoped qualification and safe reconciliation are connected and covered by tests.

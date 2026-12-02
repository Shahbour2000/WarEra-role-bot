# Implementation Roadmap

Order reflects dependencies and actual missing parity; do not treat the old M1–M3 labels as work limits.

## Can begin immediately

1. **Bot runtime and safe Discord adapter** — add independent Discord.js client, commands/interactions and gateway startup; add REST/gateway fakes. Acceptance: bot starts/config validates, commands register, read-only interactions work, no role writes. Depends on token/config and runtime tests.
2. **Guild/community configuration** — persistence and dashboard screens for community type (country/party/MU), game entity selection, role mappings, language, trusted bot admins, verification panel, and per-guild sync settings. Acceptance: guild isolation, audit entries, validated mapping types, Arabic/English UI/API tests. No writes until separate sync milestone.
3. **Read-only member qualification preview** — connect global links + M2/M3 player facts to scoped community evaluators; output explains qualifies/not_qualifies/unknown and mapped-role plan. Party members[] agreed; MU owner/commanders separate; government title unknown. Acceptance: previews never remove on unknown and enforce entity/country scope.
4. **Verification/linking core** — implement global unique links, one-time code attempts, replay/expiry/rate protection and per-guild membership state. Company proof stays feature-flagged/off until complete `getCompanies` semantics proven. Acceptance: DB concurrency tests and no client-claimed ownership accepted.
5. **Safe synchronization (dry-run then writes)** — membership reconciliation, Discord permission/hierarchy checks, idempotence, overlap/lease protection, audit and scheduler. Acceptance: fake Discord tests for failed/incomplete API, unrelated/privileged roles untouched, no kicks, repeated/overlapping runs safe. Production writes only after this gate.

## API/policy blocked or separately gated

- Company verification: verify all companies for a player are returned/paginatable and each detail `user` is authoritative; current fixture alone is insufficient.
- Build roles: define WarEra interpretation of skills and thresholds; AoN economic/work/trade formula cannot be copied.
- Damage ranks: determine WarEra metric equivalence and approve rank policies.
- Government roles: map observed machine titles/currentness and elected/appointed distinctions; until then only raw facts/unknown qualification.
- MU current member removals: establish whether `members[]` excludes former members, or authoritative current/former endpoint semantics.
- Alliance: separate owner specification and evidence.
- Then profile cards/search, verification panels/logs, support/admin review, nicknames, diagnostics and deployment/load readiness can be completed alongside relevant milestones.

## Acceptance across all milestones

Typecheck, unit/contract/database tests, dashboard tests, and full build pass. Fixtures retain provenance. Live API checks are reported separately. No claim of production readiness without deployed Discord permission checks and load testing.

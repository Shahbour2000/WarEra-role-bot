# Stage 3 — neutral rules: builds, damage guard, verification constants (done 2026-12-05)

## Owner decisions applied
- D1: code prefix `WAR`, validity 10 minutes, ticket limits unchanged (10 checks, 20 s apart, 8 attempts/day); hash salt `warera-verify:v1`.
- D2: the 17 damage ranks unchanged; input `stats.damagesCount`; absent = unknown.
- D4 (final): War = attack, criticalChance, criticalDamages, armor, precision, dodge, health, hunger, lootChance; Economy = companies, production, management, energy.
  Triangular cost L(L+1)/2, budget = `leveling.totalSkillPoints`, 70 % rule, prestige refused, unknown skill (level>0) refused and reported.
  **Stamina is ignored entirely** (any level, even absent). It only matters for consistency: spent may equal war+eco or war+eco+stamina points.
- Damage regression guard: stored damage > new damage => UNKNOWN (no rank change) + audit event. **Future owner request: an admin action to re-accept the damage baseline after a confirmed game reset (Stage 5/dashboard).**
- Neutral roster/profile/party/unit types in `@aon/core`: deferred to Stage 5 (owner-approved) — to be designed properly when sync ports are rebuilt.

## Files
New: `core/src/builds-warera.ts`, `core/src/damage-guard.ts`, `core/test/builds-warera.test.ts`, `core/test/damage-guard.test.ts`, `core/test/fixtures/warera-skills-20.json`.
Modified: `core/src/index.ts`, `core/src/verification.ts`, `core/test/verification.test.ts`, `warera-client/src/mappers.ts` (+prestigeLevel, skillPrestige), `warera-client/test/mappers.test.ts`,
AoN-constant tests (prefix / 10-minute TTL / time scale only): `db/test/verification.test.ts`, `bot/test/verification.test.ts`, `bot/test/bot-harness.ts`, `bot/test/m2b-embeds.test.ts`, `bot/test/m2b-verification-log.test.ts`.

## Results
core 214/214 (13 files) · @warera/client 154/154 · @aon/client 74/74 · db 193/193 · sync 237 + 1 skipped (passes on real PostgreSQL) · bot 156/156 · web 332 (19 files) + ui.test.ts 72/72 with `--pool=threads` · typecheck exit 0 (7 workspaces).

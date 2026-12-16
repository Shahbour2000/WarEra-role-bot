# Stage 5b — custom government positions (DONE, 2026-12-08)

Branch `warera/main`, one commit on top of the docs-only handoff commit `a3f5ad3`. Owner-approved design: `docs/research/DESIGN_D4_D5.md` ("FINAL OWNER DECISIONS").

## What a custom position is
A mapping of **(one of the 7 standard titles, a free-text label)** to a Discord role. The label is what the game shows for that appointment; it is matched case- and space-insensitively (`customPositionKey` = `title|normalized label`). Stored: `game_ref` = key, `display_label` = the label as typed (spacing collapsed, case kept).

## Rules (implemented and tested)
- Standard title vacant in a COMPLETE roster => revoke from the previous holder (WarEra only, see "Deviation" below).
- Custom position with >= 1 holder => holders qualify, everyone else is revoked. ZERO holders => UNKNOWN: nothing is revoked or granted, the mapping is never deleted automatically (the dashboard shows a permanent warning). Failed / incomplete / rate-limited / malformed roster, or no country configured => UNKNOWN.
- The mapping is removed only by an admin. The Discord role is deleted only if (a) the admin asked (`?deleteRole=1`, second confirmation in the UI), (b) the bot created it for that mapping (`created_by_bot`), and (c) `assessBotRoleDeletion` says so: no other use, not a system / privileged role, permissions readable, member list fully readable and every holder is managed by the bot. Any doubt keeps the role. An administrator-selected role is NEVER deleted. Every outcome is audited (`custom_position.role_deleted | role_kept | role_delete_failed`).

## Files
| Area | Files |
|---|---|
| core | `custom-positions.ts` (+45 tests), `community.ts` (`government_custom` allowed on `general` / `country`), `index.ts` |
| db | migration `0020_custom_government_positions.sql` (additive: kind, ref CHECK, `created_by_bot`, `display_label`, unique one mapping per position per server, CHECK bot flag only on custom), `custom-positions-repo.ts`, `guild-repo.ts` (generic `addRoleMapping` refuses it: `USE_DEDICATED`), tests `custom-positions.test.ts` (18), `migrate.test.ts` / `m3-history.test.ts` (expected migration lists) |
| sync | `member-sync.ts` (engine case + `governmentCodesVerified`), `ports.ts`, `guild-sync.ts`, tests `custom-positions.test.ts` (20) |
| warera-client | `game-data.ts` (`governmentCodesVerified = true`) |
| web | `discord.ts` (`createRole`, `deleteRole`, `listRoleMemberIds`), `app.ts` (`GET/POST/DELETE /api/guilds/:g/custom-positions`; generic mapping list hides custom ones, generic POST/DELETE refuse them), `public/app.js` + `i18n.js` (card on the roles page, EN/AR), tests `discord-rest-write.test.ts` (17), `custom-positions-api.test.ts` (30), `custom-positions-ui.test.ts` (11) |

## Deviation from the handoff text (flag for the owner)
The WIP had REMOVED the AoN guard `raw_role_not_observed` for the default Foreign-Affairs code. That changed AoN behaviour (two AoN tests failed: `member-sync` "minister_foreign without a configured raw role does nothing", `ministers` "DEFAULT Foreign Affairs code ..."). Fixed minimally: the guard is kept for AoN and skipped when the game port declares `governmentCodesVerified` (WarEra: the 7 title codes are fixed, verified on 181 governments). Both behaviours are tested (`sync/test/custom-positions.test.ts`).

## My own design choices (inside the owner's frame)
1. A custom position's Discord role cannot be shared with any other mapping, rank role or the Unverified role; one mapping per position per server; label <= 60 characters; the same label under another title is a different position.
2. Role deletion is opt-in (default: only the mapping goes) and needs a second confirmation; the server still refuses on any doubt.
3. Role creation: the role is created with NO permissions; a duplicate is refused BEFORE a role is created; if the mapping is refused after creation the just-created role is taken back (audited). POST is never retried after a timeout / 5xx (it could create a second role); 429 is retried once.
4. Reading / writing the settings needs the same dashboard access as the other settings endpoints (viewers get 403).

## NOT implemented (deliberately deferred)
- Per-position live state (held / unobserved) and the autocomplete of observed labels (`listObservedCustomPositions` exists in core): they need the guild country's `GovernmentRoster` inside the web `AppDeps`, i.e. the composition root wired to `WareraGameData` (Stage 6/7). The dashboard shows the static UNKNOWN warning instead.
- After a Discord role is deleted its id may remain in `account_links.managed_role_ids`; engine behaviour with such a stale id is UNVERIFIED (to check in Stage 6 staging).

## Test results (sandbox, 2026-12-08)
core 260 · @warera/client 211 · @aon/client 74 · db 222 (16 files, two batches) · sync 288 + 1 skipped (`strict-membership`, needs real PostgreSQL) · bot 158 · web 466 (336 in four batches + `ui.test.ts` 72 + 58 new). `npm run typecheck` exit 0 on 7 workspaces.
`web/test/ui.test.ts` is killed by the sandbox memory limit (also on the clean handoff commit, so not caused by 5b); it was run per `describe` block with `--pool=threads -t`, all blocks green (name filters overlap, so the chunk counts sum to 74 > 72).
Mutation checks: db repo 6/6 killed; sync engine 3/4 killed + 1 equivalent (the in-case country check is redundant with `needRoster`); REST 7/7 real mutants killed; routes 10 mutants: all killed, two individually equivalent because two independent layers guard the same rule (killed when both are removed); pass-through of the flag in `guild-sync` killed.

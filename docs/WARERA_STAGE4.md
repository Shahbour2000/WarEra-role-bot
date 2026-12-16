# Stage 4 — company verification (done 2026-12-05)

## What was built
- `@warera/client` `WareraVerificationSource` (`src/verification-source.ts`) — the game-side proof, strict and fail-safe:
  - `playerCompanies(playerId)`: `user.getUserLite` (player exists?) -> `company.getCompanies` cursor-walk to the terminal page -> batched `company.getById`, all with `fresh` (no cached name is ever proof).
    Only companies whose `user` equals the player id are returned; foreign/managed companies prove nothing (counted in `ignoredForeignOwner`).
  - `playerByName(name)`: `search.searchUsers` -> batched `getUserLite` -> exact (NFC, case-insensitive) username match; a pasted 24-hex player id is accepted.
    A saturated search (5 hits, no exact) cannot prove absence => `incomplete`; ambiguity => exact-case wins else `incomplete`.
- Result contract: `ok` (complete list, may be empty) · `not_found` = the PLAYER is gone · `incomplete` = null / malformed / truncated / vanished company / missing owner field ·
  `error`/`rate_limited` = API down. None of the non-ok results can ever read as "code not found": the bot's existing flow refunds the check for `incomplete`/`api_down`.
- DB: duplicate-company proof guard in `completeVerification`: a company that backs player A's ACTIVE company-verified link cannot create a proof for player B
  (`COMPANY_ALREADY_USED`, audit `verification.company_reuse_blocked`, the attempt stays pending so the member can use another company). Free again after A unlinks.
- Bot: handles the new code (ticket stays open) with EN + AR message `vt_company_used`.

## Deviations from the plan text (and why)
- `verification_attempts.company_id` ALREADY exists (AoN migration 0009) -> no migration was needed (still additive-only; nothing changed in the schema).
- A transport failure (network / 5xx) on the walk is returned as `error` (bot shows "API unavailable") instead of `incomplete` ("could not read safely"); both refund the check and record nothing against the member.
  Only data-shape problems (null, wrong shape, vanished company, missing owner) are `incomplete`.
- The bot test harness now gives each player a distinct company id (`c-<playerId>`; it was a constant `c1` shared by all players, which the new guard correctly rejects).

## Files
New: `warera-client/src/verification-source.ts`, `warera-client/test/verification-source.test.ts`, `db/test/company-guard.test.ts`.
Modified: `warera-client/src/index.ts`, `warera-client/test/helpers.ts` (shared tiny tRPC server), `db/src/verification-repo.ts` (guard + result code),
`bot/src/verification.ts`, `bot/src/messages.ts` (EN/AR), `bot/test/verification.test.ts` (+2), `bot/test/bot-harness.ts` (per-player company id).

## Results
@warera/client 180/180 (26 new: code present/absent, renamed both ways, sold company, deleted company 404, foreign owner, missing/malformed owner, `null` list, page failure mid-walk,
25 companies over 3 pages + 3 batches, stale name, player missing, API down, 429, malformed id, attempt-bound hash; playerByName incl. saturation) · db 198/198 (5 new) · bot 158/158 (2 new) ·
core 214 · @aon/client 74 · sync spot-run 51 · web verification-api 5 · typecheck exit 0 (7 workspaces).
Mutation check (7 injected faults: foreign owner counted, vanished company skipped, partial walk used, cached names, saturated=>not_found, player check removed, guard inverted): all detected.

## Not covered / open
- Real-API behaviour of `company.getById` for a company whose `user` is absent is untested against production (fixtured only as a mapper rule); handled as `incomplete`.
- The ticket instructions/texts still describe AoN wording ("Age of Nations player", 30-minute wording in some strings) — Stage 6 (texts).
- Wiring: `BotDeps.game` is still the AoN-typed port; `WareraVerificationSource` is shape-compatible (`playerByName`, `playerCompanies` -> `{companies:[{id,name}]}`) and is plugged in when the sync ports are rebuilt (Stage 5).

# Status

Current state of this repository. Written to be checked, not believed: every "done" line names the file that carries it and the test that proves it. Anything that exists only as a claim in an older document is listed under "Not in the repo".

Last verified: 2026-12-22 against `main` at `d477d9c`.

## Current phase

Stage 6. The platform that came over from the AoN project is complete and tested; the WarEra-specific gap is the country list, and that is the next item.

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

## Not in the repo, needs doing

- **The country list.** `packages/warera-client/src/warera-game.ts` says `countryOptions` and `countryName` are deliberately absent (lines 9 and 18), so the dashboard asks for a country id by hand and the bot prints ids. `PROJECT_STATUS.md` line 17 records the same gap. Nothing in `main` provides a country source, a fixture of a successful `country.getAllCountries` response, or a picker.
- **Real-Discord verification.** The Discord adapter is exercised against a mock only (`packages/bot/test/bot-harness.ts`); `PROJECT_STATUS.md` line 45 says so plainly. Treat any "verified on Discord" claim in older documents as unproven.

## Next items, in order, each as an acceptance test

1. **Expose the country list in the client.** Add a `country.getAllCountries` method and mapper to `packages/warera-client/src/client.ts` and `mappers.ts`.
   - Acceptance: `npm test -w @warera/client` passes with a new test that maps a recorded fixture and returns every country's `_id`, `name` and `code`; the test fails today because no such method exists.
2. **Record the fixture.** Add a successful `country.getAllCountries` response under `packages/warera-client/test/fixtures/`, in the same numbered style as the existing `009_country.getCountryById__nonexistent.json`.
   - Acceptance: the fixture is loaded by the test from item 1, and the file exists with a `__default` suffix in that directory.
3. **Provide it to the dashboard.** Implement `countryOptions()` and `countryName()` on `WareraGame` (`packages/warera-client/src/warera-game.ts`), which the dashboard already reads at `packages/web/src/app.ts` lines 32 and 738-758.
   - Acceptance: `packages/warera-client/test/warera-game.test.ts` asserts both methods exist and that `countryName(id)` returns the fixture's name; today the file states they are absent.
4. **Show names in the picker.** Replace the manual country-id entry with a real country picker in both languages.
   - Acceptance: a jsdom test under `packages/web/test/` asserts the selector renders country names from `countryOptions()` rather than an id field, in Arabic and English.

## Open decisions

- Whether the country list is cached like the other entity lists (the client has a cache; the dashboard already caches options per request via `cachedOptions`).
- What to do when `country.getAllCountries` fails: the current pattern for other pickers is a 503 with `game_unavailable` rather than a guess.
- The AoN section of `PROJECT_STATUS.md` stays, labelled as AoN background; it is not deleted.

## Constraints that must not be broken

- Claude never pushes. Work is delivered as a branch or a patch and is reviewed before it reaches `main`.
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

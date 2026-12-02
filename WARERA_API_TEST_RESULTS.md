# WarEra API automated test results

## M3 organization data validation (2026-12-02)

- Reused saved `party.getById`, party list page, `mu.getById`, `muMember.getByMu`, and `government.getByCountryId` fixtures from `api-smoke-results/2026-12-01T21-36-17-668Z`; no duplicate data collection was performed.
- Targeted live GETs for known Party, MU and Government IDs were attempted through `WarEraOrganizationClient`. All three ended as client `request_failed`, with no HTTP response/status. DNS lookup was denied by the environment; `WARERA_API_KEY` is unset. No live endpoint behavior was confirmed.
- Local checks cover party pagination terminal/error/duplicate cases, party detail-only `members[]` qualification, MU row conflicts and independent owner/member/commander/manager facts, no current MU member qualification without currentness evidence, Government field provenance and machine-title/custom-title/rights separation, transactional append-only snapshots, soft-link join to M2 player profiles, and migration SQL in PGlite.
- Final M3 suite: `npm.cmd run typecheck` passed; `npm.cmd test` passed (11 files / 31 tests); `npm.cmd run build` passed. These are local checks only. No external PostgreSQL database or Discord roles were changed.

## M2 player-profile validation (2026-12-02)

- Existing successful full and lite profile fixtures from `api-smoke-results/2026-12-01T21-11-12-852Z` were reused; no repeat sample collection was requested or needed.
- Normalization contract test reads the saved `user.getUserById` JSON and verifies the observed ID, username, country, level, skills and military rank mappings. Edge tests exercise missing, null, invalid, numeric zero, null parent object and mismatched ID separately.
- API/service tests mock GET responses and verify invalid/mismatched profiles are not persisted. PGlite executes the M1 and M2 SQL; tests prove profile insert/update, null and raw projection retrieval.
- A targeted live API request was not made: DNS lookup for `api2.warera.io` returned `Access is denied` in this environment, and no `WARERA_API_KEY` is configured. Therefore M2 live contract behavior is unverified; no request or key was logged.
- `npm.cmd run typecheck`: passed. `npm.cmd test`: 10 files / 26 tests passed. `npm.cmd run build`: passed. These are local automated checks, not a live API test or external PostgreSQL migration.

## M1 MU ownership review and connectivity check (2026-12-02)

The complete supplied procedure inventory and official OpenAPI input index were reviewed for MU-related details, members, management, leadership, ownership, creation, transfer and takeover. The inventory lists no create/transfer-specific procedure. Relevant procedures and their documented/unknown inputs are cataloged in [WARERA_DATA_COMPATIBILITY_AUDIT.md](</D:/Abdallah/Games/Age Of Nations/WarEra Role Bot/WARERA_DATA_COMPATIBILITY_AUDIT.md>). Saved successful raw responses remain from `2026-12-01T21-36-17-668Z`.

**Owner evidence from existing successful fixtures:** `mu.getById` for `6a2e8f3ca43c96d419ce63ae` returned `user=69d025fc943402fe42a192f5`, `takeover.takenOverBy` with the same ID, `takeover.formerOwner=6976249f7e891b8ec53d15d8`, and `roles.managers[]` containing that former-owner ID. `roles.commanders[]` contained the current `user` plus another player. Other saved units show commander can differ from `user`, and an empty commander list does not erase the unit-level `user`. M1 therefore uses only `mu.user` as owner; manager, commander, former owner and takeover actor are never substitutes.

No pre/post takeover pair or reclaim transition was available. The official OpenAPI has no response schemas. This validates the `mu.user` mapping on captured current/takeover records; it does not establish exactly when that field changes during future transfer/reclaim events.

The expanded script was rerun to probe three additional saved MU IDs and `mu.getManyPaginated` with the takeover target/former-owner `userId` filters. This run is saved at [`api-smoke-results/2026-12-01T22-00-03-721Z`](</D:/Abdallah/Games/Age Of Nations/WarEra Role Bot/api-smoke-results/2026-12-01T22-00-03-721Z>). It made 22 GET-only procedure attempts, but **none reached the API**: every request had null HTTP status and `curl: (6) Could not resolve host: api2.warera.io`. No API key was configured or logged. This failed run adds no response evidence and does not replace earlier successful fixtures.

## Expanded read-only run (2026-12-01T21-36-17-668Z)

The script was extended with party, MU, company and inactive-member follow-up probes. All calls were GET-only and saved under [`api-smoke-results/2026-12-01T21-36-17-668Z`](</D:/Abdallah/Games/Age Of Nations/WarEra Role Bot/api-smoke-results/2026-12-01T21-36-17-668Z>). No API key was configured. This supplements, and does not replace, the original run summarized below.

| Procedure / check | Result | Conclusion boundary |
|---|---|---|
| `user.getUsersByCountry` pages 1–2 | 10 items and `nextCursor` on each page | Cursor continuation confirmed; traversal did not reach terminal page, so roster completeness is not confirmed. |
| `party.getManyPaginated` pages 1–2 | 20 `items` and `nextCursor` on each page | Cursor continuation confirmed; full enumeration and country filtering remain unverified. |
| `party.getInactiveMemberIds` | Required `partyId` (empty input returned structured 400); sample returned four player ID strings | Output is an ID-string array for tested party. Inactive semantics require correlation checks. |
| Party inactive correlation | All 4 inactive IDs were also in sampled `members[]`; one profile retained the party ID and had no `hasLeftParty` field | Evidence is retained for diagnostics. Owner decision governs: configured-party `members[]` alone determines bot member qualification; inactive IDs do not subtract membership. |
| `mu.getManyPaginated` pages 1–2 | 10 `items` and `nextCursor` on both pages | Cursor continuation confirmed; no terminal traversal. |
| `muMember.getByMu` | 23 rows with `_id`,`mu`,`user`, damage/help counters and timestamps | For sampled MU, its 23 `user` IDs exactly matched `mu.getById.members[]` (23/23). No current/former marker was observed; broader semantics unknown. |
| MU leadership/owner cross-check | In takeover unit, `user == takeover.takenOverBy`; `formerOwner` equals the distinct manager ID. Other saved units show commanders can differ or be empty. | Use `mu.user` as owner, independently from commanders, managers, former owner and takeover actor. No before/after transition pair exists. |
| `company.getCompanies` with `perPage:1` | Page 1 returned one ID and cursor; page 2 returned one ID and no cursor | Cursor continuation and terminal response observed for one player with two companies. Does not establish complete enumeration across all players/states. |
| `company.getById` cross-check | Both company IDs fetched; sampled `user` matched the target profile ID and `name` was a string | Corroborates candidate company proof. Authoritative current-owner semantics and rename visibility/cache delay still need confirmation. |

Raw output includes per-call status/error/response shape and response bodies. The smoke harness remains a limited discovery instrument: its successful responses do not prove completeness, current-vs-historical meaning, API key policy, rate-limit scope, or production safety.

Run date: 2026-12-01 (API responses observed from the live host). The final successful run used the reusable script in this workspace. All calls were GET-only and read-only. No API key was configured, and no key value is written to output. Raw response bodies are stored under [`api-smoke-results/2026-12-01T21-11-12-852Z`](</D:/Abdallah/Games/Age Of Nations/WarEra Role Bot/api-smoke-results/2026-12-01T21-11-12-852Z>).

The earlier transport discovery requests were also GET-only: official docs page, Swagger initializer, and candidate common OpenAPI paths. The docs initializer embedded the OpenAPI document directly. The supplied Explorer URL (`/api`, both with and without trailing slash) returned HTTP 404 `{"detail":"Not Found"}`; therefore its live frontend registry could not be independently re-extracted during this run. The 144 procedure names in the catalog are the names already supplied by the user.

## Results

| Procedure | HTTP | Observed data structure | Key observations |
|---|---:|---|---|
| `country.getAllCountries` | 200 | `result.data`: array of 181 objects | Each sampled item has `_id`, `name`, `code`; also observed `govType`, `rulingParty`, `allianceId` and additional country fields. `ratelimit-limit` was 100. |
| `country.getCountryById` | 200 | `result.data`: object | Returned Egypt `_id`, `name`, `code`, `govType`, `rulingParty`, `allianceId` among other keys. |
| `user.getUserById` | 200 | `result.data`: object | Returned player profile with `country`, `leveling`, `skills`, `militaryRank`, `stats`, `rankings`, `party`, `mu`. |
| `user.getUserLite` | 200 | `result.data`: object | Returned lighter profile: `_id`, `username`, `country`, `leveling`, `isActive`, `militaryRank`, `stats`, `rankings`, `mu`; no `party` in this response. |
| `user.getUsersByCountry` page 1 | 200 | object `{items,nextCursor}` | `items` length 10; cursor present. |
| `user.getUsersByCountry` page 2 | 200 | object `{items,nextCursor}` | Submitted page 1 cursor; `items` length 10 and another cursor present. Two pages confirm continuation format, not the final-page/complete-list behavior. |
| `government.getByCountryId` | 200 | `result.data`: object | Keys include `congressMembers`, `president`, `vicePresident`, `ministers`, `customTitles`. |
| `party.getById` | 200 | `result.data`: object | Keys include `country`, `members`, `councilMembers`, `leader`, `treasurer`, `congressList`, `primaryWinner`. |
| `mu.getById` | 200 | `result.data`: object | Keys include `country`, `user`, `members`, `roles`, `takeover`; `user` is used as current owner based on the captured takeover correlation and cross-unit comparisons. |
| `company.getById` | 200 | `result.data`: object | Returned `_id`, `user`, `name`, confirming the fields needed for the proposed proof mechanism exist in this sampled response. |
| `company.getCompanies` | 200 | object `{items}` | Two company IDs for the sample player; no `nextCursor` in this response. |
| `region.getById` | 200 | `result.data`: object | Returned region details and `country`; useful for existence/relationship checks, not sufficient alone for roles. |
| `search.searchAnything` | 200 | object with ID arrays and `hasData` | Returned keys `userIds`, `muIds`, `countryIds`, `regionIds`, `partyIds`, `allianceIds`, `hasData`. |

No HTTP errors occurred in the final run. Every observed response was valid JSON. The first attempted tRPC input wrapper `{ "json": { ... } }` was rejected with HTTP 400 and a validation error reporting the expected root field as missing. Retesting with a plain object in `input` succeeded; that successful representation is now used by the script.

## Transport, rate and pagination evidence

- The live tRPC GET route accepted `GET /trpc/user.getUserById?input=%7B%22userId%22%3A...%7D` and returned 200. The `X-API-Key` header was not sent because `WARERA_API_KEY` is absent in the environment.
- Valid responses included `ratelimit-limit: 100`, plus `ratelimit-remaining` and `ratelimit-reset`. The counter changed/reset during the run; this is live-window behavior and not proof of quota scope. It conflicts with the supplied 200/min note.
- User country pagination is confirmed to accept documented `{countryId, limit, cursor}` and return `items` plus `nextCursor`. The test deliberately stopped after page 2; it does not enumerate the full country.
- Company listing inputs are documented as `{userId, perPage, cursor}`. The sampled result had two IDs and no `nextCursor`, so page continuation was not attempted and completeness is not proven.

## Reproduction

```powershell
$env:WARERA_API_KEY = '<optional approved key>' # omit when testing public access
node .\scripts\warera-api-smoke.mjs
```

Optional IDs can be overridden using `WARERA_PLAYER_ID`, `WARERA_COUNTRY_ID`, `WARERA_REGION_ID`, `WARERA_PARTY_ID`, `WARERA_MU_ID`, and `WARERA_COMPANY_ID`. Results are saved under a timestamped `api-smoke-results` folder (or `WARERA_OUTPUT_DIR`). The script sends only GET requests to a fixed source-code allowlist, observes a conservative 700 ms delay between probes, and writes neither the API key nor request headers to logs. Raw API data is stored locally and may contain public game profile data.

## Verification boundary

The test establishes behavior for these inputs/responses at one timestamp. It does not establish response schemas, total pagination completeness, error/retry behavior, authentication requirements, current-vs-historical semantics, a stable quota, batch request behavior, or a key-global limit. See [`WARERA_API_AUDIT.md`](</D:/Abdallah/Games/Age Of Nations/WarEra Role Bot/WARERA_API_AUDIT.md>) for the exact unresolved probes.

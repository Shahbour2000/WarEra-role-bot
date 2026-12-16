# Stage 2 plan — `@warera/client` (not implemented yet)
Evidence: probe v3 fixtures (`20261204-120807`). Only procedures with a real fixture are implemented; the rest stay out.

## Endpoint status (fixture-backed?)
| Procedure | Fixture | Implement |
|---|---|---|
| user.getUserLite | 001 (+404/400 cases 002,012) | yes |
| user.getUserById / getUserSkills | 003/004 (errors) + datasets/skills_sample.json | yes (skills shape from dataset) |
| user.getUsersByCountry | 023, 024 | yes (cursor) |
| company.getCompanies | 019–021, 011 (null) | yes (cursor, null = unknown) |
| company.getById | datasets/companies_getById.json, 005, 013 | yes |
| manager.getByCompanyId | 006 (null) | not needed (ownership via getById.user) |
| government.getByCountryId | datasets/government_census.json, 010 | yes |
| party.getManyPaginated / party.getById | 025, 007, 014 | yes |
| mu.getById / mu.getManyPaginated | 026, 027, 008, 015 | yes (search only; no country/userId filter) |
| search.searchUsers | 028 | yes (<=5 prefix hits) |
| ranking.getRankingPage | 018, 022 | not needed (damage from Lite) |
| country.getAllCountries / getCountryById | 009, 016 only (errors) | **list shape not fixtured: hold until a fixture exists** |

## Layers (new package; `@aon/client` untouched)
1. `transport` — GET `?input=`, plain JSON; envelope parser; error taxonomy -> `Fetched` (`ok|not_found|rate_limited|error|incomplete`); local `^[0-9a-f]{24}$` check; timeouts.
2. `limiter` — one process-wide queue, ~80 units/min, header-driven (`ratelimit-*`), stop on 429 until Retry-After/reset, bounded backoff+jitter.
3. `batch` — up to 10 procedures/request (cost 1 verified), 207 per-item mapping, split on failure.
4. `cache` — TTL + in-flight dedup.
5. `pagination` — cursor adapters; complete iff `nextCursor` absent and page < limit.
6. `mappers` + runtime validation (strict; unknown shape => `error`), fixture-driven tests; failure injection tests.

## D5 (verified against `government_census.json`, 181 countries)
Government object keys: `_id,country,congressMembers,__v,dates,president?,vicePresident?,ministers[],customTitles?` (+ legacy `minOf*` in 4). There is **no position registry**:
custom positions exist only as `ministers[].customTitle` on an appointment; `customTitles` holds only president/vicePresident display names.
Therefore *vacant*, *deleted* and *renamed* custom positions are indistinguishable (all = zero holders). Behavior:
- President/VP/7 standard `title` types: vacancy is real -> revoke role from ex-holder (complete data only).
- Custom label with >=1 holder: revoke from members no longer holding it.
- Custom label with 0 holders: UNKNOWN -> no revoke, no mapping deletion; dashboard warning. Admin removes the mapping manually.
- Discord role deletion on mapping removal: only if the bot created it for that mapping (stored flag), unused elsewhere, and not privileged; never an admin-selected role.
- Open option for later (owner decision, not built): per-mapping opt-in "revoke when vacant", with the documented risk that a rename would revoke.

---
# Stage 2 — implementation status (2026-12-05)
Package `packages/warera-client` (`@warera/client`), depends only on `@aon/core` (`Fetched` type). `@aon/client` untouched.

## Verified facts the implementation relies on (from probe v3 fixtures)
- single: `GET /proc?input=<json>` → `{"result":{"data":X}}`; errors `{"error":{message,code,data:{code,httpStatus,path}}}`.
- batch: `GET /p1,p2?batch=1&input={"0":..}` → array of envelopes, HTTP 200 (all ok) or 207 (mixed); batch of 5 and 10 = 1 rate unit (R9 deltas).
- unknown id → 404 NOT_FOUND; **unknown procedure → also 404** (treated as error); bad id → 400 (user) / 500 Cast (company, party, mu, country).
- `manager.getByCompanyId` unknown → 200 `data:null`; `company.getCompanies` unknown user → 200 `items:[]`.
- pagination: `nextCursor` present ⇒ more; absent ⇒ last page. Size params differ: `limit` (users/parties/mu), `perPage` (companies). `company.getCompanies` returns company IDS.
- `getUserLite` has no skills; skills come from `user.getUserSkills` (`leveling.totalSkillPoints`, `skills.<code>.level`).
- rate headers: `ratelimit-limit/remaining/reset/policy` (100 per 60 s).

## Still UNVERIFIED (implemented defensively, flagged in code)
- 429 response shape / `Retry-After` (never provoked): seconds, HTTP-date, `ratelimit-reset`, else 60 s.
- Batch larger than 10 (capped at 10).
- Raw 200 envelopes of `user.getUserSkills`, `company.getById`, `party.getById` were not saved as fixtures (only 404s + derived dataset summaries). Their mappers require only the keys proven by the datasets / M1 findings; test inputs for them are marked "derived".
- Whether `party` membership/`getUserById.party` is needed for single users: not exposed (use `listParties`/`getParty` members[]).

## Not exposed on purpose
`country.getAllCountries` (no list fixture), `ranking.*`, `manager.getByCompanyId`, `user.getUserById`.

## Test results
152 tests / 6 files: limiter 10, transport 41, cache 13, pagination 11, mappers 49, client 28 (+ mutation check: 9 injected faults, all detected).

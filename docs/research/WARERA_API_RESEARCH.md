# WARERA_API_RESEARCH.md — rev 4 (2026-12-04) — evidence from probe v2 (41 req) + probe v3 (356 req + 2 damage snapshots, 0×429, anonymous)
Labels: **[V]** verified in a real response · **[I]** inferred from limited samples · **[U]** UNKNOWN (design must fail safe).
Fixtures: `docs/probe-v3/20261204-120807/{fixtures,datasets}` (was `probe-output-v3/` when the probe ran) (public game ids/usernames; no key/cookie stored).

## 1. Transport, envelope, errors, limits
| Item | Finding |
|---|---|
| Base / auth | `https://api2.warera.io/trpc`, anonymous works for everything used **[V]**. API-key benefit **[U]** (not assumed, D6). |
| Request format | `GET /{proc}?input=<urlencoded plain JSON>` **[V]**; superjson-wrapped input rejected **[V]**. Batch: `GET /{p1},{p2}?batch=1&input={"0":…,"1":…}` **[V]** (5 and 10 items). |
| Unknown input keys | **silently ignored** (e.g. `page`, `offset` on `company.getCompanies` returned page 1 again) **[V]** → client must only send documented keys; a "second page" must be proven different. |
| Success / error envelope | `{"result":{"data":…}}`; `{"error":{"message","code","data":{"code","httpStatus","path"}}}` **[V]** |
| Unknown entity | HTTP **404** + message `<Entity> not found.` (`Users`, `Companies`, `Parties`, `Mus`, `Countries`, `Governments`) **[V]** for user/company/party/mu/country/government by id. |
| **Soft-empty (not 404)** | `manager.getByCompanyId` unknown company → 200 `null`; `company.getCompanies` unknown user → 200 `null` (NOT `{items:[]}`) **[V]** → `null` is **unknown**, never "no companies". |
| Malformed id | `user.*` → 400 zod "Invalid user id"; company/party/mu/country → **500** "Cast to ObjectId failed" **[V]**. Validate `^[0-9a-f]{24}$` locally; 500 = error, never "not found". |
| Unknown procedure | 404 `No procedure found on path "…"` **[V]** (same status as entity-not-found → distinguish by message/`data.path`). |
| Validation | 400 + zod issue list **[V]**; useful to discover enums/maxima. |
| Rate limit | headers `ratelimit-limit: 100`, `ratelimit-policy: 100;w=60`, `ratelimit-remaining`, `ratelimit-reset` (seconds) **[V]**; every HTTP request incl. 4xx/5xx costs 1 **[V]**. **A batch of 5 and a batch of 10 each cost exactly 1 unit [V]** (remaining decreased by 1 per HTTP request). 429 / `Retry-After` never observed **[U]**; per-IP vs global scope **[U]**; max batch size >10 and POST-batch **[U]**. |
| Batch semantics | HTTP **207**, array of per-item `{result|error}`; one bad item does not fail the others **[V]**. |
| Max page sizes | `user.getUsersByCountry`, `mu.getManyPaginated`, `party.getManyPaginated` limit ≤ **100**; `company.getCompanies` perPage ≤ **100**; **`ranking.getRankingPage` limit ≤ 50** **[V]** (zod `too_big`). |
| Latency / cache | p50 248 ms, p95 538 ms; Cloudflare `DYNAMIC` (no edge caching), `company.getById` fresh each call **[V]**. |

## 2. Pagination (per procedure; never generalise)
- Cursor format `v2.<base64url JSON>` (`[{t:"date",v},{t:"str",v:id}]`) — opaque; passing an id as cursor → 500 **[V]**. Only cursors taken from a response may be sent.
- **Terminal signal observed:** `nextCursor` key absent on the last page **[V]** (`user.getUsersByCountry`: 5 pages with cursor, 6th page of 54 items without; `company.getCompanies perPage:3` → cursor present, `perPage:100` → absent for 10 companies; cursor-page-2 returned different items).
- Client rule: complete ⇔ `nextCursor` absent **and** page count < limit; absent cursor on a *full* page ⇒ `incomplete`.
- `party.getManyPaginated` (4 countries, 23–41 parties) and `mu.getManyPaginated` return `{items,[nextCursor]}`; MU list had a cursor on all 6 pages (600 units, total unknown) **[V]**.

## 3. Entities
### 3.1 Player (`user.getUserLite`, `user.getUserById`, `user.getUserSkills`) [V]
- Lite: `_id, username, country, dates, leveling, isActive, militaryRank, createdAt, stats{damagesCount}, rankings{…}, infos{presidentOf,congressMemberOf}, avatarUrl, mu, …`. Full adds `party, region, location, skills, equipment, …`. `getUserSkills` → `{_id, skills, leveling, dates}` (levels identical to full profile 3/3).
- **`country` = citizenship [V/I]:** 20/20 spot-checked Egyptian citizens (from the citizen list) have `country == Egypt` although their `region`/`location` differ (10 distinct regions) → `country` is the nationality field; `region/location` are residence. ⇒ proxy-citizen roles (AoN "in-game nationality = configured country") are directly portable.
- **`stats.damagesCount` absent for players with no damage** (4 of 6 newest players: key missing, no ranking row) — absent ≠ 0 for our purposes → **unknown** (no rank change/removal).
- Damage: `stats.damagesCount == rankings.userDamages.value == ranking row value` [V]; weekly separate. Test player: 60,575,311 (Dec 3) → 63,688,974 (Dec 4): increased; 2 later snapshots (+1.1 h) unchanged (inactive) and consistent; ranking snapshot `updatedAt` advances (~hourly) and lags live. **Season/reset behaviour [U]** (no decrease observed in ~1 day).
### 3.2 Skills & levelling (D4) [V on 21 players: 20 Egypt citizens + v2 test player; high-level players not sampled — probe bug, ranking limit max is 50]
- 14 codes: `energy, stamina, health, hunger, attack, companies, production, criticalChance, criticalDamages, armor, precision, dodge, lootChance, management` (no `entrepreneurship`). Skill objects `{level,value,total,prestige,…}`; **no max level and no category/build field** anywhere (key search for build/class/archetype/… empty) → the 70 % fallback applies.
- `leveling`: `{level,xp,totalXp,availableSkillPoints,spentSkillPoints,totalSkillPoints,freeReset,prestige,prestigeLevel,…}`. `total = spent + available` (21/21); **`total = 4 × level`** (21/21; AoN's `4×(level−1)` is wrong here).
- **Cost model: reaching level L costs L ⇒ spent = Σ L(L+1)/2 over skills** — matches `spentSkillPoints` for 21/21 (AoN schedule 1,1,2,3,4,5,6,8,9,10 and Σlevels fail for any player with a skill ≥ 4). `stamina` level 0 for all (non-investable like AoN) **[I]**. Max level seen 10 (energy, production, management); cap [U].
- Prestige: 2/20 have `prestigeLevel:1` **and** one skill with `prestige:1`; their spent/triangular still matches. Out of scope (D4) ⇒ classification `insufficient`.
### 3.3 Companies [V]
`company.getCompanies {userId, perPage≤100, cursor?}` → `{items:["<companyId>",…], nextCursor?}` (ids only). `company.getById` → `{_id,user(owner),region,itemCode,name,updatedAt,…}`; **all 10 listed companies of the test player have `user == player`**. `manager.getByCompanyId` → `null` for 10/10. **[U]** (sample failed): whether listings of *other* players can contain non-owned (managed) companies; rename propagation delay (no rename test per D1); name length limit. Freshness: two consecutive `getById` identical, no caching headers.
### 3.4 Citizens [V]
`user.getUsersByCountry {countryId, limit≤100, cursor}` → `{items:[{_id,createdAt}], nextCursor?}`, newest first. Egypt: **554 ids over 6 pages, terminal signal observed (PROVEN)**; `country.currentPopulation` = 553 (1 joined during the scan), `rankings.countryActivePopulation` = 411 (active subset — not the citizen count). Test user present.
### 3.5 Government [V on all 181 countries]
`government.getByCountryId` → `{_id,country,president?,vicePresident?,ministers[],congressMembers[],customTitles?,dates,__v}`; 181/181 OK, `country` matches request.
- `president` missing in 1 country (Finland), `vicePresident` missing in 4 → vacancy is represented by an absent key.
- `customTitles` (67 countries) holds only `{president?, vicePresident?}` display strings.
- `ministers[]` = **appointments**: `{user, title, rights[], appointedAt, customTitle?, badgeGrantedAt?}` (1,148 total).
- **`title` is one of 7 fixed types:** `minOfDefense` (298), `advisor` (225), `minOfEconomy` (182), `minOfForeignAffairs` (157), `minOfInterior` (104), `chiefOfStaff` (99), `minOfCommunication` (83).
- **Several holders per type are normal** (max in one country: Defense 17, Advisor 14, Communication 6, Chief of Staff 6, Foreign Affairs 5, Interior 5, Economy 3); 112 countries repeat a title. No user holds two appointments (0 countries).
- **`customTitle`** (648 appointments, ≤32 chars, any script/emoji, no leading/trailing spaces) is a free display name on any title type, not an identifier: the pair (title, customTitle) repeats in 50 countries; 13 countries have case-insensitive duplicate custom titles.
- **No stable position id exists.** `rights[]` is a per-appointment permission list over 13 values (`manageCitizenshipApplications, manageInventory, manageMercenaryContractProposals, manageMercenaryContracts, manageResistance, manageStateArmyMembers, openBattle, pinArticle, pinMessage, postAnnouncement, registerTournament, setOrders, upgradeRegion`); 40–60 distinct rights-sets per type (so rights do not identify a position either).
- 4 countries (Uzbekistan, Sweden, India, Guinea-Bissau) carry legacy top-level `minOfDefense/minOfEconomy/minOfForeignAffairs` user-id fields alongside `ministers[]` — semantics [U] → **ignored**.
- `congressMembers[]` = user ids [V].
### 3.6 Parties [V: Egypt 23, Algeria 40, Iraq 24, Morocco 41 = 128 parties]
`party.getManyPaginated {countryId, limit≤100}` → `{items:[full party objects]}` (no cursor seen; all lists < limit). List item == `party.getById` (2/2). `members[]` strings. `leader` absent in 18/128, `treasurer` absent in 88/128; when present they are always ∈ `members` (110/110, 40/40); `councilMembers ⊂ members` 128/128; leader ∈ council in 68. `congressList` is absent/empty/array of ids (all ⊂ members). **One party has a duplicated member id; one user appears in 2 parties of the same country** ⇒ "one party per user" is NOT guaranteed. `party.getInactiveMemberIds` ⊂ `members` 30/30 ⇒ activity flag only.
### 3.7 Military units [V on 600 units, 107 countries; list incomplete]
`mu.getById`/list item: `{_id,user(owner),name,country,region,members[],roles{managers[],commanders[]},…}`.
- **Owner is not necessarily a member:** owner ∈ members in 357/600; owner ∈ commanders in exactly those 357. ⇒ `unit_owner` must come from `mu.user` independently of `user.mu`.
- `commanders ⊂ members` 600/600; 168/600 units have **no commander**; `managers ⊄ members` in 270/600 (irrelevant, D3). No user in two units (0).
- `mu.getManyPaginated`: `countryId` param is **not** a filter (identical first page) **[V]**; `search` works (case-insensitive, "Kemet" 4 hits incl. test unit) **[V]**; `userId`/`memberId` semantics inconclusive (both returned the unit for owner) **[U]** → do not use; `user.getUserLite.mu` agrees with unit membership 10/10 **[V]**. Units of a country: filter by `country` client-side (21 Egyptian units among the first 600).
- Ranking types include `muDamages, muWeeklyDamages, …` (full enum in `errors.rankingTypesParsedFromError`, truncated there; full list in fixture 018).
### 3.8 Search [V]
`search.searchUsers {searchText}` → array of ≤ **5** user ids, case-insensitive **prefix** match (all 5 resolved hits start with the query); 1-char and 2-char queries also return 5; no match → `[]`. Exact name can be crowded out by >5 prefix matches **[U ordering]** → `/link` must accept a player id as fallback.
### 3.9 Docs
`https://api2.warera.io/docs/` is Swagger UI (HTML); the spec itself is loaded by `swagger-ui-init.js` (not captured; no procedure list obtained) **[U]** — not needed.

## 4. Still UNKNOWN (all handled by fail-safe design; none blocks implementation)
company-list ownership of non-owned companies · rename propagation delay · company-name max length · max batch size / POST batch · 429 format / `Retry-After` / per-IP scope · API-key benefit · damage reset/season · max skill level · full MU count · semantics of legacy minister fields and MU `userId` filter.

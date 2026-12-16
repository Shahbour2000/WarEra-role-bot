# WarEra API Reference (bot-relevant)

المصدر الكامل للإجراءات ونتائج الفحص: `WARERA_API_CATALOG.md`, `WARERA_API_AUDIT.md`, `WARERA_API_TEST_RESULTS.md` و`api-smoke-results/`. هذا ملخص الحقول المستعملة فقط. client يرسل GET إلى tRPC ويضع المفتاح في `X-API-Key` server-side؛ لا يسجل المفتاح. smoke/API response الخام قديم نسبيًا، لذلك لا يدل وحده على توافر حي اليوم.

| الغرض | Procedure / observed fields | الحالة وحدود الاستدلال |
|---|---|---|
| ملف لاعب | `user.getUserById({userId})`: `_id`, `username`, `country`, `region`, `location`, `dates.citizenSince`, `isActive`, `leveling.{level,xp,totalXp,spentSkillPoints,totalSkillPoints}`, `skills.*`, `militaryRank`, `stats.damagesCount`, `mu`, `party`, `avatarUrl` | fixture confirmed; `NormalizedPlayer` يحتفظ بحالة كل حقل ومصدره. غياب الحقل ليس صفرًا. |
| Lite profile | `user.getUserLite`: `_id`, `username`, `country`, `militaryRank` وغيرها في fixture | confirmed sample؛ لا يفترض أنه بديل كامل للملف. |
| Skills | `user.getUserSkills`: `skills`, `leveling`, `dates` | fixture confirmed؛ semantics/تكاليف النقاط/Prestige policy غير مؤكدة. |
| Country roster IDs | `user.getUsersByCountry({countryId,limit?,cursor?})`: `data.items[]` عناصر `_id`,`createdAt`; `nextCursor` | cursor observed; لا يثبت وحده اكتمال السكان أو معنى ترتيبهم. |
| Countries | `country.getAllCountries`, `country.getCountryById`: sample country `_id`,`name`,`code`, fields أخرى | sample evidence موجود؛ live completeness غير مثبتة. |
| Government | `government.getByCountryId`: `country`, `president`, `vicePresident`, `congressMembers[]`, `ministers[]` مع `user`, `title`, `rights`, `customTitle`, dates | exact values retained; title meaning/mapping unverified. customTitle/rights لا يصنفان مناصب. |
| Party | `party.getById`: `_id`,`country`,`members[]`,`leader`,`councilMembers[]`,`treasurer`; `party.getManyPaginated`: `items[]`,`nextCursor` | sample schemas confirmed. membership follows agreed `members[]`; do not subtract inactive IDs. |
| MU | `mu.getById`: `_id`,`country`,`user`,`members[]`,`roles.commanders[]`,`roles.managers[]`,`takeover`; `muMember.getByMu` rows | owner `user` separate from commands/managers and former owner. Membership currentness unresolved. |
| Company verification | `company.getCompanies({userId,...})` returns IDs; `company.getById`: `_id`,`user`,`name` | one observed owned company; complete-list/pagination and trustworthy verification coverage not confirmed, so production proof blocked. |
| Account proof safety | Companies are enumerated from `company.getCompanies.items[]`, then details fetched through `company.getById` | saved responses show no terminal cursor and a repeated ID on a later probe; exact `user === playerId` is observed in one detail only. Both verification env gates remain false by default. Never use a missing match as a negative unless every page and company detail is proven complete. |
| Embassy eligibility | Current `user.getUserById.country`; direct `government.getByCountryId.president`, `.vicePresident`, and `ministers[]` fields `user`/`title` | fixture confirms fields and exact machine title `minOfForeignAffairs`; custom titles/rights are excluded. Application and approval each fetch current data. |
| Search | Explorer includes `search.searchUsers`, `search.searchMus`; saved examples return ID arrays | no production service/contract in current client; exact input validation and complete search behavior require API docs/fixtures. |
| API request constraints | API client GET, rate limiter and response-header observation, API key server-side | live DNS/API validation unavailable in previous M1–M3 probes. Do not claim current status from old fixtures. |

Normalization and source paths are implemented in `src/domain/player-profile.ts` and `src/domain/organizations.ts`; client allowlist is in `src/api/schemas.ts`. A supported endpoint in Explorer is not proof that its result is complete or semantically sufficient.

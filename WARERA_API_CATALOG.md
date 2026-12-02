# WarEra API catalog

## Discovery result

The official docs URL, `https://api2.warera.io/docs/`, serves Swagger UI. Its initializer (`/docs/swagger-ui-init.js`) embeds an OpenAPI 3.0.0 document, API version `0.17.4-beta`, with 39 paths and server base `/trpc`. This was retrieved and parsed by read-only GET. The document provides summaries, some request-body input schemas and enums, but no response object schemas: every documented success response is `200` with an empty description. It is therefore machine-readable for a subset of procedure names and inputs, but not for response field types.

The OpenAPI operations are represented as `POST` with JSON request bodies. The same spec description says every call is `GET`, and live GET calls to `https://api2.warera.io/trpc/<procedure>?input=<encoded-json>` succeeded. For example, `user.getUserById` accepts `?input={"userId":"…"}` (a plain JSON object, not a `{ "json": ... }` wrapper). Treat GET as the verified wire behavior and the POST OpenAPI verb as a documentation inconsistency. No POST operation was invoked.

## Explorer procedure inventory

The API Explorer advertises 144 procedures. Direct read-only GETs to the supplied `https://warera.realmarijn.nl/api` and `/api/` routes returned HTTP 404 `{"detail":"Not Found"}` during this audit. Therefore the following inventory is transcribed from the Explorer list provided with the task; I could not inspect the live Explorer page or its frontend bundles. A `†` marks a procedure also present in the official embedded OpenAPI document (39 total). The remaining entries are Explorer inventory only, without machine-extracted input/response schemas here.

| Namespace | Procedures |
|---|---|
| alliance | `getById`, `getStrategicResourceBonuses`, `getManyPaginated`, `getByIds` |
| article | `getArticleById`†, `getArticleLiteById`†, `getArticlesPaginated`†, `getPinnedArticles`, `getWelcomeArticleByCountryId` |
| articleInteraction | `getArticleLikers`, `getArticleDislikers`, `getArticleTippers`, `getArticleGemTippers` |
| assetSale | `getLastSkinGifts` |
| battle | `getBattles`†, `getById`†, `getLiveBattleData`†, `getActiveBattlesByCountry`, `getViewersCount` |
| battleLootSummary | `getByBattleAndUser`† |
| battleOrder | `getByBattle`† |
| battleRanking | `getRanking`†, `getPrivateMercenaryDamage` |
| company | `getById`†, `getCompanies`†, `getProductionBonus`, `getRecommendedRegionIdsByItemCode` |
| contribution | `getCountryUnrestContributions`, `getRegionContributions` |
| country | `getAllCountries`†, `getCountryById`†, `getUnrestData`, `getStrategicResourceBonuses` |
| countryDiplomacy | `getByCountry` |
| donation | `getManyPaginated`, `getTotalDonations` |
| election | `getElection`, `getElections` |
| employee | `getMyEmployees`, `getMyWorkforceSummary`, `getCompanyEmployees`, `getCompanyRoster`, `getCompanyEstimate`, `getManagerPointValue`, `getById` |
| employeeEvent | `getMine`, `getPendingCount`, `getHistory` |
| event | `getEventsPaginated`† |
| gameConfig | `getMaxBountyRate`, `getDates`†, `getGameConfig`† |
| gameStat | `getEquipmentAvgByCode`, `getPpMoneyValue`, `getWorldDevelopment`, `getBadgeStats`, `getMilestoneStats`, `getPpMoneyValueByItem` |
| giveaway | `getManyPaginated` |
| government | `getByCountryId`†, `getCongressSeats` |
| inventory | `fetchCurrentEquipment`† |
| itemOffer | `getById`† |
| itemTrading | `getItemTrading`, `getPrices`† |
| league | `getUserLeague` |
| manager | `getByCompanyId` |
| managerOffer | `getManyPaginated`, `getWageStats`, `getByCompanyId` |
| map | `getMapData` |
| mercenaryContractAuction | `getPaginatedAuctions`†, `getActiveAuctions`, `getBidEligibility` |
| mu | `getById`†, `getManyPaginated`†, `getReputationBuyStatus` |
| muLeague | `getMuLeague`, `getDivisionCounts` |
| muMember | `getByMu` |
| muSponsorship | `getSponsorable`, `getByCountry`, `getActiveByCountryPaginated`, `getForMu` |
| party | `getById`, `getManyPaginated`, `getInactiveMemberIds` |
| poll | `getPoll`†, `getPollVoters`† |
| ranking | `getRanking`†, `getRankingPage`†, `getRankingAround`† |
| rankingSnapshot | `getEntityRecentRanks`, `getHistory`, `getPreviousRanks` |
| region | `getAll`, `getById`†, `getRegionsObject`† |
| round | `getById`†, `getLastHits`† |
| sanction | `getPaginated` |
| search | `searchAnything`†, `searchMus`, `searchUsers` |
| shop | `getLastGifts`, `getSubscribedUsers`, `getTopGiftGivers` |
| skinStudio | `getImageVersions` |
| stateArmyExpense | `getOverview`, `getLedger` |
| subGiftDrop | `getView`, `getEntrants` |
| tournament | `getById`, `getLastTournament`, `getManyPaginated` |
| tournamentTeam | `getById`, `getByTournamentId` |
| tradingOrder | `getPublicOrdersByOwner`, `getTopOrders`†, `getTopOrdersPerItemCode` |
| transaction | `getPaginatedTransactions`† |
| upgrade | `getUpgradeByTypeAndEntity`†, `getMapUpgrades` |
| upgradeConstruction | `getMapConstructions`, `getRegionConstructions`, `listConstructions` |
| user | `getUserById`†, `getUserLite`†, `getUsersByCountry`†, `getUserSkills`, `getTodayClaimCount` |

## OpenAPI input index

All 39 paths in the embedded spec are listed below. Required fields are marked **required**; all other listed properties are optional. Fields are JSON-schema properties, not response fields. Unless specified, the schema type is `string`; enums, bounds, arrays, and integer/boolean types are called out. `—` means the input schema has no properties.

| Procedure | Documented input properties |
|---|---|
| `company.getById` | `companyId` required |
| `company.getCompanies` | `userId`; `perPage` number 1–100 default 10; `cursor` |
| `country.getCountryById` | `countryId` required |
| `country.getAllCountries` | — |
| `event.getEventsPaginated` | `limit` number 1–100 default 10; `cursor`; `countryId`; `eventTypes` array of enum values (17 event values) |
| `government.getByCountryId` | `countryId` required |
| `region.getById` | `regionId` required |
| `region.getRegionsObject` | — |
| `battle.getById` | `battleId` required |
| `battle.getLiveBattleData` | `battleId` required; `roundNumber` number |
| `battle.getBattles` | `isActive` boolean; `limit` number 1–100 default 10; `cursor`; `direction`=`forward|backward`; `filter`=`all|yourCountry|yourEnemies`; `defenderRegionId`; `warId`; `countryId`; `allianceId` |
| `round.getById` | `roundId` required |
| `round.getLastHits` | `roundId` required |
| `battleRanking.getRanking` | `dataType` required=`damage|points|money`; `type` required=`user|country|mu|alliance`; `side` required=`attacker|defender|merged`; optional `battleId`, `roundId`, `warId`, `limit` 1–100 default 20, `cursor` |
| `itemTrading.getPrices` | — |
| `tradingOrder.getTopOrders` | `itemCode` required; `limit` integer 1–100 default 10 |
| `itemOffer.getById` | `itemOfferId` required (24 hex characters) |
| `ranking.getRanking` | `rankingType` required (documented enum of 37 ranking names) |
| `ranking.getRankingPage` | `rankingType` required; optional `cursor` max 200 chars; `limit` integer 1–50 default 20; `countryId` (24 hex); `muId` |
| `ranking.getRankingAround` | `rankingType` and `entityId` required; optional `countryId` and `muId` |
| `search.searchAnything` | `searchText` required, min length 1 |
| `gameConfig.getDates` | — |
| `gameConfig.getGameConfig` | — |
| `user.getUserLite` | `userId` required (24 hex characters) |
| `user.getUsersByCountry` | `countryId` required; `limit` number 1–100 default 10; `cursor` |
| `user.getUserById` | `userId` required |
| `article.getArticleById` | `articleId` required |
| `article.getArticleLiteById` | `articleId` required |
| `article.getArticlesPaginated` | `type` required=`daily|weekly|top|my|subscriptions|last|saved`; optional `limit` 1–100 default 10, `cursor`, `userId`, `categories` string array, `languages` string array, `positiveScoreOnly` boolean |
| `poll.getPoll` | `pollId` required (24 hex characters) |
| `poll.getPollVoters` | `pollId` required (24 hex); `optionId` required integer 0–9; optional `limit` 1–100 default 20, `cursor` |
| `mu.getById` | `muId` required |
| `mu.getManyPaginated` | `limit` number 1–100 default 20; `cursor`; `memberId`; `userId`; `search` |
| `transaction.getPaginatedTransactions` | `limit` integer 1–100 default 10; `cursor`; optional `userId`, `muId`, `countryId`, `partyId`, `itemCode`; `transactionType` enum or array of enum values |
| `upgrade.getUpgradeByTypeAndEntity` | `upgradeType` required=`bunker|base|pacificationCenter|storage|automatedEngine|breakRoom|headquarters|dormitories`; optional `regionId`, `companyId`, `muId` |
| `battleOrder.getByBattle` | `battleId` required; `side` required=`attacker|defender` |
| `battleLootSummary.getByBattleAndUser` | `battleId` and `userId` required |
| `inventory.fetchCurrentEquipment` | `userId` required |
| `mercenaryContractAuction.getPaginatedAuctions` | optional `countryId`, `battleId`, `status` enum, `cursor`, `limit` number 1–50 |

## Response schema and pagination limits

The OpenAPI document has no response properties for any path, including the 39 paths above. Runtime JSON samples and this audit's smoke test therefore remain empirical shape evidence, not a published response contract. The `user.getUsersByCountry` OpenAPI input defines `countryId`, `limit`, and `cursor`; two live pages returned `result.data.items` and `result.data.nextCursor`. `company.getCompanies` defines `userId`, `perPage`, and `cursor`; the provided and live samples returned `result.data.items` but did not return `nextCursor` for the sampled player, so its actual continuation behavior is still unverified. No response schema can safely be inferred for the other procedures.

The live API emitted `ratelimit-limit: 100` and related remaining/reset headers during this test run. This contradicts the supplied initial note of 200 requests/minute; the observed header is evidence for these requests/time, not a guaranteed global quota contract.

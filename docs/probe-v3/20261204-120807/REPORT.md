# WarEra probe v3.0.0 report

Generated 2026-12-04T12:12:55.580Z - requests sent: 356/600 - base: https://api2.warera.io/trpc - anonymous GET only

> Observed facts only. "UNPROVEN"/"PARTIAL"/"inconclusive" mean the data does NOT justify a conclusion.

## Run health

- HTTP 429 received: **0**
- Requests per phase: preflight=2, errors=21, companies=30, citizens=27, census=181, parties=36, units=23, skills=3, damage=15, search=10, batch=7, docs=1
- Lowest `ratelimit-remaining` observed: 25; limiter waits for window reset: 0; latency p50/p95 ms: 248/538
- Rate-limit-like headers seen: ratelimit-limit, ratelimit-policy, ratelimit-remaining, ratelimit-reset
- Unexpected failed requests (non-2xx outside deliberate error probes): **1**
  - companies ranking.getRankingPage:sample_userDamages -> 400 [
  {
    "code": "too_big",
    "maximum": 50,
    "type": "number",
    "inclusive": true,
    "exact": false,
    "message": "Number must be less than or equal to 50",
    "path": [
      "limit"
    ]
  }
]

## Headlines

- R1 companies: all 10/10 getById.user equal the queried user (managed companies were NOT observed in listings); perPage3 count=3; max companies in 25-player sample=0; managers non-null=0/10
- R3 citizens (Egypt): 554 ids over 6 pages; stop=cursor_key_absent; completeness=PROVEN (cursor present on earlier pages, absent/null on the last); test user: present; spot-check country==Egypt 20/20
- R4 census: 181/181 governments; titles observed: minOfDefense, advisor, minOfEconomy, minOfForeignAffairs, minOfInterior, chiefOfStaff, minOfCommunication
- R5 parties: 128 parties; leaderNotInMembers=0; treasurerNotInMembers=0; councilNotSubset=0; inactive⊂members 30/30
- R6 units: 600 collected; walk completeness=PARTIAL; countryId filter honoured=false; userId/memberId: {"ownerUsedAsUserId_returnsUnit":true,"ownerUsedAsMemberId_returnsUnit":true,"commanderUsedAsUserId_returnsUnit":true,"countsUserIdOwner":1}
- D4 skills: 20 profiles; total=spent+available for all: true; cost-model matches {"triangularCost_levelL_costsL":20,"aonCumulativeSchedule_1_1_2_3_4_5_6_8_9_10":4,"sumOfLevels":4,"of":20,"note":"which cost model reproduces leveling.spentSkillPoints for EVERY sampled player (v2 test player: triangular matches exactly; AoN schedule does not)"}; build-like keys: none
- R7 damage snapshot taken (damagesCount=63688974); players with Lite damage but no ranking row: 0
- R9 batch deltas: s1:1 b5:1 s2:1 b10:1 s3:1

## Details (JSON; full data in analysis.json and datasets/)

### preflight
```json
{
  "liteOk": true,
  "usernameCaptured": true,
  "rateLimitHeaders": {
    "cf-cache-status": "DYNAMIC",
    "ratelimit-limit": "100",
    "ratelimit-policy": "100;w=60",
    "ratelimit-remaining": "99",
    "ratelimit-reset": "60"
  },
  "countries": {
    "ok": true,
    "count": 181,
    "containsEgypt": true,
    "sizeBytesApprox": 605267
  },
  "requests": 2,
  "seconds": 2
}
```

### errors
```json
{
  "rows": [
    {
      "proc": "user.getUserLite",
      "label": "nonexistent",
      "status": 404,
      "ok": false,
      "error": {
        "message": "Users not found.",
        "code": -32004,
        "httpStatus": 404,
        "trpcCode": "NOT_FOUND",
        "path": "user.getUserLite"
      }
    },
    {
      "proc": "user.getUserById",
      "label": "nonexistent",
      "status": 404,
      "ok": false,
      "error": {
        "message": "Users not found.",
        "code": -32004,
        "httpStatus": 404,
        "trpcCode": "NOT_FOUND",
        "path": "user.getUserById"
      }
    },
    {
      "proc": "user.getUserSkills",
      "label": "nonexistent",
      "status": 404,
      "ok": false,
      "error": {
        "message": "Users not found.",
        "code": -32004,
        "httpStatus": 404,
        "trpcCode": "NOT_FOUND",
        "path": "user.getUserSkills"
      }
    },
    {
      "proc": "company.getById",
      "label": "nonexistent",
      "status": 404,
      "ok": false,
      "error": {
        "message": "Companies not found.",
        "code": -32004,
        "httpStatus": 404,
        "trpcCode": "NOT_FOUND",
        "path": "company.getById"
      }
    },
    {
      "proc": "manager.getByCompanyId",
      "label": "nonexistent",
      "status": 200,
      "ok": true,
      "dataIsNull": true
    },
    {
      "proc": "party.getById",
      "label": "nonexistent",
      "status": 404,
      "ok": false,
      "error": {
        "message": "Parties not found.",
        "code": -32004,
        "httpStatus": 404,
        "trpcCode": "NOT_FOUND",
        "path": "party.getById"
      }
    },
    {
      "proc": "mu.getById",
      "label": "nonexistent",
      "status": 404,
      "ok": false,
      "error": {
        "message": "Mus not found.",
        "code": -32004,
        "httpStatus": 404,
        "trpcCode": "NOT_FOUND",
        "path": "mu.getById"
      }
    },
    {
      "proc": "country.getCountryById",
      "label": "nonexistent",
      "status": 404,
      "ok": false,
      "error": {
        "message": "Countries not found.",
        "code": -32004,
        "httpStatus": 404,
        "trpcCode": "NOT_FOUND",
        "path": "country.getCountryById"
      }
    },
    {
      "proc": "government.getByCountryId",
      "label": "nonexistent",
      "status": 404,
      "ok": false,
      "error": {
        "message": "Governments not found.",
        "code": -32004,
        "httpStatus": 404,
        "trpcCode": "NOT_FOUND",
        "path": "government.getByCountryId"
      }
    },
    {
      "proc": "company.getCompanies",
      "label": "nonexistent_user",
      "status": 200,
      "ok": true,
      "dataIsNull": false
    },
    {
      "proc": "user.getUserLite",
      "label": "malformed",
      "status": 400,
      "ok": false,
      "error": {
        "message": "[\n  {\n    \"validation\": \"regex\",\n    \"code\": \"invalid_string\",\n    \"message\": \"Invalid user id\",\n    \"path\": [\n      \"userId\"\n    ]\n  }\n]",
        "code": -32600,
        "httpStatus": 400,
        "trpcCode": "BAD_REQUEST",
        "path": "user.getUserLite"
      }
    },
    {
      "proc": "company.getById",
      "label": "malformed",
      "status": 500,
      "ok": false,
      "error": {
        "message": "Cast to ObjectId failed for value \"not-an-id\" (type string) at path \"_id\" for model \"Company\"",
        "code": -32603,
        "httpStatus": 500,
        "trpcCode": "INTERNAL_SERVER_ERROR",
        "path": "company.getById"
      }
    },
    {
      "proc": "party.getById",
      "label": "malformed",
      "status": 500,
      "ok": false,
      "error": {
        "message": "Cast to ObjectId failed for value \"not-an-id\" (type string) at path \"_id\" for model \"Party\"",
        "code": -32603,
        "httpStatus": 500,
        "trpcCode": "INTERNAL_SERVER_ERROR",
        "path": "party.getById"
      }
    },
    {
      "proc": "mu.getById",
      "label": "malformed",
      "status": 500,
      "ok": false,
      "error": {
        "message": "Cast to ObjectId failed for value \"not-an-id\" (type string) at path \"_id\" for model \"Mu\"",
        "code": -32603,
        "httpStatus": 500,
        "trpcCode": "INTERNAL_SERVER_ERROR",
        "path": "mu.getById"
      }
    },
    {
      "proc": "country.getCountryById",
      "label": "malformed",
      "status": 500,
      "ok": false,
      "error": {
        "message": "Cast to ObjectId failed for value \"not-an-id\" (type string) at path \"_id\" for model \"Country\"",
        "code": -32603,
        "httpStatus": 500,
        "trpcCode": "INTERNAL_SERVER_ERROR",
        "path": "country.getCountryById"
      }
    },
    {
      "proc": "zzz.notARealProcedure",
      "label": "unknown_procedure",
      "status": 404,
      "ok": false,
      "error": {
        "message": "No procedure found on path \"zzz.notARealProcedure\"",
        "code": -32004,
        "httpStatus": 404,
        "trpcCode": "NOT_FOUND",
        "path": "zzz.notARealProcedure"
      }
    }
  ],
  "rankingTypeValidation": {
    "status": 400,
    "message": "[\n  {\n    \"received\": \"__probe__\",\n    \"code\": \"invalid_enum_value\",\n    \"options\": [\n      \"weeklyCountryDamages\",\n      \"weeklyCountryDamagesPerCitizen\",\n      \"countryRegionDiff\",\n      \"countryDevelopment\",\n      \"countryActivePopulation\",\n      \"countryDamages\",\n      \"countryWealth\",\n      \"countryBounty\",\n      \"weeklyUserDamages\",\n      \"userDamages\",\n      \"userWealth\",\n      \"userLevel\",\n      \"userReferrals\",\n      \"userSubscribers\",\n      \"userTerrain\",\n      \"userPremiumMonths\",\n      \"userPremiumGifts\",\n      \"userCasesOpened\",\n      \"userGemsPurchased\",\n      \"userBounty\",\n     "
  },
  "rankingTypesParsedFromError": [
    "received",
    "code",
    "options",
    "weeklyCountryDamages",
    "weeklyCountryDamagesPerCitizen",
    "countryRegionDiff",
    "countryDevelopment",
    "countryActivePopulation",
    "countryDamages",
    "countryWealth",
    "countryBounty",
    "weeklyUserDamages",
    "userDamages",
    "userWealth",
    "userLevel",
    "userReferrals",
    "userSubscribers",
    "userTerrain",
    "userPremiumMonths",
    "userPremiumGifts",
    "userCasesOpened",
    "userGemsPurchased",
    "userBounty"
  ],
  "limitProbes": [
    {
      "proc": "user.getUsersByCountry",
      "status": 400,
      "ok": false,
      "itemsReturned": null,
      "message": "[\n  {\n    \"code\": \"too_big\",\n    \"maximum\": 100,\n    \"type\": \"number\",\n    \"inclusive\": true,\n    \"exact\": false,\n    \"message\": \"Number must be less than or equal to 100\",\n    \"path\": [\n      \"limit\"\n    ]\n  }\n]"
    },
    {
      "proc": "mu.getManyPaginated",
      "status": 400,
      "ok": false,
      "itemsReturned": null,
      "message": "[\n  {\n    \"code\": \"too_big\",\n    \"maximum\": 100,\n    \"type\": \"number\",\n    \"inclusive\": true,\n    \"exact\": false,\n    \"message\": \"Number must be less than or equal to 100\",\n    \"path\": [\n      \"limit\"\n    ]\n  }\n]"
    },
    {
      "proc": "party.getManyPaginated",
      "status": 400,
      "ok": false,
      "itemsReturned": null,
      "message": "[\n  {\n    \"code\": \"too_big\",\n    \"maximum\": 100,\n    \"type\": \"number\",\n    \"inclusive\": true,\n    \"exact\": false,\n    \"message\": \"Number must be less than or equal to 100\",\n    \"path\": [\n      \"limit\"\n    ]\n  }\n]"
    },
    {
      "proc": "company.getCompanies",
      "status": 400,
      "ok": false,
      "itemsReturned": null,
      "message": "[\n  {\n    \"code\": \"too_big\",\n    \"maximum\": 100,\n    \"type\": \"number\",\n    \"inclusive\": true,\n    \"exact\": false,\n    \"message\": \"Number must be less than or equal to 100\",\n    \"path\": [\n      \"perPage\"\n    ]\n  }\n]"
    }
  ],
  "requests": 21,
  "seconds": 17
}
```

### companies
```json
{
  "variants": {
    "default": {
      "status": 200,
      "ok": true,
      "topKeys": [
        "items"
      ],
      "count": 10,
      "itemTypes": [
        "string"
      ],
      "ids": [
        "6a681e1da0e39dcd5116cdeb",
        "6a5c1e58e6be3b582b0baf4f",
        "6ae3afd065af48b5d523dacc",
        "6a5d31f01803c5ac0bd41ad0",
        "6a71082875683b72751f75c7",
        "6a8087bae99df7edae7bb57c",
        "6a6d895e26ec4b7630572e3c",
        "6a5f245da3e7b399aca6e0df",
        "6a93210dac27796ab3cdfb65",
        "6ad0fa026a2a592a9bcdcb0c"
      ]
    },
    "perPage3": {
      "status": 200,
      "ok": true,
      "topKeys": [
        "items",
        "nextCursor"
      ],
      "count": 3,
      "itemTypes": [
        "string"
      ],
      "ids": [
        "6a681e1da0e39dcd5116cdeb",
        "6a5c1e58e6be3b582b0baf4f",
        "6ae3afd065af48b5d523dacc"
      ]
    },
    "perPage100": {
      "status": 200,
      "ok": true,
      "topKeys": [
        "items"
      ],
      "count": 10,
      "itemTypes": [
        "string"
      ],
      "ids": [
        "6a681e1da0e39dcd5116cdeb",
        "6a5c1e58e6be3b582b0baf4f",
        "6ae3afd065af48b5d523dacc",
        "6a5d31f01803c5ac0bd41ad0",
        "6a71082875683b72751f75c7",
        "6a8087bae99df7edae7bb57c",
        "6a6d895e26ec4b7630572e3c",
        "6a5f245da3e7b399aca6e0df",
        "6a93210dac27796ab3cdfb65",
        "6ad0fa026a2a592a9bcdcb0c"
      ]
    }
  },
  "secondPageAttempts": [
    {
      "label": "cursor_from_response",
      "status": 200,
      "ok": true,
      "count": 3,
      "identicalToPage1": false,
      "overlapsPage1": false,
      "differentItems": true
    },
    {
      "label": "cursor_lastId",
      "status": 500,
      "ok": false,
      "count": 0,
      "identicalToPage1": false,
      "overlapsPage1": false,
      "differentItems": false,
      "error": "Cast to date failed for value \"6ae3afd065af48b5d523dacc\" (type string) at path \"movedUpAt\" for model \"Company\""
    },
    {
      "label": "page2",
      "status": 200,
      "ok": true,
      "count": 3,
      "identicalToPage1": true,
      "overlapsPage1": true,
      "differentItems": false
    },
    {
      "label": "offset3",
      "status": 200,
      "ok": true,
      "count": 3,
      "identicalToPage1": true,
      "overlapsPage1": true,
      "differentItems": false
    }
  ],
  "paginationConclusionHint": "perPage is honoured iff variants.perPage3.count===3 (and <perPage100.count). A parameter is a working pagination mechanism only if its attempt returns DIFFERENT items that are all members of perPage100.ids.",
  "testPlayer": {
    "listed": 10,
    "listContainsTestCompany": true,
    "duplicatesInList": 0,
    "allValidObjectIds": true
  },
  "sampleOwners": {
    "users": 0,
    "countDistribution": [],
    "maxCount": 0,
    "anyListHitPerPage100": false,
    "extraTopKeysSeen": []
  },
  "ownershipChecks": {
    "checked": 10,
    "equalsQueried": 10,
    "differing": [],
    "failed": 0
  },
  "managers": {
    "checked": 10,
    "nonNull": 0,
    "shapes": []
  },
  "ownershipVerdict": "all 10/10 getById.user equal the queried user (managed companies were NOT observed in listings)",
  "freshness": {
    "first": {
      "updatedAt": "2026-12-04T12:04:05.365Z",
      "cf-cache-status": "DYNAMIC"
    },
    "second": {
      "updatedAt": "2026-12-04T12:04:05.365Z",
      "cf-cache-status": "DYNAMIC"
    },
    "namesEqual": true
  },
  "requests": 30,
  "seconds": 24
}
```

### citizens
```json
{
  "countryNumbers": {
    "currentPopulation": 553,
    "activePopulationRanking": 411
  },
  "walk": {
    "proc": "user.getUsersByCountry",
    "base": {
      "countryId": "6813b6d546e731854c7ac845"
    },
    "limit": 100,
    "pages": 6,
    "itemsCollected": 554,
    "uniqueIds": 554,
    "duplicates": 0,
    "stop": "cursor_key_absent",
    "completeness": "PROVEN (cursor present on earlier pages, absent/null on the last)",
    "lastPageFull": false,
    "pageSummaries": [
      {
        "n": 1,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true,
        "cursorDecoded": {
          "format": "v2.base64url(JSON)",
          "decoded": [
            {
              "t": "date",
              "v": "2026-12-01T12:59:25.165Z"
            },
            {
              "t": "str",
              "v": "6b0ec4adbb0c68dc7ebd16b8"
            }
          ]
        }
      },
      {
        "n": 2,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true
      },
      {
        "n": 3,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true
      },
      {
        "n": 4,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true
      },
      {
        "n": 5,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true
      },
      {
        "n": 6,
        "count": 54,
        "topKeys": [
          "items"
        ],
        "hasCursorKey": false,
        "cursorPresent": false
      }
    ]
  },
  "order": {
    "descendingByCreatedAt": true,
    "ascendingByCreatedAt": false,
    "first": "2026-12-04T12:04:19.399Z",
    "last": "2025-01-28T14:34:07.624Z"
  },
  "testUserInList": true,
  "testUserVerdict": "present",
  "sizeVsCountryNumbers": {
    "collected": 554,
    "currentPopulation": 553,
    "activePopulationRanking": 411
  },
  "spotChecks": {
    "requested": 20,
    "ok": 20,
    "countryIsEgypt": 20,
    "notEgypt": [],
    "distinctRegions": 10,
    "regionLocationDiffer": 10,
    "rows": [
      {
        "id": "6b12ac4395201a5e2b837ab7",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b70c9403bc4170a5db37",
        "location": "6813b70c9403bc4170a5db37",
        "party": null,
        "mu": null,
        "isActive": true
      },
      {
        "id": "6b113bd44fd544f6a5c75aa3",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b70c9403bc4170a5db3d",
        "location": "6813b70c9403bc4170a5db3d",
        "party": null,
        "mu": null,
        "isActive": true
      },
      {
        "id": "6b1057e8fc3b965ceae55862",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b70c9403bc4170a5db3d",
        "location": "6813b70c9403bc4170a5db3d",
        "party": null,
        "mu": null,
        "isActive": true
      },
      {
        "id": "6b0f63853bdefb1b890cdd5a",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d966",
        "location": "6813b7099403bc4170a5d966",
        "party": null,
        "mu": "6a8ee19a1375cafe49af5201",
        "isActive": true
      },
      {
        "id": "6b0dbab83317bf025a2b158c",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b70c9403bc4170a5db3d",
        "location": "6813b70c9403bc4170a5db3d",
        "party": null,
        "mu": "69ed6134628029d73e5a3cc4",
        "isActive": true
      },
      {
        "id": "6b05f5f90deb2c9de032a5d3",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d960",
        "location": "6813b7099403bc4170a5d960",
        "party": "6a79de6975f7e0a849585df8",
        "mu": "6a0caf6469769ff8503b83c7",
        "isActive": true
      },
      {
        "id": "6b04cfaaba7cb58a6d50c9b9",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d969",
        "location": "6813b7099403bc4170a5d969",
        "party": null,
        "mu": null,
        "isActive": true
      },
      {
        "id": "6b040188b16724186d4ea4d8",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d96f",
        "location": "6813b7099403bc4170a5d96f",
        "party": "6a79de6975f7e0a849585df8",
        "mu": "6aea014e2aebca888ff24de5",
        "isActive": true
      },
      {
        "id": "6adc08df72f48340ab476b67",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b70c9403bc4170a5db43",
        "location": "6873d11894e6b3b7989a4d2f",
        "party": "6a258ab948e0cd778ce0fcd3",
        "mu": "6a0d1b1b45fb467b6a96c3b0",
        "isActive": true
      },
      {
        "id": "6aaf4c11bd17ed8b1e59e609",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b70c9403bc4170a5db43",
        "location": "6813b7099403bc4170a5d96f",
        "party": null,
        "mu": null,
        "isActive": true
      },
      {
        "id": "6a6f73492001f28b272fb950",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d960",
        "location": "6813b7049403bc4170a5d723",
        "party": null,
        "mu": "6aea014e2aebca888ff24de5",
        "isActive": true
      },
      {
        "id": "6a61a3905c4365f504db46b4",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d963",
        "location": "6813b7049403bc4170a5d726",
        "party": "6a258ab948e0cd778ce0fcd3",
        "mu": null,
        "isActive": true
      },
      {
        "id": "6a57b7ef3b3936512becc59a",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d96c",
        "location": "6813b7099403bc4170a5d96c",
        "party": "6a79de6975f7e0a849585df8",
        "mu": "69f562f5747ceee9f38d631d",
        "isActive": true
      },
      {
        "id": "6a3712d86ad3a083413cee1e",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d963",
        "location": "6813b7069403bc4170a5d801",
        "party": null,
        "mu": "6a0caf6469769ff8503b83c7",
        "isActive": true
      },
      {
        "id": "69f0585e84e6e4125cba97ad",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d96c",
        "location": "6813b7049403bc4170a5d70b",
        "party": "6a258ab948e0cd778ce0fcd3",
        "mu": "69ced3d6c23c7a8448383f28",
        "isActive": true
      },
      {
        "id": "69df61ad6e69016f87379e5e",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d96f",
        "location": "6813b7069403bc4170a5d80d",
        "party": "6a79de6975f7e0a849585df8",
        "mu": "69c11d7274ad0eb06aaaf8a0",
        "isActive": true
      },
      {
        "id": "69d5921a60a642eabe11163f",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d969",
        "location": "6813b7099403bc4170a5d969",
        "party": "6a79de6975f7e0a849585df8",
        "mu": "6ac6a08c319dc164e93c792a",
        "isActive": true
      },
      {
        "id": "69d04451267fdf943b109263",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d960",
        "location": "6813b7039403bc4170a5d68a",
        "party": "6a79de6975f7e0a849585df8",
        "mu": "69f562f5747ceee9f38d631d",
        "isActive": true
      },
      {
        "id": "69ceae2ef6e3d77336c13756",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d972",
        "location": "683ddd3f36dbc90b7804755c",
        "party": "6a258ab948e0cd778ce0fcd3",
        "mu": "6a85dde2d4808743363ce44f",
        "isActive": true
      },
      {
        "id": "69c7962b853edc66e46bd30b",
        "country": "6813b6d546e731854c7ac845",
        "countryIsEgypt": true,
        "region": "6813b7099403bc4170a5d96c",
        "location": "683ddd3f36dbc90b78047559",
        "party": null,
        "mu": "6a6bb2328ad5233bdf203510",
        "isActive": true
      }
    ]
  },
  "citizenshipVsRes
... (truncated; see analysis.json)
```

### census
```json
{
  "coverage": {
    "countriesRequested": 181,
    "governmentsOk": 181,
    "failed": 0,
    "failures": [],
    "allGovernmentsRetrieved": true,
    "governmentCountryMatchesRequest": true
  },
  "topLevelKeyFrequency": {
    "_id": 181,
    "country": 181,
    "congressMembers": 181,
    "__v": 181,
    "dates": 181,
    "president": 180,
    "vicePresident": 177,
    "ministers": 181,
    "customTitles": 67,
    "minOfForeignAffairs": 4,
    "minOfEconomy": 4,
    "minOfDefense": 4
  },
  "ministerKeyFrequency": {
    "user": 1148,
    "title": 1148,
    "rights": 1148,
    "appointedAt": 1148,
    "badgeGrantedAt": 127,
    "customTitle": 648
  },
  "customTitlesKeys": {
    "vicePresident": {
      "count": 56,
      "nonEmpty": 56
    },
    "president": {
      "count": 55,
      "nonEmpty": 55
    }
  },
  "presidentMissingCountries": 1,
  "vicePresidentMissingCountries": 4,
  "ministersNotArray": 0,
  "titleValues": {
    "minOfDefense": {
      "count": 298,
      "countries": 166,
      "withCustomTitle": 154,
      "customTitleSamples": [
        "Minister of Chao Keng",
        "Minister of Military",
        "Ministra Woke",
        "Ministro Femboy",
        "Minister of baku hantam",
        "Minister of Death",
        "First on the battlefield",
        "Mинистар за мобилизацију и отпор",
        "Mинистар за јавни ред и мир",
        "Primer Ministro",
        "Primer Defensor",
        "Segundo Defensor"
      ],
      "distinctRightsSets": 63,
      "topRightsSet": [
        "[\"manageMercenaryContractProposals\",\"manageMercenaryContracts\",\"manageResistance\",\"manageStateArmyMembers\",\"openBattle\",\"pinArticle\",\"pinMessage\",\"postAnnouncement\",\"registerTournament\",\"setOrders\",\"upgradeRegion\"]",
        119
      ]
    },
    "advisor": {
      "count": 225,
      "countries": 91,
      "withCustomTitle": 158,
      "customTitleSamples": [
        "Leader of the Unopposition",
        "Minister of Sex",
        "Consigliere",
        "Old Sea Dog of Iceland",
        "Hunting And Wilderness Executive",
        "Саветник",
        "Minister of magalhães propoganda",
        "Minister of Gooning",
        "Minister of Sharmota",
        "Minister of Penis Flask",
        "MASUKIN AJA DAH",
        "FOTOSINTETIS"
      ],
      "distinctRightsSets": 60,
      "topRightsSet": [
        "[]",
        86
      ]
    },
    "minOfEconomy": {
      "count": 182,
      "countries": 146,
      "withCustomTitle": 81,
      "customTitleSamples": [
        "Minister of Market Gambling",
        "Ministro de Electricidad",
        "Minister of Fisheries",
        "Minister of Corruption",
        "Director of Growth 🐕",
        "Ministro de los Cobres",
        "Femboy Leader",
        "Genius of Economy",
        "Ministro da Agiotagem",
        "التداول شعاره أنه حياوي",
        "Genetalijų Generolas",
        "Tailando Tironas"
      ],
      "distinctRightsSets": 43,
      "topRightsSet": [
        "[\"manageInventory\",\"manageMercenaryContractProposals\",\"manageMercenaryContracts\",\"pinArticle\",\"pinMessage\",\"postAnnouncement\"]",
        60
      ]
    },
    "minOfForeignAffairs": {
      "count": 157,
      "countries": 118,
      "withCustomTitle": 67,
      "customTitleSamples": [
        "Bundesrat",
        "Minister of Fishy Affairs",
        "Minister of Cooking",
        "Minister of Bad Advice",
        "FRANS KHOW WO",
        "Ministro dos Vizinhos",
        "واحد خارجية",
        "Empresas Polar",
        "أمين العلاقات الخارجية",
        "Minister of Fr*nch Affairs",
        "Instituto Tacos Por el Mundo",
        "Yapper"
      ],
      "distinctRightsSets": 57,
      "topRightsSet": [
        "[\"openBattle\",\"pinArticle\",\"pinMessage\",\"postAnnouncement\",\"setOrders\"]",
        38
      ]
    },
    "minOfInterior": {
      "count": 104,
      "countries": 86,
      "withCustomTitle": 65,
      "customTitleSamples": [
        "Minister of Beer",
        "Minister of Pornography",
        "Minister of Interior Decoration",
        "Mинистар унутрашњих послова",
        "Real Dictator of Uzbekistan",
        "PENGAWAL FRANS KHO WOO",
        "Ministro Doméstico",
        "قامع ذوليج الناس",
        "وزارة الداخلية القمع غايتنا",
        "Raumfahrtminister",
        "Melionų Maigytojas",
        "Kelnaičių Kolekcionierius"
      ],
      "distinctRightsSets": 50,
      "topRightsSet": [
        "[\"manageCitizenshipApplications\",\"pinArticle\",\"pinMessage\",\"postAnnouncement\"]",
        16
      ]
    },
    "chiefOfStaff": {
      "count": 99,
      "countries": 70,
      "withCustomTitle": 70,
      "customTitleSamples": [
        "Епархија ЗХиП",
        "Унутрашња Контрола",
        "Minister of Slacking",
        "Minister of Mazino",
        "FEMBOY STAFF 👨‍🎓",
        "FEMBOY STAFF",
        "MANAGER MBG",
        "ENTAH LAH BINGUNG KASIH NAMA",
        "ELECTO",
        "Chefe do Cabaré",
        "رئيس الأركان اللواء بحنس",
        "Mevek Slave number 4"
      ],
      "distinctRightsSets": 44,
      "topRightsSet": [
        "[\"manageCitizenshipApplications\",\"manageInventory\",\"manageMercenaryContractProposals\",\"manageMercenaryContracts\",\"manageResistance\",\"manageStateArmyMembers\",\"openBattle\",\"pinArticle\",\"pinMessage\",\"postAnnouncement\",\"registerTournament\",\"setOrders\",\"upgradeRegion\"]",
        19
      ]
    },
    "minOfCommunication": {
      "count": 83,
      "countries": 73,
      "withCustomTitle": 53,
      "customTitleSamples": [
        "Ministro Gatos Autistas",
        "Ministra Magia y Hechicería",
        "Minister of Propaganda",
        "Mинистар информисања",
        "Ministro de Traducciones",
        "FEMBOY",
        "Ministro da Fofoca",
        "مصطفى سند",
        "Tourismus- und Reiseminister",
        "Lovos Leitenantas",
        "Ministro de la desinformación",
        "Ministerio de las Misiones"
      ],
      "distinctRightsSets": 29,
      "topRightsSet": [
        "[\"pinArticle\",\"pinMessage\",\"postAnnouncement\"]",
        29
      ]
    }
  },
  "titleCustomTitlePairsTop": [
    [
      "minOfDefense||",
      144
    ],
    [
      "minOfEconomy||",
      101
    ],
    [
      "minOfForeignAffairs||",
      90
    ],
    [
      "advisor||",
      67
    ],
    [
      "minOfInterior||",
      39
    ],
    [
      "minOfCommunication||",
      30
    ],
    [
      "chiefOfStaff||",
      29
    ],
    [
      "minOfDefense||Minister of War",
      5
    ],
    [
      "advisor||Gambia Urgestein",
      3
    ],
    [
      "chiefOfStaff||Field Marshal",
      3
    ],
    [
      "minOfForeignAffairs||مسئول رفيع في وزارة الخارجية",
      3
    ],
    [
      "advisor||Minister of Education",
      3
    ],
    [
      "minOfDefense||Nazgûl",
      3
    ],
    [
      "minOfCommunication||Minister of Propaganda",
      2
    ],
    [
      "advisor||Deputy of Interior",
      2
    ],
    [
      "advisor||Deputy of Foreign Affairs",
      2
    ],
    [
      "minOfEconomy||Master of Minister of Economy",
      2
    ],
    [
      "advisor||Paladin of Central AmericanUnion",
      2
    ],
    [
      "minOfInterior||Minister of Agriculture",
      2
    ],
    [
      "advisor||Consejero de Gabinete (Veterano)",
      2
    ],
    [
      "minOfDefense||Blandengue",
      2
    ],
    [
      "minOfDefense||Vice Ministro de Defensa",
      2
    ],
    [
      "minOfForeignAffairs||نائب وزير الخارجية",
      2
    ],
    [
      "advisor||Mini MoFA",
      2
    ],
    [
      "minOfEconomy||Minister of the Treasury",
      2
    ],
    [
      "minOfInterior||Ministro del Interior",
      2
    ],
    [
      "minOfDefense||War Chief",
      2
    ],
    [
      "minOfInterior||Minister of Internal Affairs",
      2
    ],
    [
      "advisor||Alipin",
      2
    ],
    [
      "minOfForeignAffairs||Deputy Foreign Secretary",
      2
    ],
    [
      "minOfEconomy||Deputy Chancellor",
      2
    ],
    [
      "minOfInterior||WIP",
      2
    ],
    [
      "minOfDefense||Minister of Chao Keng",
      1
    ],
    [
      "advisor||Leader of the Unopposition",
      1
    ],
    [
      "minOfEconomy||Minister of Market Gambling",
      1
    ],
    [
      "minOfForeignAffairs||Bundesrat",
      1
    ],
    [
      "minOfDefense||Minister of Military",
      1
    ],
    [
      "advisor||Minister of Sex",
      1
    ],
    [
      "minOfDefense||Ministra Woke",
      1
    ],
    [
      "minOfDefense||Ministro Femboy",
      1
    ],
    [
      "minOfEconomy||Ministro de Electricidad",
      1
    ],
    [
      "minOfCommunication||Ministro Gatos Autistas",
      1
    ],
    [
      "minOfCommunication||Ministra Magia y Hechicería",
      1
    ],
    [
      "advisor||Consigliere",
      1
    ],
    [
      "minOfDefense||Minister of baku hantam",
      1
    ],
    [
      "minOfEconomy||Minister of Fisheries",
      1
    ],
    [
      "advisor||Old Sea Dog of Iceland",
... (truncated; see analysis.json)
```

### parties
```json
{
  "lists": [
    {
      "country": "Egypt",
      "proc": "party.getManyPaginated",
      "base": {
        "countryId": "6813b6d546e731854c7ac845"
      },
      "limit": 100,
      "pages": 1,
      "itemsCollected": 23,
      "uniqueIds": 23,
      "duplicates": 0,
      "stop": "cursor_key_absent",
      "completeness": "UNPROVEN (no cursor was ever returned: a short single page is NOT proof of completeness)",
      "lastPageFull": false,
      "pageSummaries": [
        {
          "n": 1,
          "count": 23,
          "topKeys": [
            "items"
          ],
          "hasCursorKey": false,
          "cursorPresent": false
        }
      ]
    },
    {
      "country": "Algeria",
      "proc": "party.getManyPaginated",
      "base": {
        "countryId": "6813b6d546e731854c7ac84b"
      },
      "limit": 100,
      "pages": 1,
      "itemsCollected": 40,
      "uniqueIds": 40,
      "duplicates": 0,
      "stop": "cursor_key_absent",
      "completeness": "UNPROVEN (no cursor was ever returned: a short single page is NOT proof of completeness)",
      "lastPageFull": false,
      "pageSummaries": [
        {
          "n": 1,
          "count": 40,
          "topKeys": [
            "items"
          ],
          "hasCursorKey": false,
          "cursorPresent": false
        }
      ]
    },
    {
      "country": "Iraq",
      "proc": "party.getManyPaginated",
      "base": {
        "countryId": "683ddd2c24b5a2e114af15c3"
      },
      "limit": 100,
      "pages": 1,
      "itemsCollected": 24,
      "uniqueIds": 24,
      "duplicates": 0,
      "stop": "cursor_key_absent",
      "completeness": "UNPROVEN (no cursor was ever returned: a short single page is NOT proof of completeness)",
      "lastPageFull": false,
      "pageSummaries": [
        {
          "n": 1,
          "count": 24,
          "topKeys": [
            "items"
          ],
          "hasCursorKey": false,
          "cursorPresent": false
        }
      ]
    },
    {
      "country": "Morocco",
      "proc": "party.getManyPaginated",
      "base": {
        "countryId": "6813b6d546e731854c7ac848"
      },
      "limit": 100,
      "pages": 1,
      "itemsCollected": 41,
      "uniqueIds": 41,
      "duplicates": 0,
      "stop": "cursor_key_absent",
      "completeness": "UNPROVEN (no cursor was ever returned: a short single page is NOT proof of completeness)",
      "lastPageFull": false,
      "pageSummaries": [
        {
          "n": 1,
          "count": 41,
          "topKeys": [
            "items"
          ],
          "hasCursorKey": false,
          "cursorPresent": false
        }
      ]
    }
  ],
  "invariants": {
    "parties": 128,
    "leaderAbsent": 18,
    "treasurerAbsent": 88,
    "leaderInMembers": 110,
    "leaderNotInMembers": [],
    "treasurerInMembers": 40,
    "treasurerNotInMembers": [],
    "councilSubsetOfMembers": 128,
    "councilNotSubset": [],
    "leaderInCouncil": 68,
    "treasurerInCouncil": 10,
    "duplicateMembersWithinParty": 1,
    "emptyMembers": 0,
    "congressListShapes": {
      "array(empty)": 26,
      "array(string)": 64,
      "undefined": 38
    },
    "congressListSubsetOfMembers": 90,
    "congressListNotSubset": 0,
    "memberTypeStrings": true,
    "usersInMoreThanOnePartyOfSameCountry": [
      {
        "key": "683ddd2c24b5a2e114af15c3:6a67d50abcfca7e78b39faa5",
        "parties": [
          "698d2db8ecbb3bb15e1a7def",
          "698d2db8ecbb3bb15e1a7def"
        ]
      }
    ],
    "usersInMoreThanOneParty_count": 1
  },
  "inactiveIds": {
    "checked": 30,
    "allSubsetOfMembers": 30,
    "notSubset": [],
    "countsWithIds": 23
  },
  "listItemEqualsGetById": [
    {
      "party": "6af2d1b672d170dcd2610d7f",
      "getByIdEqualsListItem": true
    },
    {
      "party": "6ae8ece53e76c58d9e50b192",
      "getByIdEqualsListItem": true
    }
  ],
  "requests": 36,
  "seconds": 29
}
```

### units
```json
{
  "unfilteredWalk": {
    "proc": "mu.getManyPaginated",
    "base": {},
    "limit": 100,
    "pages": 6,
    "itemsCollected": 600,
    "uniqueIds": 600,
    "duplicates": 0,
    "stop": "max_pages_reached",
    "completeness": "PARTIAL",
    "lastPageFull": true,
    "pageSummaries": [
      {
        "n": 1,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true,
        "cursorDecoded": {
          "format": "v2.base64url(JSON)",
          "decoded": [
            {
              "t": "date",
              "v": "2026-11-28T10:46:09.697Z"
            },
            {
              "t": "str",
              "v": "6b0ab0f1cba9a029796d5fef"
            }
          ]
        }
      },
      {
        "n": 2,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true
      },
      {
        "n": 3,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true
      },
      {
        "n": 4,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true
      },
      {
        "n": 5,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true
      },
      {
        "n": 6,
        "count": 100,
        "topKeys": [
          "items",
          "nextCursor"
        ],
        "hasCursorKey": true,
        "cursorPresent": true
      }
    ]
  },
  "countryIdParam": {
    "status": 200,
    "ok": true,
    "count": 100,
    "allCountryEqualsEgypt": false,
    "sameIdsAsUnfilteredFirstPage": true,
    "verdict": "filter honoured only if allCountryEqualsEgypt===true AND not sameIdsAsUnfilteredFirstPage"
  },
  "search": {
    "upper": {
      "ok": true,
      "count": 4,
      "hasTestMu": true
    },
    "lower": {
      "ok": true,
      "count": 4,
      "hasTestMu": true
    },
    "topKeys": [
      "items"
    ]
  },
  "userIdVsMemberId": {
    "ownerUsedAsUserId_returnsUnit": true,
    "ownerUsedAsMemberId_returnsUnit": true,
    "commanderUsedAsUserId_returnsUnit": true,
    "countsUserIdOwner": 1
  },
  "muRankingTypesFromValidationError": [],
  "invariants": {
    "units": 600,
    "ownerInMembers": 357,
    "ownerNotInMembers": [
      {
        "mu": "6b129fc572f3f5ecba799e90",
        "owner": "69cfae1b3e9ff6cf2f13f460"
      },
      {
        "mu": "6b125dc24b8642f1ca3f03fe",
        "owner": "6996e2c483b5f2ea3af484b8"
      },
      {
        "mu": "6b11b47af1a7b6a0c4e9ce85",
        "owner": "6a679068edbb5b90c6328d36"
      },
      {
        "mu": "6b11ae8ded3de7334e3f817d",
        "owner": "6afc29cfb90ea43bf5474138"
      },
      {
        "mu": "6b1187b32b509f4736f1d563",
        "owner": "6afd8b3fdf02951a4877f7b1"
      },
      {
        "mu": "6b114ab09e53fde3c4eaebdc",
        "owner": "69f9a85dd04c814cdd802d0b"
      },
      {
        "mu": "6b1062afb5a4d84703724875",
        "owner": "6829380107c3bd8a261d82d9"
      },
      {
        "mu": "6b1052954fd544f6a5ee1821",
        "owner": "6a671f7ab13243762952232a"
      },
      {
        "mu": "6b10302cf387aeacf5210e93",
        "owner": "6a74ffc5ca2791a4ddd8f734"
      },
      {
        "mu": "6b0f9b3e877eb6f11e9b5968",
        "owner": "6b0064b9de325a7279aa95f1"
      },
      {
        "mu": "6b0f65e0efde59bafc126e7b",
        "owner": "6a75a964ca2791a4dd32de2b"
      },
      {
        "mu": "6b0f53d4c9823c8d086efea0",
        "owner": "6af2e5ad9d8f23100bb24e19"
      },
      {
        "mu": "6b0f0b3c1aceceadfd3366bf",
        "owner": "6813b772efecdf9bab196dd7"
      },
      {
        "mu": "6b0ed88cc8a78d3cded0b186",
        "owner": "6a31959b8187cd9327f65b77"
      },
      {
        "mu": "6b0ecceac5966320f2cf4523",
        "owner": "6813b772efecdf9bab196dd7"
      },
      {
        "mu": "6b0ecbd1badc352e749d1209",
        "owner": "69397dadd7890d796029fe69"
      },
      {
        "mu": "6b0eafe4de6e64b17603f7f9",
        "owner": "6af8359fa1e9cd7b5e7ec514"
      },
      {
        "mu": "6b0eacf89b8098fda531dd8e",
        "owner": "69343acdbfa5ac7b804dec40"
      },
      {
        "mu": "6b0e9ac7033f25f216230aeb",
        "owner": "6af7056967ecbc0c9287f8ff"
      },
      {
        "mu": "6b0e87f282a90ff37e098298",
        "owner": "6a6374baea7ec15af864a034"
      },
      {
        "mu": "6b0dfe23190b65a7a616f8c5",
        "owner": "6b0245f97dbe9fd10925ccc5"
      },
      {
        "mu": "6b0dceb698b531545a2cbced",
        "owner": "6af6e87afe0ae541384cc62a"
      },
      {
        "mu": "6b0cde8fd7500e3423543954",
        "owner": "6afa6ba3a1e9cd7b5e1ddba0"
      },
      {
        "mu": "6b0c5a5b9edc431784edb1fc",
        "owner": "6b05d92f4ccb55badb2741b4"
      },
      {
        "mu": "6b0c57bcd7500e3423ba7c49",
        "owner": "6a838dc495022a931128f18f"
      },
      {
        "mu": "6b0c4f070f8fa12532a459de",
        "owner": "68b00c01110e81284b3ca0d5"
      },
      {
        "mu": "6b0bdaa8cba9a02979edc32d",
        "owner": "69e5a8e90a4ca07a2e9f4258"
      },
      {
        "mu": "6b0bb581992e0249d270d45e",
        "owner": "682a49cf8c06514dc2b66d9b"
      },
      {
        "mu": "6b0bb562a5926723f639bf3a",
        "owner": "682a49cf8c06514dc2b66d9b"
      },
      {
        "mu": "6b0bb4a81405e2ba19ee4851",
        "owner": "682a49cf8c06514dc2b66d9b"
      },
      {
        "mu": "6b0a3e7dd155127f4f6a8bf2",
        "owner": "6a98f9040a34e624a490261b"
      },
      {
        "mu": "6b09b5f20328291fe30aec02",
        "owner": "6af759215659fba890cd6206"
      },
      {
        "mu": "6b098c4e7a045e83296cd43e",
        "owner": "6ac5185b20907950929a4b7f"
      },
      {
        "mu": "6b0952f3790083d1d74adf29",
        "owner": "6ac5185b20907950929a4b7f"
      },
      {
        "mu": "6b089b6816515f9f4a5bd7dc",
        "owner": "6a0644044ccc3c36b74b6000"
      },
      {
        "mu": "6b087f66178187016cd13dd5",
        "owner": "6a0f6c559c028f579cad00e8"
      },
      {
        "mu": "6b0866dda4dae392bba611cc",
        "owner": "6a1c990c4ef9f93e9902eee1"
      },
      {
        "mu": "6b08661fda88defc2188e568",
        "owner": "6a0644044ccc3c36b74b6000"
      },
      {
        "mu": "6b082c0c325b1faeb7241949",
        "owner": "6840d2a8fc1ca92f404e231d"
      },
      {
        "mu": "6b072506c8aa9a8d88bfa17a",
        "owner": "69d0178107310333ecf02b5f"
      },
      {
        "mu": "6b070dd853b576b86a74f804",
        "owner": "6975b52837c8a5424d50314b"
      },
      {
        "mu": "6b0705b356286b466c753fbe",
        "owner": "6af415065a30abd099c28adc"
      },
      {
        "mu": "6b06c055470996af81499954",
        "owner": "6af773bb51d544958123d366"
      },
      {
        "mu": "6b068122a5138e5506f0336f",
        "owner": "6af6d9e47d6d81a5d6391dc0"
      },
      {
        "mu": "6b05c4e75ece4f7f9d5e703f",
        "owner": "6af63fe5b10b5a3cf9bdf411"
      },
      {
        "mu": "6b05bcce80dcf142a663ccd0",
        "owner": "69fc8f856e9f9897d232b95d"
      },
      {
        "mu": "6b05b41f6cd01c0c006fb31a",
        "owner": "6a03c52d149735d70b95bc60"
      },
      {
        "mu": "6b05b172e3746040092c5164",
        "owner": "6ac5e925dc17d928e8e3a652"
      },
      {
        "mu": "6b0592185f31e9a0f6410383",
        "owner": "69fd6cfd3e20d085b107b160"
      },
      {
        "mu": "6b058a7e729e1bf2ef08b78e",
        "owner": "69bba82384bbfcaa68d7f34a"
      },
      {
        "mu": "6b055fd9f43e09c85fc49f43",
        "owner": "69e7354415776912e25ea5e2"
      },
      {
        "mu": "6b055bdbe7cd297709aec300",
        "owner": "6af0c6c81de9ddfec6128261"
      },
      {
        "mu": "6b03cf6aab4f627cd2217e16",
        "owner": "6aa68155bd9da3edd90089f8"
      },
      {
        "mu": "6b039c9e91a0d464c58eb138",
        "owner": "6939cf8e7e92fa425b25ef7e"
      },
      {
        "mu": "6b0379a83b60ea6bc20cc2e5",
        "owner": "6997074c9d27a4a583bd3b36"
      },
      {
        "mu": "6b03721a4df19a389630bdd5",
        "owner": "6a8b0e462202a048e7c5db41"
      },
      {
        "mu": "6b03701ceac129a134b4ec22",
        "owner": "6a8d71b980a6b049797855d9"
      },
      {
        "mu": "6b036c547b243a087b0ce2f2",
        "owner": "6aa9a6a00cee53381e997373"
      },
      {
        "mu": "6b036ad6496d8daf2ec9c907",
        "owner": "6a70d2bd16f8b594d26453fa"
      },
      {
        "mu": "6b034f57abed951eb6e92fdc",
        "owner": "69f180c6b3edbdba4bbb76f3"
      },
      {
        "mu": "6b02feedb3df4594f3c05a98",
        "owner": "6afe02aa1bd7d9b384b7fddd"
      },
      {
        "mu": "6b02a7b8043e21f5dee90cb7",
        "owner": "6a15aa71b857c8614573ed54"
      },
      {
        "mu": "6b02937046cc6e170147d2b0",
  
... (truncated; see analysis.json)
```

### skills
```json
{
  "sample": {
    "profiles": 20,
    "fromEgyptCitizens": 20,
    "fromTopDamageRanking": 0
  },
  "skillCodes": [
    "energy",
    "stamina",
    "health",
    "hunger",
    "attack",
    "companies",
    "production",
    "criticalChance",
    "criticalDamages",
    "armor",
    "precision",
    "dodge",
    "lootChance",
    "management"
  ],
  "perSkill": {
    "energy": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 10,
      "meanLevel": 3,
      "playersAboveZero": 10,
      "skillObjectKeys": [
        "level",
        "currentBarValue",
        "value",
        "strategic",
        "total",
        "hourlyBarRegen",
        "prestige"
      ],
      "prestigeAboveZero": 0
    },
    "stamina": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 0,
      "meanLevel": 0,
      "playersAboveZero": 0,
      "skillObjectKeys": [
        "level",
        "currentBarValue",
        "value",
        "total",
        "hourlyBarRegen",
        "prestige"
      ],
      "prestigeAboveZero": 0
    },
    "health": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 6,
      "meanLevel": 1.9,
      "playersAboveZero": 10,
      "skillObjectKeys": [
        "level",
        "currentBarValue",
        "value",
        "strategic",
        "total",
        "hourlyBarRegen",
        "prestige"
      ],
      "prestigeAboveZero": 0
    },
    "hunger": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 6,
      "meanLevel": 1.5,
      "playersAboveZero": 11,
      "skillObjectKeys": [
        "level",
        "currentBarValue",
        "value",
        "total",
        "hourlyBarRegen",
        "prestige"
      ],
      "prestigeAboveZero": 0
    },
    "attack": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 8,
      "meanLevel": 3.05,
      "playersAboveZero": 11,
      "skillObjectKeys": [
        "level",
        "value",
        "ammoPercent",
        "buffsPercent",
        "debuffsPercent",
        "militaryRankPercent",
        "total",
        "prestige",
        "weapon",
        "overflow"
      ],
      "prestigeAboveZero": 0
    },
    "companies": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 9,
      "meanLevel": 3.25,
      "playersAboveZero": 16,
      "skillObjectKeys": [
        "level",
        "value",
        "total",
        "prestige"
      ],
      "prestigeAboveZero": 1
    },
    "production": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 10,
      "meanLevel": 2.6,
      "playersAboveZero": 10,
      "skillObjectKeys": [
        "level",
        "currentBarValue",
        "value",
        "strategic",
        "total",
        "hourlyBarRegen",
        "prestige"
      ],
      "prestigeAboveZero": 0
    },
    "criticalChance": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 9,
      "meanLevel": 2.9,
      "playersAboveZero": 10,
      "skillObjectKeys": [
        "level",
        "value",
        "total",
        "prestige",
        "weapon"
      ],
      "prestigeAboveZero": 1
    },
    "criticalDamages": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 7,
      "meanLevel": 2.15,
      "playersAboveZero": 9,
      "skillObjectKeys": [
        "level",
        "value",
        "total",
        "prestige",
        "equipment"
      ],
      "prestigeAboveZero": 0
    },
    "armor": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 6,
      "meanLevel": 1.5,
      "playersAboveZero": 9,
      "skillObjectKeys": [
        "level",
        "total",
        "prestige",
        "equipment",
        "totalAfterSoftCap",
        "value"
      ],
      "prestigeAboveZero": 0
    },
    "precision": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 7,
      "meanLevel": 2.55,
      "playersAboveZero": 10,
      "skillObjectKeys": [
        "level",
        "value",
        "strategic",
        "total",
        "prestige",
        "equipment",
        "limited"
      ],
      "prestigeAboveZero": 0
    },
    "dodge": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 7,
      "meanLevel": 2.25,
      "playersAboveZero": 9,
      "skillObjectKeys": [
        "level",
        "total",
        "prestige",
        "equipment",
        "totalAfterSoftCap",
        "value"
      ],
      "prestigeAboveZero": 0
    },
    "lootChance": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 6,
      "meanLevel": 1.5,
      "playersAboveZero": 11,
      "skillObjectKeys": [
        "level",
        "value",
        "strategic",
        "total",
        "prestige"
      ],
      "prestigeAboveZero": 0
    },
    "management": {
      "players": 20,
      "minLevel": 0,
      "maxLevel": 10,
      "meanLevel": 1.85,
      "playersAboveZero": 10,
      "skillObjectKeys": [
        "level",
        "value",
        "strategic",
        "total",
        "prestige"
      ],
      "prestigeAboveZero": 0
    }
  },
  "progression": {
    "rows": [
      {
        "level": 1,
        "total": 4,
        "spent": 0,
        "available": 4,
        "sumSkillLevels": 0,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": true,
        "spentEqualsTriangular": true,
        "spentEqualsAoNCumulative": true,
        "prestige": 0,
        "prestigeLevel": 0,
        "freeReset": 2
      },
      {
        "level": 1,
        "total": 4,
        "spent": 0,
        "available": 4,
        "sumSkillLevels": 0,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": true,
        "spentEqualsTriangular": true,
        "spentEqualsAoNCumulative": true,
        "prestige": 0,
        "prestigeLevel": 0,
        "freeReset": 2
      },
      {
        "level": 1,
        "total": 4,
        "spent": 0,
        "available": 4,
        "sumSkillLevels": 0,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": true,
        "spentEqualsTriangular": true,
        "spentEqualsAoNCumulative": true,
        "prestige": 0,
        "prestigeLevel": 0,
        "freeReset": 2
      },
      {
        "level": 11,
        "total": 44,
        "spent": 43,
        "available": 1,
        "sumSkillLevels": 16,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": false,
        "spentEqualsTriangular": true,
        "spentEqualsAoNCumulative": false,
        "prestige": 0,
        "prestigeLevel": 0,
        "freeReset": 2
      },
      {
        "level": 13,
        "total": 52,
        "spent": 48,
        "available": 4,
        "sumSkillLevels": 15,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": false,
        "spentEqualsTriangular": true,
        "spentEqualsAoNCumulative": false,
        "prestige": 0,
        "prestigeLevel": 0,
        "freeReset": 2
      },
      {
        "level": 20,
        "total": 80,
        "spent": 80,
        "available": 0,
        "sumSkillLevels": 24,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": false,
        "spentEqualsTriangular": true,
        "spentEqualsAoNCumulative": false,
        "prestige": 0,
        "prestigeLevel": 0,
        "freeReset": 1
      },
      {
        "level": 6,
        "total": 24,
        "spent": 23,
        "available": 1,
        "sumSkillLevels": 11,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": false,
        "spentEqualsTriangular": true,
        "spentEqualsAoNCumulative": false,
        "prestige": 0,
        "prestigeLevel": 0,
        "freeReset": 1
      },
      {
        "level": 21,
        "total": 84,
        "spent": 84,
        "available": 0,
        "sumSkillLevels": 22,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": false,
        "spentEqualsTriangular": true,
        "spentEqualsAoNCumulative": false,
        "prestige": 0,
        "prestigeLevel": 0,
        "freeReset": 0
      },
      {
        "level": 24,
        "total": 96,
        "spent": 89,
        "available": 7,
        "sumSkillLevels": 36,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": false,
        "spentEqualsTriangular": true,
        "spentEqualsAoNCumulative": false,
        "prestige": 0,
        "prestigeLevel": 0,
        "freeReset": 3
      },
      {
        "level": 3,
        "total": 12,
        "spent": 0,
        "available": 12,
        "sumSkillLevels": 0,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": true,
        "spentEqualsTriangular": true,
        "spentEqualsAoNCumulative": true,
        "prestige": 0,
        "prestigeLevel": 0,
        "freeReset": 4
      },
      {
        "level": 29,
        "total": 116,
        "spent": 112,
        "available": 4,
        "sumSkillLevels": 41,
        "totalEqualsSpentPlusAvailable": true,
        "spentEqualsSumLevels": false,
        "spentEqualsTriangular": true,
        "
... (truncated; see analysis.json)
```

### damage
```json
{
  "snapshot": {
    "takenAt": "2026-12-04T12:12:31.265Z",
    "userId": "6a5c1e58e6be3b582b0baf3e",
    "liteOk": true,
    "damagesCount": 63688974,
    "rankingsUserDamagesValue": 63688974,
    "weeklyUserDamagesValue": 16450036,
    "aroundRowValue": 63688974,
    "aroundRowRank": 4368,
    "rankingSnapshotUpdatedAt": "2026-12-04T12:01:01.035Z",
    "rankingCount": 25545
  },
  "newestPlayers": {
    "rows": [
      {
        "user": "6b12ac4395201a5e2b837ab7",
        "liteOk": true,
        "damagesCount": null,
        "damagesCountType": "undefined",
        "aroundStatus": 200,
        "aroundOk": true,
        "aroundReturnedRows": 0,
        "hasOwnRow": false,
        "rowValue": null
      },
      {
        "user": "6b12ab306ff712481fd03a91",
        "liteOk": true,
        "damagesCount": null,
        "damagesCountType": "undefined",
        "aroundStatus": 200,
        "aroundOk": true,
        "aroundReturnedRows": 0,
        "hasOwnRow": false,
        "rowValue": null
      },
      {
        "user": "6b12aab3030abc679774bb9a",
        "liteOk": true,
        "damagesCount": null,
        "damagesCountType": "undefined",
        "aroundStatus": 200,
        "aroundOk": true,
        "aroundReturnedRows": 0,
        "hasOwnRow": false,
        "rowValue": null
      },
      {
        "user": "6b12a9789e1f79e0e7dc6221",
        "liteOk": true,
        "damagesCount": 5766,
        "damagesCountType": "number",
        "aroundStatus": 200,
        "aroundOk": true,
        "aroundReturnedRows": 3,
        "hasOwnRow": true,
        "rowValue": 5766
      },
      {
        "user": "6b129b622012090e6b93697d",
        "liteOk": true,
        "damagesCount": null,
        "damagesCountType": "undefined",
        "aroundStatus": 200,
        "aroundOk": true,
        "aroundReturnedRows": 0,
        "hasOwnRow": false,
        "rowValue": null
      },
      {
        "user": "6b127760030abc6797365eae",
        "liteOk": true,
        "damagesCount": 105,
        "damagesCountType": "number",
        "aroundStatus": 200,
        "aroundOk": true,
        "aroundReturnedRows": 3,
        "hasOwnRow": true,
        "rowValue": 105
      }
    ],
    "liteHasDamageButNoRankingRow": 0,
    "note": "Absence from the ranking is NOT zero damage; use Lite stats.damagesCount."
  },
  "nextStep": "Run again >= 1 hour later:  node probe-warera-v3.mjs --compare-snapshot <this output dir>  (lifetime vs season/reset evidence)",
  "requests": 15,
  "seconds": 13
}
```

### search
```json
{
  "queries": [
    {
      "label": "prefix3",
      "queryLength": 3,
      "status": 200,
      "ok": true,
      "resultType": "array",
      "count": 5,
      "itemType": "string",
      "containsTestUser": false,
      "hitRelationToQuery": [
        {
          "startsWith": true,
          "includes": true
        },
        {
          "startsWith": true,
          "includes": true
        },
        {
          "startsWith": true,
          "includes": true
        },
        {
          "startsWith": true,
          "includes": true
        }
      ]
    },
    {
      "label": "prefix2",
      "queryLength": 2,
      "status": 200,
      "ok": true,
      "resultType": "array",
      "count": 5,
      "itemType": "string",
      "containsTestUser": false,
      "hitRelationToQuery": []
    },
    {
      "label": "single_char",
      "queryLength": 1,
      "status": 200,
      "ok": true,
      "resultType": "array",
      "count": 5,
      "itemType": "string",
      "containsTestUser": false,
      "hitRelationToQuery": []
    },
    {
      "label": "middle",
      "queryLength": 3,
      "status": 200,
      "ok": true,
      "resultType": "array",
      "count": 1,
      "itemType": "string",
      "containsTestUser": false,
      "hitRelationToQuery": [
        {
          "startsWith": true,
          "includes": true
        }
      ]
    },
    {
      "label": "no_match",
      "queryLength": 10,
      "status": 200,
      "ok": true,
      "resultType": "array",
      "count": 0,
      "itemType": null,
      "containsTestUser": false,
      "hitRelationToQuery": []
    }
  ],
  "maxResultsSeen": 5,
  "requests": 10,
  "seconds": 8
}
```

### batch
```json
{
  "sequence": [
    {
      "step": "s0",
      "kind": "single",
      "status": 200,
      "remaining": 49,
      "reset": 20,
      "limit": 100
    },
    {
      "step": "s1",
      "kind": "single",
      "status": 200,
      "remaining": 48,
      "reset": 19,
      "limit": 100
    },
    {
      "step": "b5",
      "kind": "batch5",
      "status": 200,
      "remaining": 47,
      "reset": 18,
      "isArray": true,
      "itemResults": 5,
      "itemsOk": 5
    },
    {
      "step": "s2",
      "kind": "single",
      "status": 200,
      "remaining": 46,
      "reset": 18,
      "limit": 100
    },
    {
      "step": "b10",
      "kind": "batch10",
      "status": 200,
      "remaining": 45,
      "reset": 17,
      "isArray": true,
      "itemResults": 10,
      "itemsOk": 10
    },
    {
      "step": "s3",
      "kind": "single",
      "status": 200,
      "remaining": 44,
      "reset": 16,
      "limit": 100
    }
  ],
  "costDeltas": [
    {
      "step": "s1",
      "unitsConsumedSincePrevious": 1,
      "windowResetBetween": false
    },
    {
      "step": "b5",
      "unitsConsumedSincePrevious": 1,
      "windowResetBetween": false
    },
    {
      "step": "s2",
      "unitsConsumedSincePrevious": 1,
      "windowResetBetween": false
    },
    {
      "step": "b10",
      "unitsConsumedSincePrevious": 1,
      "windowResetBetween": false
    },
    {
      "step": "s3",
      "unitsConsumedSincePrevious": 1,
      "windowResetBetween": false
    }
  ],
  "interpretation": "unitsConsumed for a single request should be 1. If b5 consumed ~1 => batch counts once; ~5 => per procedure. Ignore deltas where windowResetBetween=true.",
  "mixedBatch": {
    "httpStatus": 207,
    "isArray": true,
    "results": [
      {
        "ok": true,
        "dataType": "object",
        "id": "6b12ac4395201a5e2b837ab7"
      },
      {
        "ok": false,
        "error": {
          "message": "Users not found.",
          "code": -32004,
          "httpStatus": 404,
          "trpcCode": "NOT_FOUND",
          "path": "user.getUserLite"
        },
        "dataType": "undefined"
      },
      {
        "ok": false,
        "error": {
          "message": "[\n  {\n    \"validation\": \"regex\",\n    \"code\": \"invalid_string\",\n    \"message\": \"Invalid user id\",\n    \"path\": [\n      \"userId\"\n    ]\n  }\n]",
          "code": -32600,
          "httpStatus": 400,
          "trpcCode": "BAD_REQUEST",
          "path": "user.getUserLite"
        },
        "dataType": "undefined"
      }
    ],
    "note": "shows whether one failing item fails the whole batch and how per-item errors are reported"
  },
  "rateLimitScope": "per-IP vs global vs key cannot be determined from one client; NOT tested. 429/Retry-After deliberately NOT provoked (run stops at the first 429 if one occurs).",
  "requests": 7,
  "seconds": 6
}
```

### docs
```json
{
  "attempts": [
    {
      "url": "https://api2.warera.io/docs/",
      "status": 200,
      "bytes": 4869,
      "contentType": "text/html; charset=utf-8"
    }
  ],
  "specLinks": [],
  "note": "Raw docs saved to datasets/docs_*.txt for offline reading (procedure list, skill/region/government endpoints). Not interpreted by the probe.",
  "requests": 1,
  "seconds": 1
}
```

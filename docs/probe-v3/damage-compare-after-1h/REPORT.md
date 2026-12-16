# WarEra probe v3.0.0 report

Generated 2026-12-04T13:19:46.992Z - requests sent: 3/600 - base: https://api2.warera.io/trpc - anonymous GET only

> Observed facts only. "UNPROVEN"/"PARTIAL"/"inconclusive" mean the data does NOT justify a conclusion.

## Run health

- HTTP 429 received: **0**
- Requests per phase: 
- Lowest `ratelimit-remaining` observed: 97; limiter waits for window reset: 0; latency p50/p95 ms: 275/381
- Rate-limit-like headers seen: ratelimit-limit, ratelimit-policy, ratelimit-remaining, ratelimit-reset
- Unexpected failed requests (non-2xx outside deliberate error probes): **0**

## Details (JSON; full data in analysis.json and datasets/)

### errors
```json
[]
```

### compare
```json
{
  "previous": {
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
  "current": {
    "takenAt": "2026-12-04T13:19:46.969Z",
    "userId": "6a5c1e58e6be3b582b0baf3e",
    "liteOk": true,
    "damagesCount": 63688974,
    "rankingsUserDamagesValue": 63688974,
    "weeklyUserDamagesValue": 16450036,
    "aroundRowValue": 63688974,
    "aroundRowRank": 4371,
    "rankingSnapshotUpdatedAt": "2026-12-04T13:01:02.920Z",
    "rankingCount": 25731
  },
  "elapsedHours": 1.12,
  "deltas": {
    "damagesCount": 0,
    "weeklyUserDamagesValue": 0,
    "rankingValueVsLiteNow": 0
  },
  "rankingSnapshotAdvanced": true,
  "verdict": "damagesCount did not decrease (consistent with lifetime; a reset/season would show a decrease)"
}
```

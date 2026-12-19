# Archive — historical material kept for its evidence

Nothing here is used by the running code, the tests or the build. It is kept because it records **decisions, API evidence and project history**.
Documents are archived as they were written: links *inside* an archived document point to the locations that were valid when it was written (use the tables below to find the file today).

## 1. `legacy-prototype/` — the first, standalone WarEra prototype (Dec 1–2, 2026)
Before the project followed the "port the AoN bot" strategy, a separate WarEra bot was started from scratch (root `src/` + `test/`, own migrations, own gateway). It was replaced by `packages/*` and its source was removed from the repository;
what remains is the **evidence and the decisions** it produced.

| What | Where |
|---|---|
| **Official API documentation status** — the OpenAPI document served by `https://api2.warera.io/docs/` (version 0.17.4-beta) describes only **39** procedures; the API Explorer lists **144**. `party.getById`, `party.getManyPaginated`, `search.searchUsers` and `user.getUserSkills` are in the Explorer inventory but **not** in the OpenAPI document. | `legacy-prototype/WARERA_API_CATALOG.md`, `legacy-prototype/WARERA_API_AUDIT.md` |
| **Live response of `country.getAllCountries`** (181 countries; fields `_id`, `name`, `code`, …) — the only successful capture of the country list. Not yet used by the code. | `legacy-prototype/api-smoke-results/2026-12-01T21-36-17-668Z/country.getAllCountries.json` |
| Newest complete read-only smoke run (22 responses + summary with rate-limit headers) | `legacy-prototype/api-smoke-results/2026-12-01T21-36-17-668Z/` |
| Two request variants that exist in no other run (`perPage=1` company page; MU page probe) | `legacy-prototype/api-smoke-results/extra-variants/` |
| Owner decisions of the prototype (party members = `members[]`, inactive members not subtracted; MU owner = `mu.user`, independent of commanders; titles verbatim; …) | `legacy-prototype/DECISIONS.md` (the owner-evidence cases are now automated tests: `packages/warera-client/test/legacy-evidence.test.ts`) |
| Feature mapping, compatibility audit, parity matrices, roadmap, blockers, work log | the other `legacy-prototype/*.md` files |

Removed from the repository (superseded, verified duplicates or a failed run): the prototype's `src/` and `test/`, its root `tsconfig*.json` / `vitest.config.ts` / `.env.example`, and the older smoke runs (`2026-12-01T21-10-29-397Z`, `2026-12-01T21-11-12-852Z`, `2026-12-01T22-00-03-721Z`). They remain in the Git history and in the history bundle.

Where each archived file came from:

| Former path | Path now |
|---|---|
| `ARCHITECTURE.md` | `docs/archive/legacy-prototype/ARCHITECTURE.md` |
| `DECISIONS.md` | `docs/archive/legacy-prototype/DECISIONS.md` |
| `FEATURE_PARITY_MATRIX.md` | `docs/archive/legacy-prototype/FEATURE_PARITY_MATRIX.md` |
| `WARERA_API_AUDIT.md` | `docs/archive/legacy-prototype/WARERA_API_AUDIT.md` |
| `WARERA_API_CATALOG.md` | `docs/archive/legacy-prototype/WARERA_API_CATALOG.md` |
| `WARERA_API_REFERENCE.md` | `docs/archive/legacy-prototype/WARERA_API_REFERENCE.md` |
| `WARERA_API_TEST_RESULTS.md` | `docs/archive/legacy-prototype/WARERA_API_TEST_RESULTS.md` |
| `WARERA_DATA_COMPATIBILITY_AUDIT.md` | `docs/archive/legacy-prototype/WARERA_DATA_COMPATIBILITY_AUDIT.md` |
| `WARERA_FEATURE_MAPPING.md` | `docs/archive/legacy-prototype/WARERA_FEATURE_MAPPING.md` |
| `WARERA_FEATURE_PARITY_MATRIX.md` | `docs/archive/legacy-prototype/WARERA_FEATURE_PARITY_MATRIX.md` |
| `WARERA_IMPLEMENTATION_BLOCKERS.md` | `docs/archive/legacy-prototype/WARERA_IMPLEMENTATION_BLOCKERS.md` |
| `WARERA_IMPLEMENTATION_ROADMAP.md` | `docs/archive/legacy-prototype/WARERA_IMPLEMENTATION_ROADMAP.md` |
| `WARERA_MIGRATION_READINESS.md` | `docs/archive/legacy-prototype/WARERA_MIGRATION_READINESS.md` |
| `WARERA_WORK_LOG.md` | `docs/archive/legacy-prototype/WARERA_WORK_LOG.md` |
| `scripts/warera-api-smoke.mjs` | `docs/archive/legacy-prototype/scripts/warera-api-smoke.mjs` |

## 2. `warera-stages/` — stage reports and chat hand-offs of the AoN → WarEra port
Written while the port was done in stages (Dec 5–8, 2026). Superseded by [`../WARERA_RUNTIME.md`](../WARERA_RUNTIME.md) (what is implemented, how it was verified, what is unknown) and by `CHANGELOG.md`.
They still hold the **reasoning of each stage** (owner decisions D1–D6, deviations, the Stage-5b design).

| Former path | Path now |
|---|---|
| `WARERA_HANDOFF.md` | `docs/archive/warera-stages/WARERA_HANDOFF.md` |
| `NEXT_CHAT_PROMPT.md` | `docs/archive/warera-stages/NEXT_CHAT_PROMPT.md` |
| `docs/WARERA_STAGE3.md` | `docs/archive/warera-stages/WARERA_STAGE3.md` |
| `docs/WARERA_STAGE4.md` | `docs/archive/warera-stages/WARERA_STAGE4.md` |
| `docs/WARERA_STAGE5.md` | `docs/archive/warera-stages/WARERA_STAGE5.md` |
| `docs/WARERA_STAGE5B.md` | `docs/archive/warera-stages/WARERA_STAGE5B.md` |
| `docs/WARERA_BASELINE.md` | `docs/archive/warera-stages/WARERA_BASELINE.md` |
| `docs/handoff/WARERA_HANDOFF_v1_original.md` | `docs/archive/warera-stages/handoff/WARERA_HANDOFF_v1_original.md` |
| `docs/handoff/WIP_FILES.txt` | `docs/archive/warera-stages/handoff/WIP_FILES.txt` |
| `docs/WARERA_CLIENT_PLAN.md` | `docs/archive/warera-stages/WARERA_CLIENT_PLAN.md` |

The current research documents stay in [`../research/`](../research/) and the raw probe data in [`../probe-v3/`](../probe-v3/) (both are evidence and are referenced by the current documentation).

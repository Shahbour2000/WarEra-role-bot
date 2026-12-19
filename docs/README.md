# Documentation map

| Start here | |
|---|---|
| [`../README.md`](../README.md) | monorepo overview: two products, layout, how to configure, run and test |
| [`WARERA_RUNTIME.md`](WARERA_RUNTIME.md) | **WarEra product** (authoritative): architecture, what is implemented / tested / verified by hand / only verifiable live / unknown, limitations |
| [`AON_BOT.md`](AON_BOT.md) | **Age of Nations product** README |
| [`../PROJECT_STATUS.md`](../PROJECT_STATUS.md) · [`../CHANGELOG.md`](../CHANGELOG.md) | status and change history of both products |

## Shared engine and Age of Nations design documents (current)
| Document | Subject |
|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | architecture of the platform |
| [`VERIFICATION.md`](VERIFICATION.md) · [`LINKING.md`](LINKING.md) · [`IDENTITY_AUDIT.md`](IDENTITY_AUDIT.md) | company-name verification, global account linking (LINKING is partly superseded by VERIFICATION) |
| [`SYNC_AND_SCHEDULING.md`](SYNC_AND_SCHEDULING.md) · [`CONCURRENCY.md`](CONCURRENCY.md) | role synchronisation, scheduling, multi-instance claims and fencing |
| [`APPLICATIONS.md`](APPLICATIONS.md) · [`EMBASSIES.md`](EMBASSIES.md) · [`SERVER_TEMPLATES.md`](SERVER_TEMPLATES.md) · [`COMMUNITY_TYPES.md`](COMMUNITY_TYPES.md) · [`SETUP_AND_RESERVATION.md`](SETUP_AND_RESERVATION.md) · [`COUNTRY_ROLES_AND_ADMINS.md`](COUNTRY_ROLES_AND_ADMINS.md) | applications, embassies, server types and templates, country roles |
| [`M5B_BUILD_CLASSIFICATION.md`](M5B_BUILD_CLASSIFICATION.md) · [`M5C_FINAL.md`](M5C_FINAL.md) · [`M3_NAMES_AND_HISTORY.md`](M3_NAMES_AND_HISTORY.md) | builds, party roles / nickname sync / players / profile card, names and history |
| [`PHASE3.md`](PHASE3.md) · [`M4_DASHBOARD_REDESIGN.md`](M4_DASHBOARD_REDESIGN.md) · [`REDESIGN_V2.md`](REDESIGN_V2.md) | dashboard |
| [`MIGRATION_0023.md`](MIGRATION_0023.md) · [`MIGRATION_0024.md`](MIGRATION_0024.md) | migration notes (the migrations themselves are in `packages/db/migrations/`) |
| [`AUDIT.md`](AUDIT.md) · [`INVESTIGATIONS_M2b.md`](INVESTIGATIONS_M2b.md) · [`ROADMAP.md`](ROADMAP.md) | AoN technical audit, investigations and roadmap (historical but still the AoN reference) |

## WarEra research and evidence (current)
| Path | Subject |
|---|---|
| [`research/`](research/) | API research, feature compatibility, migration plan, design decisions D4/D5, open questions, repository audit (read `WARERA_API_RESEARCH.md` first) |
| [`probe-v3/`](probe-v3/) | raw read-only probe data (356 requests + damage snapshots) — the evidence behind the WarEra client; **not** used by any test |
| `../packages/warera-client/test/fixtures/` | the fixtures the WarEra tests actually use |

## Archive
[`archive/`](archive/README.md) — the first standalone WarEra prototype (evidence, decisions, official-API catalogue, smoke results) and the stage reports / chat hand-offs of the port.

# Feature Parity Matrix

AoN implementation paths refer to `D:\Abdallah\Downloads\AoN-role-bot-main (8).zip` (read-only). Status is actual working code in this repository, not the presence of a DTO.

| AoN feature | AoN code | WarEra current state | Data source/difference | Remaining work/status |
|---|---|---|---|---|
| Discord gateway and slash commands | `packages/bot/{main,commands,handlers,interactions}.ts` | Gateway, REST registration, localized interaction handler implemented under `src/bot` | Node built-in WebSocket; one shard; GET-only API | Implemented; needs live credential-based startup validation |
| Player search | `packages/core/search.ts`, `packages/aon-client/client.ts`, bot commands | `/player search` calls `search.searchAnything`, takes up to five user IDs, fetches and stores player profiles | observed `userIds[]` response; user IDs differ by game | Implemented with adaptation; search API live behavior not checked this session |
| Player profile/card | `packages/bot/profile-card.ts` | `/player profile` reads normalized player and stores the profile; concise ephemeral text view | `user.getUserById` and source-tracked fields | Profile data command implemented; visual/embed profile card still partial |
| Country/player information | AoN lookup/card and country roles | `/country info`, `/player profile` | `country.getCountryById`; user profile country ID | Read display implemented; citizen synchronization not implemented |
| Party information/membership | AoN party client/sync | `/party info` fetches and stores normalized party snapshot | `party.getById.members[]`; inactive IDs do not override agreed source | Read view implemented; role config/sync absent |
| Military unit information/owner | AoN unit client/sync | `/unit info` displays owner, commanders, managers separately and persists snapshot | `mu.getById.user`; `roles.commanders[]`, `roles.managers[]` | Read view implemented; member currentness and role sync gated |
| Government/congress | AoN government client/core/sync | `/government info` displays president, VP, congress IDs and exact minister machine titles; stores snapshot | `government.getByCountryId` observed fields | Raw information implemented; title mapping intentionally absent |
| Per-Guild basics | AoN guild config and dashboard | `/server language` and `/server community` require Manage Server/Admin; community IDs resolved via API and saved/audited | Country/party/MU entity procedures | Implemented for basic scope; richer settings remain |
| Dashboard/OAuth | `packages/web` | Existing Fastify OAuth/session/CSRF/guild isolation foundation | Discord OAuth | Partial; full settings/log/sync screens absent |
| Global linking/verification | AoN `core/verification`, DB, bot verification | global link tables exist; no commands/attempt workflow | Company evidence not complete enough | Blocked by verification semantics/implementation |
| Role mappings | AoN `packages/db` role mapping repos, web API | `/role-map set/list/remove` stores mappings per Guild; validates community scope, country ownership for entity-specific Party/MU mappings, managed/privileged role safety and bot hierarchy | Discord role metadata + selected WarEra community/entity | Configuration implemented; no member evaluation or role writes |
| Country/proxy/party/MU roles | AoN `packages/sync`, role repos | No Discord role writes | WarEra data represented for Party and MU; country roster completeness not proven | Partially supported; qualification preview and safe sync required |
| Role preview and reconciliation | AoN core + sync plan | Pure tri-state generic planner only | incomplete evidence remains unknown | Partial; needs guild config, member adapter, source evaluators |
| Scheduler/retry/concurrency | AoN bot scheduler + DB jobs | sync jobs schema only | shared API rate limit respected by existing client | Not implemented |
| Builds/ranks/Prestige/alliance | AoN core/builds+ranks, Alliance unavailable | Not implemented | WarEra rules/semantics not approved or proven | Blocked/deferred by decision/evidence |
| Arabic, English, RTL | AoN message catalog and web UI | Bot response strings EN/AR selected by guild locale; dashboard foundation had EN/AR toggle | Discord text direction follows content/client; dashboard handles `dir` | Partial; command labels bilingual, complete bot/dashboard translation remains |

No command currently modifies Discord roles. Git checkpoint is local only; no remote or deployment exists.

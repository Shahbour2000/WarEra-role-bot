# REMAINING_RESEARCH.md — rev 4 (after probe v3). NO further probe is required to start implementation.
All R1–R10 items were executed. Items still UNKNOWN, why they do not block, and how the implementation fails safe:
| Unknown | Risk | Fail-safe design | Blocks? |
|---|---|---|---|
| Company listing may include non-owned (managed) companies — sample of other players failed (probe bug: ranking limit ≤ 50) | false verification | ownership proven by `getById.user == playerId`; managed/foreign companies ignored | No |
| Rename propagation delay (rename test dropped, D1) | valid code not seen immediately | each attempt re-reads fresh data (no edge cache); not-found ≠ failure of the ticket within the 10-min TTL; 20 s spacing / 10 checks kept | No |
| Company-name max length | code too long to type | code length is a constant; start with AoN 10-char body, shorten if players report it | No |
| Max batch size > 10, POST batch | lower throughput | default batch 10 (verified); on batch error split in halves, then single | No |
| 429 / `Retry-After` format, per-IP scope, API-key benefit | burst limits | limiter ≤ 80/min from headers; on 429 honour `Retry-After` else back off ≥ reset seconds; never retry storm | No |
| Damage reset / season | wrongful rank removal | never lower a rank role when stored lifetime damage regresses (anomaly ⇒ no removal + audit); absent `damagesCount` ⇒ unknown | No |
| Max skill level; high-level skill samples | classifier edge cases | no max-level assumption; consistency guards ⇒ `insufficient` | No |
| Full MU count / MU `userId` filter / legacy minister fields | none | not used | No |
| Units of a country | pickers | `mu.getManyPaginated{search}` + client-side `country` filter; per-member `user.mu` + batched `mu.getById` for identity roles | No |
**Closed by evidence:** R1 pagination (cursor works; `page/offset` ignored), R3 citizens (PROVEN complete scan), R4 census, R5 party invariants, R6 unit semantics (owner ≠ member), R7 damage (increasing, ranking snapshot lags), R8 search (≤5 prefix hits), R9 batch (1 unit per batch), R10 error taxonomy, citizenship = `user.country`.
**Only if something new appears at runtime:** a contract-test job (existing AoN diagnostics page) re-checks shapes weekly; unknown shapes map to `error`.

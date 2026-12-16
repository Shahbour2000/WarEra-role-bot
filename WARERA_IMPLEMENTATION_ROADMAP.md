# Implementation Roadmap

## Implemented foundation

- Independent WarEra API client/contracts/rate/pagination, normalized player/org data, DB snapshots and tri-state safety.
- Discord single-shard Gateway, REST command registration, interaction deferral, read commands (player search/profile, country, party, MU, government), guild locale/community selection, role mapping storage and audit.
- Role mapping validation checks community scope, selected organization country, managed/privileged roles and bot role hierarchy. This only saves configuration; it performs no member-role mutations.

## Next implementation order

1. **Qualification preview** — connect configured global links, selected community and profiles/org snapshots to mapping keys. Add per-member `/sync preview` and explain each qualifies/not_qualifies/unknown. Acceptance: strict guild/entity isolation, no removal on unknown, role union behavior and audit-neutral previews.
2. **Dashboard configuration and diagnostics** — community/entity picker, Discord role picker, settings, bot health and audit/sync history using existing OAuth/CSRF/access guard. Add bilingual RTL-aware UI.
3. **Account linking, approval and Embassy (current work)** — attempt/link protections and slash flows exist; finish the verification gate when company evidence is proven, then implement outbox delivery, privacy checks, Embassy mapping and safe role-sync integration.
4. **Discord member adapters and safe reconciliation** — only after preview semantics; fake-guild tests for unrelated/managed/privileged roles, API failure, concurrency, idempotency and permission hierarchy. Keep role writes behind explicit dry-run gate first.
5. **Dashboard parity and remaining AoN workflows** — server linking/configuration, approvals and Embassy management, verification panels/logs, profile cards and diagnostics; then scheduling/retries/support/admin tools.
6. **Build, rank, Prestige and Alliance** — separate decisions/API validation; no AoN thresholds or inferred semantics.

## Validation gate

Each milestone must pass typecheck, targeted tests and full build. Live Discord/API checks require configured credentials and are reported separately. No production role mutation or deployment without a reviewed safety path. Measure resource/API usage before promising supported guild counts.

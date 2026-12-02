# Implementation Roadmap

## Implemented foundation

- Independent WarEra API client/contracts/rate/pagination, normalized player/org data, DB snapshots and tri-state safety.
- Discord single-shard Gateway, REST command registration, interaction deferral, read commands (player search/profile, country, party, MU, government), guild locale/community selection, role mapping storage and audit.
- Role mapping validation checks community scope, selected organization country, managed/privileged roles and bot role hierarchy. This only saves configuration; it performs no member-role mutations.

## Next implementation order

1. **Qualification preview** — connect configured global links, selected community and profiles/org snapshots to mapping keys. Add per-member `/sync preview` and explain each qualifies/not_qualifies/unknown. Acceptance: strict guild/entity isolation, no removal on unknown, role union behavior and audit-neutral previews.
2. **Dashboard configuration and diagnostics** — community/entity picker, Discord role picker, settings, bot health and audit/sync history using existing OAuth/CSRF/access guard. Add bilingual RTL-aware UI.
3. **Global account linking and ownership verification** — implement one-use codes and duplicate/replay/expiry protections. Do not enable company proof until company enumeration completeness and ownership semantics are proven.
4. **Discord member adapters and safe reconciliation** — only after preview semantics; fake-guild tests for unrelated/managed/privileged roles, API failure, concurrency, idempotency and permission hierarchy. Keep role writes behind explicit dry-run gate first.
5. **Durable scheduling, retries, review workflows, verification panels/logs, profile cards, nickname sync and support/admin tools** — port AoN behavior using existing DB patterns and tests, with WarEra-specific evidence.
6. **Build, rank, Prestige and Alliance** — separate decisions/API validation; no AoN thresholds or inferred semantics.

## Validation gate

Each milestone must pass typecheck, targeted tests and full build. Live Discord/API checks require configured credentials and are reported separately. No production role mutation or deployment without a reviewed safety path. Measure resource/API usage before promising supported guild counts.

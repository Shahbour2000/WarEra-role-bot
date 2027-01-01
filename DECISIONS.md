# Decisions

## Agreed rules

- WarEra is fully independent: source, database, credentials, migrations, config and deployment. AoN ZIP is read-only reference.
- Preserve AoN's purpose and user experience where WarEra evidence permits; adapt game-specific API and semantics.
- `party.getById.members[]` is the agreed source for Party member qualification. Do not subtract `getInactiveMemberIds`.
- MU owner comes only from `mu.getById.user`; commanders and managers are separate facts. Do not infer one from another.
- Government machine `title` is retained verbatim; never infer official title from `customTitle` or `rights`.
- Missing/null/invalid/unknown remain distinct. Unknown or incomplete evidence cannot remove a managed role.
- No production Discord role writes until role mapping, complete evidence, permissions and concurrency protections are tested.
- No AoN build formula, damage threshold, Prestige behavior, or government title mapping without a WarEra-specific decision/evidence.
- No alliance roles until scope and eligibility rules are specified.
- No paid/subscription code in current scope.
- Global Discord↔WarEra identity is separate from each Guild's membership state. Both identity directions are unique; unlink is audited.
- Company proof stays gated until enumeration completeness and owner semantics are confirmed. Only exact owner ID plus code match can prove ownership; incomplete evidence is Unknown.
- Generic approval is per Guild and cannot override game eligibility. Embassy eligibility is President, Vice President, or exact machine title `minOfForeignAffairs`; revalidate on review.
- Embassy auto-created roles/channels, notification delivery, outbox dispatch and production role writes remain disabled until safely configured and tested.

## Deferred

- Company-name ownership verification until company list completeness and ownership path are proven.
- Builds, ranks and Prestige until evidence and owner-approved policy.
- Alliance feature until separate scope/eligibility rules.
- Staff membership approval lifecycle details where not already decided.
- Approval outbox delivery, reviewer-channel privacy verification, requester notifications, and request/ticket closure.
- Embassy role/channel mapping UI and role grants after the safe synchronization path is reviewed.

Change these only with evidence and owner review when a product choice is involved.

## Hardening plan

- **Stage 1, restore (2026-12-30).** A restore is verified by row contents (one digest per table), not only by row counts. CI has a separate `restore-rehearsal` job on PostgreSQL 16 that fails instead of skipping when the server or client tools are missing.
- **Stage 2, government scenarios (2026-12-30).** The section 4 acceptance tests assert the current rule: a custom position with no holder is removed only with the per-server switch on, after a fixed 6 hours (the owner's later decision), and not by the earlier proposal to keep it for a holder of the same office code. "Other ministers" (0, 4, 9, 20) are those besides the appointments a row is about. No engine behaviour changed.
- **Stage 2, vacancy removal switch (2026-12-31).** Per server, off by default, fixed 6 hours (`VACANCY_REMOVAL_HOURS` in core). Anyone who may save server settings may switch it (trusted bot administrators too). It cannot be turned on for a server type without a government. Wording: `vr_enable`, `vr_note`, `vr_saved` (provisional until the owner changes it). No notice is sent before a removal; that stays open.
- **Stage 2, government board (2026-12-31).** Twelve fixed rows (`GOVERNMENT_BOARD_ROWS` in core), listed even when vacant, then the custom titles the government shows now with their holder count. The existing mapping form and custom-position card stay. An unreadable or empty government lists no custom titles. Wording: `gb_*` keys (provisional until the owner changes it).
- **Stage 2, country-change preview (2026-12-31).** A new country that affects saved mappings is refused (`country_change_unconfirmed`, nothing saved) until confirmed, including after a release. The preview lists mappings, not members. Nothing is deleted. Wording: `cc_*` keys (provisional until the owner changes it).
- **Stage 3, servers take turns (2026-12-31).** Scheduled runs still work one server at a time (shared API budget), but pass the turn after each group of player reads (about 10 members), first come first served; a server falling due joins the line at once. The line lives in the process (no schema change). A manual *sync all* is not in the line, as before. Cost: a large server's run takes longer on the clock, so its once-per-run country data can be older by the end.
- **Stage 3, batched skill and unit reads (2026-12-31).** Read in the same groups of 10 as player records, only when the server's rules look at them (build roles; unit membership). The re-read before a write is unchanged. A refused batch ends read-ahead for the run, as before. That a batch of `user.getUserSkills` or `mu.getById` costs one request unit is assumed from the recorded batching behaviour, not checked live for these two.
- **Stage 4 / owner decision 6, role change log (2026-12-31).** Posted to a Discord channel each server chooses, with its own switch (off by default). Source: the `sync.roles_changed` audit rows, so nothing is stored twice and switching off never stops auditing. Starts from the moment it is switched on. Actor shown is the bot (sync), including syncs an administrator triggered. Delivery is at least once; a broken channel is retried each round. Wording: `rlg_*`, `rl_*` (provisional until the owner changes it).
- **Stage 4 / owner decision 6, embassy log (2026-12-31).** Same shape as the role log, with its own switch and channel. Posts six audit actions (registered, updated, removed, access granted, revoked, revocation failed); panel and provisioning housekeeping is left out. Lines show the channel and role or the member, and the actor; not the country name. Wording: `elg_*`, `el_*` (provisional until the owner changes it).

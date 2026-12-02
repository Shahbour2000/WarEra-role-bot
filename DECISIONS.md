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

## Deferred

- Company-name ownership verification until company list completeness and ownership path are proven.
- Builds, ranks and Prestige until evidence and owner-approved policy.
- Alliance feature until separate scope/eligibility rules.
- Staff membership approval lifecycle details where not already decided.

Change these only with evidence and owner review when a product choice is involved.

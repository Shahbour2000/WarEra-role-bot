# WARERA_HANDOFF.md

## Age of Nations Role Bot → WarEra Role Bot Migration

**Purpose:** This document is the authoritative handoff for a fresh
Claude coding session. It captures the project goal, repository context,
verified WarEra API findings, user decisions, constraints, and the next
work. Use it instead of relying on the old, lengthy chat history.

------------------------------------------------------------------------

## 1. Mission and expected outcome

Convert the existing **Age of Nations (AoN) Discord role bot** into a
functionally equivalent **WarEra Discord role bot**.

This is a migration/adaptation, not a redesign or a feature-reduction
exercise.

### Non-negotiable requirements

1.  Preserve **all existing AoN bot features** unless a feature is
    genuinely inapplicable to WarEra. If something cannot be carried
    over, document the exact reason and propose the closest equivalent;
    do not silently remove it.
2.  Keep the WarEra deployment completely separate from AoN:
    -   Separate database and database credentials.
    -   Separate `.env` and secrets.
    -   Separate Discord application, bot token, and configuration.
    -   Never point the WarEra instance at the AoN production database.
3.  Keep the existing monorepo architecture and reuse working code
    wherever appropriate.
4.  Do not make speculative assumptions about WarEra API fields, skill
    meanings, role semantics, or pagination. Verify them against the
    supplied fixtures and targeted API research.
5.  Incomplete, missing, stale, or ambiguous API data must **not** cause
    destructive Discord role removals. Only remove a role when the
    relevant data is confirmed complete and the removal condition is
    established.
6.  Keep Arabic and English support, including the existing localization
    approach and dashboard behavior.
7.  Preserve existing AoN damage-rank thresholds exactly. Do not invent
    or change thresholds during migration.
8.  Avoid wasting tokens: inspect this handoff and the supplied research
    artifacts first. Do not reread the old chat or repeat the completed
    repository/API audit unless a specific unresolved issue requires it.

------------------------------------------------------------------------

## 2. Source repository and architecture

The source project is the user's existing AoN role-bot repository,
previously uploaded/shared in the earlier work session.

Known repository context:

-   TypeScript monorepo using npm workspaces.
-   Existing packages include:
    -   `@aon/core`
    -   `@aon/client`
    -   `@aon/sync`
    -   `@aon/db`
    -   `@aon/bot`
    -   `@aon/web`
-   Existing local command used to run the bot:
    -   `npm start -w @aon/bot`
-   Existing project root/package workspace name:
    -   `aon-roles-platform`
-   The user previously ran the repository locally on Windows.
-   Do not assume the old repository is currently mounted in this Claude
    session. Check the files actually attached to the new session.

### Package naming strategy

For the migration work, retaining the existing `@aon/*` package names
temporarily is acceptable and reduces broad mechanical churn. Once the
WarEra implementation is stable and tested, perform a deliberate final
rename to `@warera/*` (and update workspace/package references
consistently).

Do not mix this mechanical rename with the initial API/domain migration
unless there is a concrete technical reason.

------------------------------------------------------------------------

## 3. Existing AoN capabilities to preserve

Audit the source repository and preserve its actual features. The known
feature set includes:

-   Discord guild setup/configuration and role mapping.
-   Account verification using a generated verification code placed in
    the player's company name.
-   Linking and managing player accounts.
-   Damage-based rank roles.
-   Player build classification (war / economy / hybrid).
-   Government-position role mapping.
-   Military-unit role mapping.
-   Party/political role mapping where supported by the source bot and
    WarEra data.
-   Dashboard and guild configuration flows.
-   Arabic and English UI/localization.
-   Discord panels, commands, and role synchronization.
-   Scheduled/background synchronization and relevant manual refresh
    flows.
-   Existing database-backed guild and user configuration.
-   Existing safeguards, validation, error handling, logging, and
    operational behavior.

This list is a preservation checklist, not permission to assume every
item is implemented exactly as described. Confirm the source code's
actual behavior and map it to WarEra.

Create or update a feature compatibility matrix showing: - Existing AoN
feature. - Existing implementation/package. - WarEra equivalent data
source (or why none exists). - Migration status. - Any behavior change
that is unavoidable.

------------------------------------------------------------------------

## 4. WarEra API research already completed

The user ran **WarEra API Probe v2** locally.

### Probe execution details

-   Node.js: `v24.15.0`
-   Probe version: `2.0.0`
-   API base: `https://api2.warera.io/trpc`
-   Anonymous requests were tested first.
-   Output folder:
    `D:\WarEra-API-Probe\scripts\probe-output\20261203-155501`
-   ZIP created by the user:
    `D:\WarEra-API-Probe\scripts\warera-probe-results.zip`
-   Probe summary:
    -   41 requests completed.
    -   33 fixture payloads were reportedly reviewed by Claude.
    -   No HTTP 429 was encountered in that run.
    -   Probe generated `REPORT.md`, `analysis.json`, `requests.jsonl`,
        and `fixtures/*.json`.

**Important:** The ZIP and output folder are on the user's computer.
They are not automatically available in a new Claude session. Ask the
user to attach the ZIP (or the research artifact bundle) if those files
are not already attached. Do not pretend to have inspected files that
are not present.

### Confirmed API findings from Probe v2

#### Transport and errors

-   Base URL: `https://api2.warera.io/trpc`
-   Selected transport: anonymous GET requests with ordinary JSON input.
-   The `{"json": ...}` input wrapper was rejected with HTTP 400 in the
    tested route.
-   The API uses tRPC-style errors.
-   A nonexistent user returned HTTP 404 with message `Users not found.`
-   The same HTTP status may also occur for an unknown procedure, so
    status alone is insufficient to identify a missing user.
-   A malformed user ID returned HTTP 500 in the tested case. Validate
    IDs locally; do not interpret every 500 as "user not found."

#### Rate limiting and request discipline

-   Observed anonymous rate limit: approximately **100 requests per 60
    seconds**.
-   Failed requests also count toward the observed budget.
-   Batch transport exists, but the cost of a batch containing N
    procedures was not established.
-   Adopt a conservative shared budget of **no more than 80
    requests/minute** until better evidence exists.
-   The limiter must be shared across guilds, not instantiated
    independently per guild.
-   Use response headers when available to adapt to actual rate-limit
    information.
-   Add TTL caching and in-flight request deduplication.
-   Use a durable scheduler for background work; do not create
    uncontrolled per-guild polling loops.
-   Do not assume an API key exists or is required. If a key
    configuration or documented authenticated path is found, evaluate it
    without hardcoding or requiring a key. Never commit secrets.

#### Player damage and rankings

-   `user.getUserLite.stats.damagesCount` matched the damage-ranking
    value in the tested data.
-   Treat this field as the preferred current source for damage rank
    assignment when present and valid.
-   Ranking endpoints may omit a player. Absence from a ranking response
    does **not** mean the player's damage is zero.
-   Preserve the AoN damage-rank thresholds exactly, including all 17
    existing starter/rank thresholds and their existing per-guild
    configurability. Read the exact thresholds from the source
    repository; do not recreate or approximate them from memory.

#### Military units

-   `mu.getById.user` identifies the **unit owner**. It is not the
    tested player merely because that player is a member or commander.
-   `party.getById.members[]` contains user IDs for party membership; do
    not confuse party membership with unit ownership.
-   `mu.getManyPaginated` filtered by `userId` returned an empty list in
    the tested case, while filtering by `memberId` found the unit.
-   Pagination/filter semantics differ by procedure and must be tested
    per endpoint.
-   The tested inactive IDs were all still included in `members[]`; do
    not treat the inactive-ID list as proof that a user has left the
    unit.
-   For Discord unit roles, there are exactly two requested role types:
    -   **Unit Owner**: `mu.user`
    -   **Unit Commander**: `commanders[]`
-   Do **not** add a separate `unit_manager` role. The user explicitly
    rejected that additional role.

#### Government

-   Government data exposed direct IDs for:
    -   `president`
    -   `vicePresident`
-   Observed `ministers[].title` values included:
    -   `minOfDefense`
    -   `minOfCommunication`
    -   `advisor`
-   These are observed raw API values, not a complete authoritative list
    of all possible positions.
-   Government positions must be dynamically configurable; see Section
    6.

#### Companies

-   `getCompanies` returned company IDs only in the tested response.
-   Company name and owner information were obtained through the
    corresponding company `getById` lookup.
-   Party information was available in the full player profile in the
    tested data.
-   The user has decided that company-name maximum length and
    allowed-character research are not important for this bot migration.
-   Do not spend Probe v3 calls testing interactive rename constraints.

#### Player profile and skills

-   WarEra skill data was observed in a shape similar to:
    `skills.{code}.{level,value,total,prestige}`
-   Do not assume the meaning or category of a skill code without
    evidence.
-   Full and Lite player profiles expose different fields. Verify which
    profile is sufficient for each feature and minimize unnecessary
    calls.

------------------------------------------------------------------------

## 5. User decisions --- resolved; do not ask again

These decisions were explicitly provided by the user and supersede any
older unresolved questions in earlier notes.

### D1 --- Company-name verification code

-   Reuse the existing AoN verification-code workflow and its
    implementation pattern.
-   Generate a random valid code and ask the player to place it in the
    company name.
-   The code is valid for **10 minutes only** (TTL = 10 minutes).
-   Company renaming is free and easy in WarEra.
-   The company name is evidence used together with the company owner
    relationship to verify account ownership.
-   Maximum company-name length and allowed characters are not important
    research items.
-   No interactive rename experiment is required for Probe v3.
-   Do not weaken verification: confirm the expected company belongs to
    the expected player before accepting verification.

### D2 --- Damage ranks

-   Preserve all 17 AoN damage-rank thresholds exactly.
-   Preserve their existing per-Discord-guild configurability.
-   Do not redesign, rebalance, or rename thresholds unless the source
    implementation already requires a purely cosmetic localization
    mapping.

### D3 --- Military-unit roles

Only two unit role types are required:

  Discord role concept   WarEra source
  ---------------------- ----------------
  Unit Owner             `mu.user`
  Unit Commander         `commanders[]`

Do not create a third `unit_manager` role or mapping.

### D4 --- Build classification

Use the following precedence:

1.  If WarEra provides an explicit, trustworthy build classification,
    use it.
2.  Otherwise, adapt the existing AoN 70% classification rule:
    -   Calculate the available skill points using the existing AoN
        engine's established formula where it remains applicable.
    -   If at least 70% of the allocated/relevant skill points are in
        offensive, defensive, or military skills, classify as **War**.
    -   If at least 70% are in economic skills, classify as **Economy**.
    -   Otherwise classify as **Hybrid**.
3.  Do not invent a WarEra skill-code mapping.
4.  Inspect actual WarEra skill codes and evidence. If any skill's
    meaning/category is ambiguous, present the proposed mapping and
    supporting evidence to the user before implementing that mapping.
5.  Do not let unsupported or incomplete skill data trigger destructive
    role changes.
6.  Prestige handling is not a reason to block the initial migration if
    the game data shows no relevant Prestige population. Preserve the
    observed `prestige` field and design defensively, but do not invent
    Prestige rules.

### D5 --- Dynamic government-position mapping

WarEra has standard government positions, including:

-   President
-   Vice President
-   Minister of Economy
-   Minister of Defense
-   Minister of Foreign Affairs

The game also allows a government to create custom positions with
government-defined names and permissions. Therefore, do not implement
government positions as a closed enum.

Required dashboard behavior:

-   Allow a guild administrator to add a role mapping with a display
    name chosen for the Discord configuration.
-   Let the administrator select the corresponding WarEra government
    position from a searchable/autocomplete field.
-   Offer suggestions based on the current government's actual
    positions.
-   Let the administrator select the Discord role to assign.
-   Include standard positions as convenient options.
-   Discover custom positions from the actual government API data (for
    example, observed `ministers[].title` and any verified custom-title
    field).
-   Preserve raw API `title` values. Do not guess, translate, or
    normalize them into fabricated API codes.
-   Match the configured position against the current API position using
    exact normalized full-name matching (reasonable case and whitespace
    normalization is acceptable). Avoid substring matching that could
    map two different positions incorrectly.
-   Keep display labels/localization separate from the raw API
    identifier/title.
-   Do not treat `advisor` as a standard ministerial position unless API
    evidence and the actual government model establish that behavior.
-   Claude may propose a better UI/database design, but it must satisfy
    the dynamic configurable mapping requirement and explain the design
    before making any irreversible schema changes.

### D6 --- API key and rate limits

-   The user does not know whether an API key exists or whether it
    offers a higher limit.
-   Claude is authorized to choose the safest practical implementation.
-   Start with a conservative shared limit of **80 requests/minute**
    based on the observed anonymous limit of approximately 100/minute.
-   Prefer header-driven adaptive limiting when reliable headers are
    present.
-   The limiter must be shared across all guilds and workers that share
    the same API budget.
-   Use TTL caching, in-flight deduplication, bounded retries with
    backoff/jitter, and durable scheduling.
-   Do not assume a key exists, do not require one without evidence, and
    never hardcode credentials.
-   If authenticated access is available in the supplied evidence or
    environment, compare it carefully and document the result.

------------------------------------------------------------------------

## 6. Remaining API research: targeted Probe v3

Probe v2 was useful but left several gaps. Do not blindly run a huge
probe. First inspect the supplied v2 report and fixtures, then run only
the calls needed to close implementation-blocking gaps.

The following research areas remain relevant:

### R1 --- Complete company retrieval

-   Confirm how to retrieve all companies belonging to a player (the
    previous sample had 10).
-   Determine pagination behavior and whether `perPage`, cursor, or
    another mechanism is used.
-   Determine whether managed companies are included or exposed
    separately.
-   Check cache/freshness headers if useful.
-   Do not spend calls on company-name maximum length or allowed
    characters.
-   Do not run the interactive rename test.

### R2 --- Egyptian citizen list / country user pagination

-   Determine how to retrieve the complete citizen list for Egypt
    through pagination.
-   Confirm cursor/next-page behavior and ordering.
-   Check whether the known test player appears in the list.
-   Spot-check a small number of returned IDs against player profiles.
-   Distinguish citizenship from residence if the API exposes both.
-   Keep request count bounded and respect the shared conservative rate
    budget.

### R3 --- Government position census

-   Determine the actual government-position fields and values.
-   Check standard and custom position representation.
-   A full 181-country census is optional; perform it only if necessary
    to establish the data model. A smaller representative sample may be
    enough.
-   Confirm whether custom names live in `title`, `customTitle`, or
    another field. Never assume field names.

### R4 --- Party membership invariants

-   Test a representative set of parties (Egypt plus a small number of
    other countries).
-   Verify whether leader, treasurer, and council members are always
    included in `members[]`.
-   Reconfirm inactive-ID semantics.
-   Identify which fields are stable enough to drive role assignment and
    removal.

### R5 --- Military-unit listing and pagination

-   Determine how to list units for a country and/or member.
-   Test the available filters and pagination.
-   Confirm `userId` versus `memberId` semantics.
-   Verify whether owner is included in members and how commanders are
    represented.
-   Preserve the two-role requirement from D3.

### R6 --- Damage behavior over time

-   If practical, take two snapshots at least one hour apart.
-   Confirm whether `damagesCount` is lifetime or season-scoped and
    whether it resets.
-   Confirm how to handle a player who is absent from ranking results
    but has a valid Lite profile damage value.
-   Do not block the implementation if time-based confirmation is
    unavailable; document the uncertainty and use the most direct
    player-stat field.

### R7 --- Search behavior

-   Test partial matching, multiple matches, and result caps only if the
    bot needs search for its verification/dashboard flow.
-   Avoid broad exploratory calls unrelated to an implementation
    decision.

### R8 --- Rate-limit and batch behavior

-   Determine batch cost for representative batch sizes (for example 5
    and 10) only if batch transport will materially improve the
    implementation.
-   Record 429 response shape and `Retry-After` behavior if safely
    reproducible.
-   Determine whether limits appear per IP, global, or key-based only if
    evidence can be collected without risking service disruption.
-   Do not intentionally hammer the API.

### R9 --- Unknown-ID error taxonomy

-   Test unknown company, party, and military-unit IDs.
-   Distinguish stable not-found responses from malformed-ID and
    unknown-procedure errors.
-   Ensure runtime code validates identifiers before requests and does
    not convert arbitrary 500s into "not found."

### R10 --- Other endpoints

-   Alliance pagination, country-list size/cache, Lite-vs-Full profile
    differences, and region/country semantics are lower priority.
-   Research these only if an existing AoN feature needs them or
    implementation depends on them.

### Probe v3 operating rules

-   Reuse the existing Probe v2 harness where possible.
-   Make the probe read-only except where a test is explicitly approved.
    No rename experiment is approved or needed.
-   Set request delays and a total request budget; keep the run
    conservative.
-   Log raw response status, headers relevant to rate limits/cache, and
    sanitized payloads.
-   Avoid logging secrets or unnecessary personal data.
-   Do not assume batch calls cost one request.
-   Produce a concise report separating confirmed facts, observations,
    hypotheses, and unresolved questions.
-   Stop once implementation-blocking uncertainty is resolved. Do not
    chase completeness for its own sake.

------------------------------------------------------------------------

## 7. Safe synchronization and role-removal rules

This is especially important because a false negative can remove many
users' Discord roles.

Implement explicit data-quality/completeness states, such as:

-   `complete`
-   `partial`
-   `missing`
-   `invalid`
-   `stale` (if freshness is tracked)

A role-removal decision must require all of the following:

1.  The relevant API request succeeded.
2.  The response is valid and belongs to the expected entity.
3.  The relevant collection/page set is known to be complete.
4.  The player/entity was evaluated using the correct relationship
    semantics.
5.  No parsing, pagination, or mapping error occurred.

If any condition fails: - Do not remove roles based on that result. -
Preserve the last known good state where appropriate. - Record a
structured warning/error. - Retry later using bounded backoff. - Surface
operational issues in logs/dashboard where appropriate.

Do not interpret: - Missing ranking entry as zero damage. - A failed
request as an empty collection. - An incomplete page as the full member
list. - An unknown field as an empty value. - Inactive IDs as proof of
leaving a unit. - A generic HTTP 500 as a not-found response.

------------------------------------------------------------------------

## 8. Implementation approach

Work in small, reviewable stages. Before editing, inspect the actual
source tree and the provided migration artifacts.

Suggested sequence:

### Stage 0 --- Session and artifact intake

1.  Read this handoff first.
2.  List the files actually attached to this session.
3.  Confirm availability of:
    -   Original AoN repository/project.
    -   `WARERA_API_RESEARCH.md`
    -   `FEATURE_COMPATIBILITY.md`
    -   `REMAINING_RESEARCH.md`
    -   `MIGRATION_PLAN.md`
    -   `OPEN_QUESTIONS.md`
    -   `REPOSITORY_AUDIT.md`
    -   `API_FIXTURES/`
    -   Probe v2 ZIP or its report/fixtures.
4.  If artifacts are missing, ask the user to attach only the missing
    items. Do not ask for the old chat transcript.
5.  Treat this handoff's D1--D6 as resolved decisions even if an older
    `OPEN_QUESTIONS.md` says otherwise.

### Stage 1 --- Focused repository verification

-   Verify the source tree, package boundaries, database schema,
    existing role-sync flow, verification flow, dashboard, and tests.
-   Reuse the previous repository audit if supplied.
-   Do not perform a second full audit unless the source files
    contradict the earlier audit.
-   Produce a concise migration map and identify only genuine blockers.

### Stage 2 --- API gap closure

-   Inspect v2 fixtures/report.
-   Decide which Probe v3 checks are actually required.
-   Implement/run a bounded read-only probe for those checks.
-   Update the API research and compatibility matrix with evidence.
-   Present only unresolved user decisions. D1--D6 are not unresolved.

### Stage 3 --- Domain/client adaptation

-   Implement a dedicated WarEra API client with typed response models
    based on verified payloads.
-   Centralize transport, validation, rate limiting, cache,
    deduplication, retries, and error normalization.
-   Keep WarEra-specific API types separate from generic
    role-sync/business logic where practical.
-   Add fixtures/tests for verified response shapes and error cases.

### Stage 4 --- Feature migration

Migrate feature-by-feature, preserving AoN behavior where applicable: -
Verification and account linking. - Damage ranks. - Build classification
(after skill mapping is validated). - Government positions (dynamic
mapping). - Military-unit owner/commander roles. - Party roles if
supported and part of the source feature set. - Dashboard, guild
configuration, panels, commands, localization, scheduler, and sync.

### Stage 5 --- Safety, tests, and operational readiness

-   Add tests for partial/failed API data and role-removal safeguards.
-   Test pagination completeness.
-   Test rate limiting across multiple guilds.
-   Test cache and in-flight deduplication.
-   Test duplicate links and verification-code expiry.
-   Test Arabic/English behavior and mobile dashboard flows where
    applicable.
-   Run lint, typecheck, unit/integration tests, and production builds.
-   Provide a clear environment-variable template and deployment
    checklist.

### Stage 6 --- Final product separation and naming

-   Create separate WarEra database and Discord app configuration.
-   Ensure no AoN production credentials or database URLs are referenced
    by the WarEra deployment.
-   Rename package scopes from `@aon/*` to `@warera/*` as a controlled
    final step.
-   Search the entire repository for stale AoN identifiers, URLs,
    environment variable names, UI labels, and documentation.
-   Keep references to AoN only where intentionally describing migration
    lineage or shared attribution.

------------------------------------------------------------------------

## 9. Engineering expectations

-   TypeScript strictness should be maintained; avoid `any` for API
    payloads unless isolated at the transport boundary and validated
    immediately.
-   Use runtime validation for external API responses.
-   Keep API endpoint names and raw response shapes documented.
-   Do not make assumptions from one fixture when a field can be
    optional or context-dependent.
-   Make migrations safe and reversible; do not drop existing data
    casually.
-   Add tests alongside each migrated feature.
-   Avoid broad rewrites when a focused adapter or service can preserve
    tested AoN behavior.
-   Keep secrets out of source control and logs.
-   Do not expose the local Ollama/other private services to the public
    internet as part of this project.
-   Do not deploy or modify the live AoN bot while building the WarEra
    version.

------------------------------------------------------------------------

## 10. User communication preferences

-   The user communicates primarily in Egyptian Arabic.
-   Explain important decisions and blockers in clear, organized Arabic.
-   Keep technical names, code identifiers, API fields, and file names
    in their original form.
-   Be concise and concrete; avoid long generic explanations.
-   Do not repeatedly ask questions already answered in Section 5.
-   When a decision is genuinely required, ask one focused question and
    explain why it blocks progress.
-   Do not spend tokens narrating routine file-reading or tool
    operations.
-   Before large changes, explain the intended scope and risks briefly.
-   The user wants a working migration, not merely a research report or
    speculative architecture.

------------------------------------------------------------------------

## 11. Required first response in the new Claude session

After receiving this file and the source/research artifacts, do the
following:

1.  Confirm which required artifacts are actually available.
2.  Read this handoff and the supplied reports/fixtures.
3.  State the current migration stage and the **specific** remaining
    blockers.
4.  Do not repeat the full repository audit or Probe v2.
5.  Do not ask the user to answer D1--D6 again.
6.  Recommend the smallest useful next action. If Probe v3 is needed,
    define its exact limited scope and request budget before running it.
7.  Do not edit production code until the source repository and required
    research artifacts are available and the next stage is clear.

------------------------------------------------------------------------

## 12. Artifact checklist for the fresh session

Attach these to the new Claude chat:

### Required

-   [ ] This `WARERA_HANDOFF.md`
-   [ ] Original AoN bot project/repository archive

### Strongly recommended

-   [ ] `WARERA_API_RESEARCH.md`
-   [ ] `FEATURE_COMPATIBILITY.md`
-   [ ] `REMAINING_RESEARCH.md`
-   [ ] `MIGRATION_PLAN.md`
-   [ ] `REPOSITORY_AUDIT.md`
-   [ ] `API_FIXTURES/` directory
-   [ ] Probe v2 `warera-probe-results.zip` (if the reports/fixtures
    above do not already include all relevant payloads)

### Optional

-   [ ] Older `OPEN_QUESTIONS.md` only as historical context. This
    handoff's D1--D6 decisions take precedence.
-   [ ] Old chat transcript: **not needed**.

**Recommended:** Put the handoff, research reports, fixtures, and probe
output into one ZIP so Claude can inspect one compact evidence bundle.
Keep the original source repository as a separate attachment if that
makes its structure easier to browse.

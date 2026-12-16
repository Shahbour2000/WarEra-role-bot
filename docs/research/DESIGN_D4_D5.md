# DESIGN_D4_D5.md — build classification (D4) and government roles (D5), based on probe v3 evidence
Status: proposal for approval; no code or schema changed yet.

## D4 — War / Economy / Hybrid (70 %)
**Explicit WarEra build field?** No (key search over 21 full profiles found no build/class/archetype/specialisation/path/focus field) → fallback rule applies.
**Reuse of `core/builds.ts`:** same pure function, same safety shape (any inconsistency ⇒ `insufficient` ⇒ role untouched), integer arithmetic, 70/100 threshold, unused points inside the denominator. Three constants/inputs change because the evidence differs from AoN:
| Item | AoN | WarEra (evidence) |
|---|---|---|
| Points per skill at level L | cumulative schedule 1,1,2,3,4,5,6,8,9,10 | **triangular: L(L+1)/2** (21/21 players) |
| Budget | `4×(level−1)` | **`leveling.totalSkillPoints`** read from the API (= `4×level` in 21/21); must equal `spent + available` |
| Skill input | `[{code,level,maxLevel}]` | `skills.{code:{level,…}}` — no `maxLevel`; level must be an integer ≥ 0 |
Extra consistency guards (any failure ⇒ `insufficient`): `total == spent + available`; `spent == Σ triangular(level)`; `war + eco ≤ budget`; every skill with level > 0 must be in the table (unknown code ⇒ `insufficient`, reported — never silently assigned); prestige (`leveling.prestigeLevel > 0` or any `skills.*.prestige > 0`) ⇒ `insufficient` (D4: prestige out of scope; AoN has the same rule).
**Classification:** war points ≥ 70 % of budget ⇒ `war`; else eco ≥ 70 % ⇒ `eco`; else `hybrid`.
**Skill table — PROPOSED (needs owner confirmation; evidence from the API is only partial):**
| Skill | Proposed group | Evidence | Confidence |
|---|---|---|---|
| attack, criticalChance, criticalDamages, armor, precision, dodge | war | skill objects carry combat fields (`weapon`, `equipment`, `ammoPercent`, `militaryRankPercent`, soft-cap) | high |
| companies, production, management | economy | names; plain/economic skill objects | high |
| health, hunger | war (AoN: war) | have bars; no category in API | **review** |
| lootChance | war (AoN: war) | no category in API | **review** |
| energy | economy (AoN: eco) | has `strategic`/bar like health | **review** |
| stamina | non-investable (level 0 in 21/21) | — | review if ever > 0 |
Nothing is assigned silently: the table is a single data constant (`WARERA_SKILL_GROUPS`) and `energy/health/hunger/lootChance/stamina` are flagged for the owner's decision.
**Data cost:** skills are not in `getUserLite`; one `getUserById`/`getUserSkills` per linked member that has a build role configured, batched ×10 (1 request unit per batch), cached.

## D5 — Standard and custom government roles
**What the data says:** government appointments are `{user,title,customTitle?,rights[]}` where `title` ∈ 7 fixed types, several holders per type, `customTitle` free text (≤32 chars), no position id. A "custom position" therefore *is* a (type, custom display name) label, and many people may share one. President/VP are separate fields with optional display names.
**Mapping model (new table `government_role_mappings`, additive, WarEra DB only):**
`guild_id, display_name (admin's text), country_id, selector_kind, title_type (nullable), custom_key (nullable), custom_label (original text), discord_role_id, created_by/at`
| selector_kind | holders = |
|---|---|
| `president` / `vicePresident` | `government.president` / `.vicePresident` |
| `title` | every `ministers[]` entry whose `title == title_type` (all 7 types selectable: Defense, Economy, Foreign Affairs, Interior, Communication, Chief of Staff, Advisor) |
| `custom` | entries whose `normalize(customTitle) == custom_key` (optionally restricted to `title_type`) |
| `congress` | `congressMembers[]` (existing AoN role, unchanged) |
`normalize` = Unicode NFKC → trim → collapse whitespace → locale-independent case-fold. Two raw labels with the same key are one position (13 countries have such pairs); the UI shows the variants.
**Dashboard (design unchanged, one new panel):** admin enters *display name* → searches *WarEra position* with autocomplete → picks a *Discord role*.
- Suggestions come from the guild country's current government snapshot (cached, 1 request/country): the standard kinds always, plus each distinct `customTitle` with type and holder count. Matching is incremental on the normalised key (prefix first, then substring); when the typed text equals a label the exact entry is shown.
- The server accepts only a selection that exists in the current snapshot (key re-verified on save) — no free-text mapping. An existing mapping is kept if the label later disappears.
**Sync semantics (fail-safe):**
1. Government fetch must pass shape validation (`country == requested`, `ministers` and `congressMembers` arrays) and be complete, else the whole mapping set is UNKNOWN: nothing is removed.
2. Grant: member ∈ holders ⇒ add the role.
3. Revoke: only if the mapping is *resolvable* and member ∉ holders. Standard kinds are always resolvable (fixed enum; vacancy is real). A `custom` mapping is resolvable only if it currently has ≥ 1 holder.
4. A `custom` mapping with 0 holders is **UNKNOWN** (vacant vs renamed): no removals, dashboard warns "position not found". Consequence (accepted per D5): the last holder of a custom post keeps the Discord role until someone holds the label again or an admin removes it. A future per-mapping "revoke when vacant" toggle is possible but NOT built.
5. President/VP absent ⇒ vacant (observed: Finland no president, 4 countries no VP).
6. Legacy top-level `minOf*` fields are ignored.
7. Standard roles work independently of custom mappings; AoN codes `ministerDefense/Economy/ForeignAffairs` become `title` kinds `minOfDefense/minOfEconomy/minOfForeignAffairs`.
**Embassy extension point (later):** "Foreign Affairs minister" = holder of `title == minOfForeignAffairs` (up to 5 per country, customTitle irrelevant); President/VP as above. Whether advisors named "Deputy of Foreign Affairs" count is an owner decision when embassy specs arrive.


---
## FINAL OWNER DECISIONS (authoritative, 2026-12-05; they override anything above that differs)
**D4 skills.** War = attack, criticalChance, criticalDamages, armor, precision, dodge, health, hunger, lootChance. Economy = companies, production, management, energy.
Stamina is excluded from the classification: level 0 -> ignored; level > 0 -> `stamina_invested` is RECORDED FOR REVIEW only (`seen.buildReview`); it never disables the classification and never makes it `insufficient`.
(Consistency check: `spentSkillPoints` may equal war+eco or war+eco+stamina points.) Prestige > 0 or an unknown invested skill still => `insufficient`.
**Government roles.** Standard title vacant in a COMPLETE government => the role is revoked from the previous holder. `chiefOfStaff` and `advisor` count for the general Ministers role (all 7 titles do) and each can also have its own Discord role through a `government_role` mapping.
**Custom positions (5b).** Identity = (title, normalized `customTitle`). >= 1 holder => proven (holders qualify, others are revoked). ZERO holders => UNKNOWN (vacant / deleted / renamed are indistinguishable in the API): no revoke, mapping NOT deleted, clear warning for the administrator.
Failed/incomplete/malformed API data => UNKNOWN => nothing revoked or deleted. Mapping deletion is manual (administrator). A Discord role is deleted only if the bot created it for that mapping AND it is used by no other mapping AND carries no privileged permission AND has no members the bot does not manage; roles an administrator selected are never deleted.
**Damage.** A lower `damagesCount` than stored is never an automatic reset: UNKNOWN + audit; an explicit administrator action re-accepts the baseline (audited). **Company reuse.** A company that backs an active proven link cannot prove another player's identity (guard kept).

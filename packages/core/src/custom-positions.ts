/**
 * Custom government positions (Stage 5b, owner decision D5).
 *
 * WHAT THE API ALLOWS (verified on 181 real governments): a custom position exists ONLY as the free-text `customTitle` on an appointment inside
 * `government.ministers[]` (the appointment also carries one of 7 fixed `title` codes). There is NO position registry, so a custom position with ZERO holders is
 * indistinguishable from one that was deleted or renamed. Therefore:
 *   - position still has >= 1 holder  -> the answer is PROVEN: holders qualify, everybody else does not (their role is revoked);
 *   - position has no holder at all   -> UNKNOWN ("unobserved"): nothing is revoked, the mapping is NOT deleted, the dashboard warns the administrator;
 *   - roster failed / incomplete       -> UNKNOWN.
 * Standard titles (`government_role` with the title code) are different: their vacancy IS provable and is handled by the normal government rule.
 *
 * A mapping identifies a custom position by (title, normalized label): `customPositionKey()`.
 */
import { WARERA_GOVERNMENT_TITLES } from './community.js';
import type { GovernmentRoster } from './roster.js';
import type { Fetched } from './sync-decision.js';

export const CUSTOM_LABEL_MAX = 60;
const TITLES = new Set<string>(WARERA_GOVERNMENT_TITLES);

/** NFC, trimmed, inner whitespace collapsed, case-folded: "  Minister  of Sports " === "minister of sports". */
export function normalizeCustomLabel(label: string): string {
  return label.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** `title|normalized label`, or null when the title is not one of the 7 WarEra titles or the label is empty / too long. */
export function customPositionKey(title: string, label: string): string | null {
  const n = normalizeCustomLabel(label);
  if (!TITLES.has(title) || n.length === 0 || n.length > CUSTOM_LABEL_MAX) return null;
  return `${title}|${n}`;
}

export function parseCustomPositionKey(key: string): { title: string; label: string } | null {
  const i = key.indexOf('|');
  if (i <= 0) return null;
  const title = key.slice(0, i); const label = key.slice(i + 1);
  return customPositionKey(title, label) === key ? { title, label } : null;
}

export type CustomPositionObservation =
  | { state: 'held'; holders: ReadonlySet<string> }
  /** Zero holders: vacant, deleted and renamed cannot be told apart. */
  | { state: 'unobserved' }
  | { state: 'unknown'; why: string };

export function observeCustomPosition(roster: Fetched<GovernmentRoster> | undefined, key: string): CustomPositionObservation {
  const k = parseCustomPositionKey(key);
  if (!k) return { state: 'unknown', why: 'custom_position_key_invalid' };
  if (!roster || roster.status !== 'ok') return { state: 'unknown', why: `roster_${roster?.status ?? 'missing'}` };
  const holders = new Set<string>();
  for (const m of roster.data.members) if (m.role === k.title && m.label !== null && normalizeCustomLabel(m.label) === k.label) holders.add(m.playerId);
  return holders.size > 0 ? { state: 'held', holders } : { state: 'unobserved' };
}

export type CustomPositionEvidence = { evidence: 'qualifies' | 'not_qualifies' } | { evidence: 'unknown'; why: string };
export function evaluateCustomPosition(playerId: string, o: CustomPositionObservation): CustomPositionEvidence {
  if (o.state === 'unknown') return { evidence: 'unknown', why: o.why };
  if (o.state === 'unobserved') return { evidence: 'unknown', why: 'custom_position_unobserved' };    // cannot prove vacant vs deleted vs renamed: never revoke on this basis
  return { evidence: o.holders.has(playerId) ? 'qualifies' : 'not_qualifies' };
}

/** Distinct custom positions currently visible in a roster (the dashboard's autocomplete). Standard (label-less) appointments are not listed. */
export interface ObservedCustomPosition { title: string; label: string; key: string; holders: number }
export function listObservedCustomPositions(roster: GovernmentRoster): ObservedCustomPosition[] {
  const by = new Map<string, ObservedCustomPosition>();
  for (const m of roster.members) {
    if (m.label === null || !TITLES.has(m.role) || m.label.trim() === '') continue;
    const key = customPositionKey(m.role, m.label); if (!key) continue;
    const cur = by.get(key); if (cur) cur.holders++; else by.set(key, { title: m.role, label: m.label.replace(/\s+/g, ' ').trim(), key, holders: 1 });
  }
  return [...by.values()].sort((a, b) => a.title.localeCompare(b.title) || a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------------------------------------------------------- deleting a bot-created Discord role
/** Permission bits that make a role "privileged" (a role carrying any of them is never deleted by the bot). */
const BIT = (n: number): bigint => 1n << BigInt(n);
export const PRIVILEGED_PERMISSION_BITS: readonly bigint[] = [
  BIT(1), BIT(2), BIT(3), BIT(4), BIT(5), BIT(7), BIT(13), BIT(17), BIT(27), BIT(28), BIT(29), BIT(30), BIT(33), BIT(34), BIT(40),
];   // kick, ban, administrator, manage channels, manage server, audit log, manage messages, mention everyone, manage nicknames, manage roles, manage webhooks, manage expressions, manage events, manage threads, timeout members

export function isPrivilegedPermissions(bitfield: string): boolean | null {
  let v: bigint; try { v = BigInt(bitfield); } catch { return null; }          // unreadable => unknown
  return PRIVILEGED_PERMISSION_BITS.some((b) => (v & b) !== 0n);
}

export type RoleDeletionRefusal =
  | 'not_created_by_bot' | 'role_unreadable' | 'role_is_system_role' | 'role_in_use_by_other_mapping' | 'role_privileged' | 'role_permissions_unreadable' | 'members_unreadable' | 'unmanaged_members';

export interface RoleDeletionInput {
  guildId: string;
  /** The mapping being removed says the bot created this role for it. NOTHING else authorises a deletion. */
  createdByBot: boolean;
  /** The role as Discord reports it now (null = could not be read). */
  role: { id: string; managed: boolean; permissions: string } | null;
  /** How many OTHER mappings of this server (any kind) point at the same role. */
  otherMappingsUsingRole: number;
  /** Discord ids that currently hold the role (a failed / truncated read is NOT a list). */
  holders: Fetched<readonly string[]>;
  /** Discord ids the bot itself manages for this role (active links whose managed roles include it). */
  managedHolders: ReadonlySet<string>;
}
export type RoleDeletionDecision = { ok: true } | { ok: false; reason: RoleDeletionRefusal; detail?: string[] };

/** Every doubt is a refusal: an unreadable role, an unreadable member list, any member the bot does not manage, any privileged bit. */
export function assessBotRoleDeletion(i: RoleDeletionInput): RoleDeletionDecision {
  if (!i.createdByBot) return { ok: false, reason: 'not_created_by_bot' };
  if (!i.role) return { ok: false, reason: 'role_unreadable' };
  if (i.role.managed || i.role.id === i.guildId) return { ok: false, reason: 'role_is_system_role' };
  if (i.otherMappingsUsingRole > 0) return { ok: false, reason: 'role_in_use_by_other_mapping' };
  const priv = isPrivilegedPermissions(i.role.permissions);
  if (priv === null) return { ok: false, reason: 'role_permissions_unreadable' };
  if (priv) return { ok: false, reason: 'role_privileged' };
  if (i.holders.status !== 'ok') return { ok: false, reason: 'members_unreadable' };
  const strangers = i.holders.data.filter((id) => !i.managedHolders.has(id));
  if (strangers.length > 0) return { ok: false, reason: 'unmanaged_members', detail: strangers.slice(0, 20) };
  return { ok: true };
}

/** Owner decision: fixed. With a server's removal switch on, a position seen empty for at least this long loses its role at the next sync. */
export const VACANCY_REMOVAL_HOURS = 6;

// ---------------------------------------------------------------------------------------------------------------- the two-layer government board
/** Layer one: always listed, held or vacant. `[role kind, game value]`. */
export const GOVERNMENT_BOARD_ROWS: readonly (readonly [string, string])[] = [
  ['president', ''], ['vice_president', ''], ['congress', ''], ['citizen', ''], ['ministers', ''],
  ['minister_defense', ''], ['minister_economy', ''], ['minister_foreign', ''],
  ['government_role', 'minOfInterior'], ['government_role', 'minOfCommunication'], ['government_role', 'chiefOfStaff'], ['government_role', 'advisor'],
];
interface BoardMapping { id: string; kind: string; gameRef: string; discordRoleId: string }
/** Layer two is what the government shows now (`roster` null = it could not be read, so nothing is listed rather than guessed). */
export function governmentBoard(mappings: readonly BoardMapping[], countryId: string | undefined, roster: GovernmentRoster | null) {
  return {
    fixed: GOVERNMENT_BOARD_ROWS.map(([kind, gameRef]) => ({ kind, gameRef,
      mapped: mappings.filter((m) => m.kind === kind && (m.gameRef === gameRef || (!gameRef && m.gameRef === countryId))).map((m) => ({ id: m.id, discordRoleId: m.discordRoleId })) })),
    observed: roster && listObservedCustomPositions(roster).map(({ title, label, key, holders }) => ({ title, label, holders, discordRoleId: mappings.find((m) => m.kind === 'government_custom' && m.gameRef === key)?.discordRoleId ?? null })),
  };
}

// ---------------------------------------------------------------------------------------------------------------- changing the server's country
const COUNTRY_OFFICES: readonly string[] = ['president', 'vice_president', 'ministers', 'minister_defense', 'minister_foreign', 'minister_economy', 'congress', 'citizen'];
const SHARED_HOLDERS: readonly string[] = ['country_party_president', 'country_unit_leader', 'country_unit_owner'];
const ONE_ENTITY: readonly string[] = ['country_party_member', 'country_unit_member'];
export type CountryChangeEffect = 'follows' | 'pauses' | 'stops';
/** What saved mappings do under another country: `follows` = the new country's holders, `pauses` = a custom position saved for another country, `stops` = a party or unit of the old country. Unlisted mappings are unaffected. */
export function countryChangeImpact<M extends { kind: string; gameRef: string; countryId?: string }>(mappings: readonly M[], nextCountryId: string): (M & { effect: CountryChangeEffect })[] {
  return mappings.flatMap((m) => {
    const effect: CountryChangeEffect | null = m.kind === 'government_custom' ? (m.countryId !== undefined && m.countryId !== nextCountryId ? 'pauses' : 'follows')
      : m.kind === 'government_role' || SHARED_HOLDERS.includes(m.kind) || (COUNTRY_OFFICES.includes(m.kind) && !m.gameRef) ? 'follows'
      : ONE_ENTITY.includes(m.kind) ? 'stops' : null;
    return effect ? [{ ...m, effect }] : [];
  });
}

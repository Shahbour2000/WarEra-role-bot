/**
 * Game-neutral roster / profile types shared by the sync engine and every game adapter (AoN client, WarEra client).
 * Pure types and pure helpers only — no I/O. Moved verbatim from the AoN client (Stage 5); AoN code keeps importing them from there (re-exported).
 */
import type { WareraBuildInput } from './builds-warera.js';
import type { Fetched } from './sync-decision.js';

export interface Affiliation { id: string; name: string | null; role: string | null }
export type Membership<T> = { state: 'member'; value: T } | { state: 'not_member' } | { state: 'unknown' };

export interface PlayerProfile {
  id: string;
  username: string | null;
  countryId: string | null;
  /** damage.total, or incomplete. */
  damageTotal: Fetched<number>;
  party: Membership<Affiliation>;
  unit: Membership<Affiliation>;
  /** Top-level `offices` (e.g. ["congress","vicePresident"]); null when the field is absent/unreadable. */
  offices: string[] | null;
  /** The profile's `skills` array ({code, level, maxLevel}) exactly as returned; null when absent. Interpreted ONLY by core's classifyBuild. */
  skills: unknown[] | null;
  /** Profile `level` and `prestige`, only when they are real JSON numbers (null otherwise: never parsed from text). Interpreted ONLY by core's classifyBuild (M5b). */
  level: number | null;
  prestige: number | null;
  /**
   * WarEra: EVERY party that lists the player (verified: one user can be in two parties of a country). Absent for single-party games:
   * rules must read memberships through `partiesOf()`, never from `party` directly.
   */
  parties?: Membership<PartyMembershipEntry[]>;
  /** True when the game allows several parties per player: the one-party conflict guard of the sync engine does not apply. */
  multiParty?: boolean;
  /** WarEra: input of `classifyWareraBuild` (undefined = not requested). Interpreted ONLY by core. */
  skillData?: Fetched<WareraBuildInput>;
}

/** One party the player belongs to. `roles` lists what the game says the player is IN it (leader | treasurer | council | member ...); null = not readable (unknown, never "none"). */
export interface PartyMembershipEntry { id: string; name: string | null; roles: string[] | null }

/**
 * The player's party memberships as a list (AoN: exactly one; WarEra: the list holds one party — a player listed by several parties is UNKNOWN, see docs/WARERA_RUNTIME.md).
 * `unknown` stays unknown; a single-party profile becomes a list of at most one entry (its game role, when readable, is its only role).
 */
export function partiesOf(profile: PlayerProfile): Membership<PartyMembershipEntry[]> {
  if (profile.parties) return profile.parties;
  const p = profile.party;
  if (p.state !== 'member') return p.state === 'not_member' ? { state: 'not_member' } : { state: 'unknown' };
  return { state: 'member', value: [{ id: p.value.id, name: p.value.name, roles: p.value.role ? [p.value.role] : null }] };
}

export function citizenshipOf(profile: PlayerProfile, countryId: string): Membership<string> {
  if (profile.countryId === null) return { state: 'unknown' };
  return profile.countryId === countryId ? { state: 'member', value: countryId } : { state: 'not_member' };
}

export type GovernmentKind = 'president' | 'vice_president' | 'minister_defense' | 'minister_economy' | 'minister_foreign' | 'congress' | 'other';

export interface GovernmentMember {
  playerId: string;
  username: string | null;
  /** Raw API role value, always preserved (guilds map roles by this string). */
  role: string;
  kind: GovernmentKind;
  label: string | null;
  level: number | null;
  partyId: string | null;
  partyName: string | null;
  startedAt: string | null;
}

export interface GovernmentRoster {
  countryId: string;
  countryName: string | null;
  members: GovernmentMember[];
  /** Role values not in the observed table. Surfaced to admins; members are NOT dropped. */
  unknownRoles: string[];
}

export function rolesByPlayer(roster: GovernmentRoster): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const m of roster.members) {
    const s = out.get(m.playerId) ?? new Set<string>();
    s.add(m.role);
    out.set(m.playerId, s);
  }
  return out;
}

export interface Citizen { id: string; username: string | null; active: boolean | null; level: number | null; offices: string[] }
export interface CitizensIndex { countryId: string; total: number; byId: Map<string, Citizen> }
export interface PartySummary { id: string; name: string | null; leaderId: string | null; leaderName: string | null; members: number | null; ruling: boolean | null }
export interface UnitSummary { id: string; name: string | null; countryId: string | null; ownerId: string | null; ownerName: string | null; members: number | null; capacity: number | null; joinPolicy: string | null; logoUrl: string | null }

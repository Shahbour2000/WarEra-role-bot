/**
 * WarEra implementation of the sync engine's `GameData` port (structurally typed: this package does not depend on @aon/sync).
 * Everything returned uses the neutral @aon/core types. Fail-safe contract, as everywhere: a value is only reported when it is
 * PROVEN complete; anything missing / failed / truncated is a non-ok result (UNKNOWN), never an empty answer.
 *
 *  - governmentRoster : president, vicePresident, congress members, and every `ministers[]` entry as (role = title, label = customTitle).
 *                       The raw role of a minister is its `title` code (7 fixed values); custom positions are identified by (title + label) — see Stage 5b.
 *  - countryCitizens  : complete cursor-walk or a non-ok result.
 *  - playerProfile    : getUserLite (+ party index / unit / skills only when the engine asks for them).
 *  - party membership : `parties` lists the party that lists the player, with his roles in it. A player listed by two or more distinct parties is UNKNOWN: whether WarEra allows several parties per player is not established (see partyMemberships).
 *  - unit membership  : getUserLite.mu + mu.getById; commanders unreadable => membership UNKNOWN (never "not a commander").
 *  - damage           : `stats.damagesCount` (D2). `damageNeverDecreases = true` makes the engine refuse a lower value (admin re-accepts the baseline).
 */
import type { CitizensIndex, Fetched, GovernmentKind, GovernmentMember, GovernmentRoster, Membership, PartyMembershipEntry, PartySummary, PlayerProfile, UnitSummary, WareraBuildInput } from '@aon/core';
import { WareraClient } from './client.js';
import type { Government, MilitaryUnit, Party, UserLite, UserSkills } from './mappers.js';

export interface ProfileOptions { skills?: boolean; countryId?: string | null; partyIds?: readonly string[]; unit?: boolean; fresh?: { party: boolean; unit: boolean } }

const KIND_OF_TITLE: Readonly<Record<string, GovernmentKind>> = { minOfDefense: 'minister_defense', minOfEconomy: 'minister_economy', minOfForeignAffairs: 'minister_foreign' };
const KNOWN_TITLES = new Set(['minOfDefense', 'minOfEconomy', 'minOfForeignAffairs', 'minOfInterior', 'minOfCommunication', 'chiefOfStaff', 'advisor']);

const unknownOf = <T>(): Membership<T> => ({ state: 'unknown' });

export interface WareraGameDataOptions { /** How long a COMPLETE country list (parties / units) is reused. Never applied to failures. */ listTtlMs?: number; now?: () => number }

export class WareraGameData {
  readonly damageNeverDecreases = true as const;
  /** The 7 government title codes are fixed and verified (181 real governments): a complete roster without a holder proves the office vacant. */
  readonly governmentCodesVerified = true as const;
  private readonly ttl: number; private readonly now: () => number;
  private readonly lists = new Map<string, { at: number; value: unknown }>();

  constructor(private readonly client: WareraClient, o: WareraGameDataOptions = {}) { this.ttl = o.listTtlMs ?? 120_000; this.now = o.now ?? Date.now; }

  /** Complete lists only are remembered (a partial or failed walk is never reused). */
  private async remember<T>(key: string, load: () => Promise<Fetched<T>>, fresh = false): Promise<Fetched<T>> {
    const hit = fresh ? undefined : this.lists.get(key);
    if (hit && this.now() - hit.at < this.ttl) return { status: 'ok', data: hit.value as T };
    const r = await load();
    if (r.status === 'ok') this.lists.set(key, { at: this.now(), value: r.data });
    return r;
  }

  // ------------------------------------------------------------------ government
  async governmentRoster(countryId: string): Promise<Fetched<GovernmentRoster>> {
    const g = await this.client.getGovernment(countryId);
    return g.status === 'ok' ? { status: 'ok', data: rosterOf(g.data) } : g;
  }

  // ------------------------------------------------------------------ citizens
  async countryCitizens(countryId: string): Promise<Fetched<CitizensIndex>> {
    return this.remember(`citizens:${countryId}`, async () => {
      const w = await this.client.listCitizens(countryId, { fresh: true });
      if (!w.complete) return w.result as Fetched<never>;
      return { status: 'ok', data: { countryId, total: w.items.length, byId: new Map(w.items.map((c) => [c.id, { id: c.id, username: null, active: null, level: null, offices: [] }])) } };
    });
  }

  // ------------------------------------------------------------------ player profile / damage
  /** Fills the client cache with batched requests; playerProfile / playerAllTimeDamage then answer from it. Failures are never cached. The first refusal ends it. */
  async prefetchPlayers(userIds: readonly string[], need: { skills?: boolean; units?: boolean } = {}): Promise<{ rateLimited: boolean }> {
    const refused = (m: Map<string, Fetched<unknown>>) => [...m.values()].some((r) => r.status === 'rate_limited');
    const read = await this.client.getUsersLite(userIds);
    if (refused(read)) return { rateLimited: true };
    const found = [...read].flatMap(([id, r]) => (r.status === 'ok' ? [{ id, muId: r.data.muId }] : []));
    if (need.skills && refused(await this.client.getUsersSkills(found.map((f) => f.id)))) return { rateLimited: true };
    if (need.units && refused(await this.client.getMilitaryUnits([...new Set(found.flatMap((f) => (f.muId === null ? [] : [f.muId])))]))) return { rateLimited: true };
    return { rateLimited: false };
  }

  async playerAllTimeDamage(userId: string): Promise<Fetched<number>> {
    const u = await this.client.getUserLite(userId);
    if (u.status !== 'ok') return u as Fetched<never>;
    return u.data.damagesCount === null ? { status: 'incomplete', missing: ['stats.damagesCount'] } : { status: 'ok', data: u.data.damagesCount };
  }

  async playerProfile(userId: string, opts: ProfileOptions = {}): Promise<Fetched<PlayerProfile>> {
    const u = await this.client.getUserLite(userId, { fresh: opts.fresh !== undefined });
    if (u.status !== 'ok') return u as Fetched<never>;
    const lite = u.data;
    const [parties, unit, skillData] = await Promise.all([
      this.partyMemberships(lite, opts), opts.unit ? this.unitMembership(lite, opts.fresh?.unit === true) : Promise.resolve(unknownOf<{ id: string; name: string | null; role: string | null }>()),
      opts.skills ? this.skillInput(userId) : Promise.resolve(undefined),
    ]);
    return { status: 'ok', data: {
      id: lite.id, username: lite.username, countryId: lite.countryId,
      damageTotal: lite.damagesCount === null ? { status: 'incomplete', missing: ['stats.damagesCount'] } : { status: 'ok', data: lite.damagesCount },
      party: unknownOf(),                       // WarEra reads `parties` (a list; ambiguity across parties => UNKNOWN)
      unit, offices: null, skills: null, level: lite.level, prestige: null,
      // No `multiParty` claim: whether a WarEra player can be in several parties is NOT established (see partyMemberships: ambiguity => UNKNOWN).
      ...(parties ? { parties } : {}),
      ...(skillData ? { skillData } : {}),
    } };
  }

  private async partyMemberships(lite: UserLite, opts: ProfileOptions): Promise<Membership<PartyMembershipEntry[]> | undefined> {
    const ids = [...new Set(opts.partyIds ?? [])];
    if (ids.length === 0 && !opts.countryId) return undefined;
    const docs: Party[] = [];
    const fresh = opts.fresh?.party === true;
    if (opts.countryId) {
      const list = await this.remember(`parties:${opts.countryId}`, async () => { const w = await this.client.listParties(opts.countryId as string, { fresh: true }); return w.complete ? ({ status: 'ok', data: w.items } as Fetched<Party[]>) : (w.result as Fetched<never>); }, fresh);
      if (list.status !== 'ok') return unknownOf();
      docs.push(...list.data);
    }
    for (const id of ids) {
      if (docs.some((d) => d.id === id)) continue;
      const p = await this.client.getParty(id, { fresh });
      if (p.status !== 'ok') return unknownOf();            // the party cannot be read: neither membership nor absence is proven
      docs.push(p.data);
    }
    const entries = docs.filter((d) => d.memberIds.includes(lite.id)).map((d) => ({ id: d.id, name: d.name, roles: rolesIn(d, lite.id) }));
    // Evidence conflict (research: "one user in 2 parties of a country" vs errata: "a duplicate id inside one party"): the game rule is NOT established.
    // Fail-safe: a player listed by two or more distinct parties is UNKNOWN for every party rule — no party role is granted and none is removed — until staging proves the rule.
    if (new Set(entries.map((e) => e.id)).size > 1) return unknownOf();
    return entries.length ? { state: 'member', value: entries } : { state: 'not_member' };
  }

  private async unitMembership(lite: UserLite, fresh: boolean): Promise<Membership<{ id: string; name: string | null; role: string | null }>> {
    if (lite.muId === null) return { state: 'not_member' };
    const mu = await this.client.getMilitaryUnit(lite.muId, { fresh });
    if (mu.status !== 'ok') return unknownOf();
    const unit = mu.data;
    if (unit.commanderIds === null) return unknownOf();      // `roles` absent: a missing commander list is not "no commander"
    if (!unit.memberIds.includes(lite.id)) return unknownOf();   // the profile and the unit disagree: prove nothing
    return { state: 'member', value: { id: unit.id, name: unit.name, role: unit.commanderIds.includes(lite.id) ? 'commander' : 'member' } };
  }

  private async skillInput(userId: string): Promise<Fetched<WareraBuildInput>> {
    const s = await this.client.getUserSkills(userId);
    return s.status === 'ok' ? { status: 'ok', data: buildInputOf(s.data) } : (s as Fetched<never>);
  }

  // ------------------------------------------------------------------ country lists (identity roles)
  async countryParties(countryId: string): Promise<Fetched<PartySummary[]>> {
    const l = await this.remember(`parties:${countryId}`, async () => { const w = await this.client.listParties(countryId, { fresh: true }); return w.complete ? ({ status: 'ok', data: w.items } as Fetched<Party[]>) : (w.result as Fetched<never>); });
    if (l.status !== 'ok') return l as Fetched<never>;
    return { status: 'ok', data: l.data.map((p) => ({ id: p.id, name: p.name, leaderId: p.leaderId, leaderName: null, members: p.memberIds.length, ruling: null })) };
  }

  /** Every military unit of the game (name search on the dashboard; the country filter of `countryUnits` is applied on top of this same cached list). */
  async allUnits(): Promise<Fetched<UnitSummary[]>> {
    const all = await this.remember('units:all', async () => { const w = await this.client.listMilitaryUnits({ fresh: true }); return w.complete ? ({ status: 'ok', data: w.items } as Fetched<MilitaryUnit[]>) : (w.result as Fetched<never>); });
    if (all.status !== 'ok') return all as Fetched<never>;
    return { status: 'ok', data: all.data.map((u) => ({ id: u.id, name: u.name, countryId: u.countryId, ownerId: u.ownerId, ownerName: null, members: u.memberIds.length, capacity: null, joinPolicy: null, logoUrl: null })) };
  }

  async countryUnits(countryId: string): Promise<Fetched<UnitSummary[]>> {
    const all = await this.allUnits();
    if (all.status !== 'ok') return all;
    return { status: 'ok', data: all.data.filter((u) => u.countryId === countryId || u.countryId === null) };    // units without a country stay in the list: the engine then cannot prove NON-membership
  }
}

function rolesIn(p: Party, userId: string): string[] {
  const r = ['member'];
  if (p.leaderId === userId) r.push('leader');
  if (p.treasurerId === userId) r.push('treasurer');
  if (p.councilMemberIds.includes(userId)) r.push('council');
  return r;
}

export function buildInputOf(s: UserSkills): WareraBuildInput {
  return {
    totalSkillPoints: s.totalSkillPoints, spentSkillPoints: s.spentSkillPoints, availableSkillPoints: s.availableSkillPoints, prestigeLevel: s.prestigeLevel,
    skills: Object.fromEntries(Object.entries(s.levels).map(([code, level]) => [code, { level, ...(s.skillPrestige[code] !== undefined ? { prestige: s.skillPrestige[code] } : {}) }])),
  };
}

export function rosterOf(g: Government): GovernmentRoster {
  const members: GovernmentMember[] = [];
  const add = (playerId: string, role: string, kind: GovernmentKind, label: string | null) => members.push({ playerId, username: null, role, kind, label, level: null, partyId: null, partyName: null, startedAt: null });
  if (g.presidentId) add(g.presidentId, 'president', 'president', g.customTitles.president);
  if (g.vicePresidentId) add(g.vicePresidentId, 'vicePresident', 'vice_president', g.customTitles.vicePresident);
  for (const m of g.ministers) add(m.userId, m.title, KIND_OF_TITLE[m.title] ?? 'other', m.customTitle);
  for (const id of g.congressMemberIds) add(id, 'congress', 'congress', null);
  return { countryId: g.countryId, countryName: null, members, unknownRoles: [...new Set(g.ministers.map((m) => m.title).filter((t) => !KNOWN_TITLES.has(t)))].sort() };
}

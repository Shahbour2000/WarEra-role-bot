/**
 * `WareraGame` — the single object the WarEra bot hands to the shared runtime as its `game`.
 *
 * It composes the three verified adapters and adds the display-side capabilities the bot and the dashboard need:
 *
 *   sync engine (GameData)     governmentRoster · countryCitizens · playerProfile · playerAllTimeDamage · countryParties · countryUnits   <- WareraGameData
 *   verification               playerByName · playerCompanies                                                                              <- WareraVerificationSource
 *   bot (/profile, ticket)     playerCard
 *   dashboard pickers          countryOptions · countryName · searchUnits · entityName
 *   diagnostics                http.stats
 *
 * Honesty rules (no invented data):
 *   - Daily / weekly / monthly damage have no documented source  -> null ("unavailable"), never 0.
 *   - XP has no established meaning (xp vs totalXp)             -> null.
 *   - Work and Trade statistics are out of scope (owner decision) -> null.
 *   - Offices cannot be read from a user record (they come from the government roster) -> null.
 *   - Country names come only from `country.getAllCountries`. An unknown id or an unreadable list -> null (callers show the id), never a made-up name.
 */
import type { Affiliation, EntityOption, Fetched, HttpStats, Membership, PlayerIdentity, ProfileCard, StatsCard, UnitSummary } from '@aon/core';
import { unitOptions } from '@aon/core';
import { WareraClient, type WareraClientOptions } from './client.js';
import { WareraGameData, type WareraGameDataOptions } from './game-data.js';
import { WareraVerificationSource } from './verification-source.js';
import { isObjectId } from './ids.js';

const PARTY_ROLE_ORDER = ['leader', 'treasurer', 'council', 'member'] as const;

export class WareraGame {
  readonly client: WareraClient;
  readonly data: WareraGameData;
  readonly verification: WareraVerificationSource;

  constructor(client: WareraClient, o: WareraGameDataOptions = {}) {
    this.client = client;
    this.data = new WareraGameData(client, o);
    this.verification = new WareraVerificationSource(client);
  }

  static create(o: WareraClientOptions & WareraGameDataOptions = {}): WareraGame {
    const { listTtlMs, ...clientOpts } = o;
    return new WareraGame(new WareraClient(clientOpts), listTtlMs === undefined ? {} : { listTtlMs });
  }

  // ------------------------------------------------------------------ sync engine port (GameData)
  readonly damageNeverDecreases = true as const;
  readonly governmentCodesVerified = true as const;
  governmentRoster: WareraGameData['governmentRoster'] = (c) => this.data.governmentRoster(c);
  countryCitizens: WareraGameData['countryCitizens'] = (c) => this.data.countryCitizens(c);
  playerProfile: WareraGameData['playerProfile'] = (id, opts) => this.data.playerProfile(id, opts);
  playerAllTimeDamage: WareraGameData['playerAllTimeDamage'] = (id) => this.data.playerAllTimeDamage(id);
  prefetchPlayers: WareraGameData['prefetchPlayers'] = (ids, need) => this.data.prefetchPlayers(ids, need);
  countryParties: WareraGameData['countryParties'] = (c) => this.data.countryParties(c);
  countryUnits: WareraGameData['countryUnits'] = (c) => this.data.countryUnits(c);

  /** Owner of one unit (`mu.user`), read from the unit record itself: an owner need not be listed among the unit's members. */
  async unitOwner(unitId: string): Promise<Fetched<{ ownerId: string | null }>> {
    if (!isObjectId(unitId)) return { status: 'error', message: 'invalid_id' };
    const r = await this.client.getMilitaryUnit(unitId);
    return r.status === 'ok' ? { status: 'ok', data: { ownerId: r.data.ownerId || null } } : (r as Fetched<never>);
  }

  // ------------------------------------------------------------------ verification
  playerByName(input: string): Promise<Fetched<PlayerIdentity>> { return this.verification.playerByName(input); }
  playerCompanies(playerId: string) { return this.verification.playerCompanies(playerId); }

  // ------------------------------------------------------------------ player card (only fields with a verified source)
  async playerCard(playerId: string): Promise<{ profile: Fetched<ProfileCard>; stats: Fetched<StatsCard> }> {
    const lite = await this.client.getUserLite(playerId);
    if (lite.status !== 'ok') return { profile: lite as Fetched<never>, stats: lite as Fetched<never> };
    const l = lite.data;
    const [prof, skills] = await Promise.all([
      this.data.playerProfile(playerId, { unit: true, countryId: l.countryId }),
      this.client.getUserSkills(playerId),
    ]);
    const unknown: Membership<Affiliation> = { state: 'unknown' };
    let party: Membership<Affiliation> = unknown; let unit: Membership<Affiliation> = unknown;
    if (prof.status === 'ok') {
      unit = prof.data.unit;
      const ps = prof.data.parties;
      if (ps) {
        if (ps.state === 'not_member') party = { state: 'not_member' };
        else if (ps.state === 'member' && ps.value.length === 1) {
          const e = ps.value[0]!;
          party = { state: 'member', value: { id: e.id, name: e.name, role: e.roles ? (PARTY_ROLE_ORDER.find((r) => e.roles!.includes(r)) ?? null) : null } };
        }   // several parties or unreadable => unknown (see the multi-party rule in game-data.ts)
      }
    }
    const profile: ProfileCard = {
      id: l.id, username: l.username, avatarUrl: null, countryId: l.countryId,
      level: l.level, xp: null, prestige: skills.status === 'ok' ? skills.data.prestigeLevel : null,
      damage: { total: l.damagesCount, day: null, week: null, month: null },
      offices: null, party, unit, skills: null, joinedAt: l.createdAt, serverTime: null,
    };
    const nothing = { all: null, day: null, week: null, month: null };
    const stats: StatsCard = { damage: { all: l.damagesCount, day: null, week: null, month: null }, work: nothing, trade: nothing, companies: null };
    return { profile: { status: 'ok', data: profile }, stats: { status: 'ok', data: stats } };
  }

  // ------------------------------------------------------------------ dashboard pickers
  /** Every country, for pickers and for checking that a country exists. A failed read stays non-ok, never an empty list. */
  async countryOptions(): Promise<Fetched<EntityOption[]>> {
    const r = await this.client.getAllCountries();
    return r.status === 'ok' ? { status: 'ok', data: r.data.map((c) => ({ id: c.id, name: c.name })) } : r;
  }

  /** null = not in the list, or the list is unreadable. Every caller already falls back to the id. */
  async countryName(id: string): Promise<string | null> {
    const r = await this.countryOptions();
    return r.status === 'ok' ? (r.data.find((c) => c.id === id)?.name ?? null) : null;
  }

  /** Name search over ALL military units (the list is fetched once and cached by the adapter). */
  async searchUnits(search: string, countryId?: string): Promise<Fetched<UnitSummary[]>> {
    const all = await this.data.allUnits();
    if (all.status !== 'ok') return all;
    const q = search.normalize('NFC').trim().toLowerCase();
    const hits = all.data.filter((u) => (countryId === undefined || u.countryId === countryId) && (q === '' || (u.name ?? '').toLowerCase().includes(q)));
    return { status: 'ok', data: hits.slice(0, 25) };
  }

  /** Display name of one party / unit by id (null-safe: unreadable => non-ok, never a guess). */
  async entityName(type: 'party' | 'unit', id: string): Promise<Fetched<string>> {
    if (!isObjectId(id)) return { status: 'error', message: 'invalid_id' };
    const r = type === 'party' ? await this.client.getParty(id) : await this.client.getMilitaryUnit(id);
    if (r.status !== 'ok') return r as Fetched<never>;
    return r.data.name ? { status: 'ok', data: r.data.name } : { status: 'incomplete', missing: ['name'] };
  }

  /** Same option mapping the dashboard uses for lists (kept here so adapters and tests share it). */
  static unitOptions(list: readonly UnitSummary[]): EntityOption[] { return unitOptions(list); }

  // ------------------------------------------------------------------ diagnostics
  get http(): { readonly stats: HttpStats } {
    const s = this.client.stats();
    return { stats: {
      requestsSent: s.transport.requests, cacheHits: s.cache.hits, dedupHits: s.cache.dedup,
      rateLimited: s.transport.rateLimited, errors: s.transport.errors,
      lastSuccessAt: null,                                   // not tracked by the transport: reported as unknown, never invented
      blockedUntil: s.limiter.blockedUntil,
    } };
  }
}

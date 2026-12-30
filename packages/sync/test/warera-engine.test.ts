import { describe, expect, it } from 'vitest';
import type { Fetched, PlayerProfile } from '@aon/core';
import { acceptDamageBaseline, listActiveLinks, updateGuildSettings } from '@aon/db';
import { syncGuild, syncOneUser } from '../src/index.js';
import type { ProfileOptions } from '../src/index.js';
import { FakeGame, ROLE, link, map, profileOf, rankRole, rosterOf, setup } from './harness.js';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
setOfficeCodes(WARERA_OFFICE_CODES);   // these tests exercise WarEra's government office codes (the engine defaults to Age of Nations')

/** The WarEra adapter's contract: damage never decreases; profiles carry multi-party memberships and skill data. */
class WareraFake extends FakeGame {
  readonly damageNeverDecreases = true; readonly governmentCodesVerified = true;
  optsSeen: Array<ProfileOptions | undefined> = [];
  override async playerProfile(id: string, opts?: ProfileOptions) { this.optsSeen.push(opts); return super.playerProfile(id); }
  owners = new Map<string, Fetched<{ ownerId: string | null }>>(); ownerCalls: string[] = [];
  async unitOwner(unitId: string) { this.ownerCalls.push(unitId); return this.owners.get(unitId) ?? ({ status: 'not_found' } as const); }
}
const run = async (h: { db: any; game: any; discord: any }, user = 'd1') => { const r = await syncOneUser({ db: h.db, game: h.game, discord: h.discord }, 'A', user); if ('error' in r) throw new Error(r.error); return r; };
const wsetup = async (opts: Parameters<typeof setup>[0] = {}) => { const h = await setup(opts); return { ...h, game: new WareraFake() }; };
const withP = (id: string, extra: Partial<PlayerProfile>): Fetched<PlayerProfile> => { const p = profileOf(id); if (p.status !== 'ok') throw new Error('bad'); return { status: 'ok', data: { ...p.data, ...extra } }; };
const levels = (o: Record<string, number>) => Object.fromEntries(['attack', 'criticalChance', 'criticalDamages', 'armor', 'precision', 'dodge', 'health', 'hunger', 'lootChance', 'companies', 'production', 'management', 'energy', 'stamina'].map((c) => [c, { level: o[c] ?? 0 }]));
const skillInput = (o: Record<string, number>, total: number, over: Record<string, unknown> = {}) => {
  const sk = levels(o); const spent = Object.values(sk).reduce((a, v) => a + (v.level * (v.level + 1)) / 2, 0);
  return { totalSkillPoints: total, spentSkillPoints: spent, availableSkillPoints: total - spent, prestigeLevel: 0, skills: sk, ...over };
};

describe('WarEra government (standard titles): grant / revoke / unknown', () => {
  const roster = (members: Array<[string, string]>) => rosterOf('eg', members.map(([userId, role]) => ({ userId, role })));
  it('grants a standard title from the complete roster', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'minister_defense', ROLE.econ); h.discord.give('A', 'd1');
    h.game.roster = roster([['p1', 'minOfDefense']]); await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.econ]);
  });
  it('REVOKES from the previous holder when the position is vacant in a COMPLETE roster (standard title)', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'minister_defense', ROLE.econ); h.discord.give('A', 'd1', ROLE.econ);
    h.game.roster = roster([['p9', 'minOfEconomy']]);                       // nobody holds minOfDefense any more
    await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([]);
  });
  it.each([['error', { status: 'error', message: 'HTTP 500' }], ['rate_limited', { status: 'rate_limited', retryAfterMs: 5 }], ['incomplete', { status: 'incomplete', missing: ['ministers'] }], ['not_found', { status: 'not_found' }]] as const)('roster %s => UNKNOWN: nothing is revoked', async (_n, bad) => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'minister_defense', ROLE.econ); h.discord.give('A', 'd1', ROLE.econ);
    h.game.roster = bad as Fetched<any>; await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.econ]);
  });
  it('any of the 7 titles can be mapped through government_role (admin picks the exact title code)', async () => {
    for (const title of ['minOfInterior', 'minOfCommunication', 'chiefOfStaff', 'advisor']) {
      const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'government_role', ROLE.other, title); h.discord.give('A', 'd1');
      h.game.roster = roster([['p1', title]]); await run(h); expect(h.discord.has('A', 'd1').has(ROLE.other), title).toBe(true);
      h.game.roster = roster([['p2', title]]); await run(h); expect(h.discord.has('A', 'd1').has(ROLE.other), `${title} vacated`).toBe(false);
    }
  });
  it('general Ministers role: ALL seven titles count (chiefOfStaff and advisor included); each can still have its own role', async () => {
    for (const title of ['minOfInterior', 'chiefOfStaff', 'advisor']) {
      const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'ministers', ROLE.foreign); await map(h.db, 'A', 'government_role', ROLE.other, title); h.discord.give('A', 'd1');
      h.game.roster = roster([['p1', title]]); await run(h); expect([...h.discord.has('A', 'd1')].sort(), title).toEqual([ROLE.foreign, ROLE.other].sort());
      h.game.roster = roster([['p2', title]]); await run(h); expect([...h.discord.has('A', 'd1')], `${title} vacated`).toEqual([]);
    }
  });
  it('an UNSEEN title code (future game change) only makes the general Ministers role unknown for its holder', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'ministers', ROLE.foreign); h.discord.give('A', 'd1', ROLE.foreign);
    h.game.roster = roster([['p1', 'brandNewTitle']]); await run(h); expect(h.discord.has('A', 'd1').has(ROLE.foreign)).toBe(true);      // kept: unknown
    const g = await wsetup(); await link(g.db, 'A', 'd1', 'p1'); await map(g.db, 'A', 'ministers', ROLE.foreign); g.discord.give('A', 'd1');
    g.game.roster = roster([['p1', 'brandNewTitle']]); await run(g); expect(g.discord.has('A', 'd1').has(ROLE.foreign)).toBe(false);   // never granted from an unrecognised office
  });
  it('a player who holds nothing at all loses the general Ministers role (complete roster proves it)', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'ministers', ROLE.foreign); h.discord.give('A', 'd1', ROLE.foreign);
    h.game.roster = roster([['p2', 'minOfDefense']]); await run(h); expect(h.discord.has('A', 'd1').has(ROLE.foreign)).toBe(false);
  });
});

describe('WarEra parties: a player may be in several', () => {
  it('two party-member roles of two parties both qualify (no membership_conflict) when the game is multi-party', async () => {
    const h = await wsetup(); await updateGuildSettings(h.db, 'A', { modules: { government: true, party: true, unit: false, alliance: false, ranks: false } }, null);
    await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'party_member', ROLE.party, 'pt_1'); await map(h.db, 'A', 'party_member', ROLE.ally, 'pt_2'); h.discord.give('A', 'd1');
    h.game.profiles.set('p1', withP('p1', { multiParty: true, parties: { state: 'member', value: [{ id: 'pt_1', name: 'One', roles: ['member'] }, { id: 'pt_2', name: 'Two', roles: ['member', 'council'] }] } }));
    const r = await run(h); expect([...h.discord.has('A', 'd1')].sort()).toEqual([ROLE.party, ROLE.ally].sort()); expect(r.notes ?? []).not.toContain('membership_conflict:party');
  });
  it('leaving ONE of two parties removes only that party role', async () => {
    const h = await wsetup(); await updateGuildSettings(h.db, 'A', { modules: { government: true, party: true, unit: false, alliance: false, ranks: false } }, null);
    await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'party_member', ROLE.party, 'pt_1'); await map(h.db, 'A', 'party_member', ROLE.ally, 'pt_2'); h.discord.give('A', 'd1', ROLE.party, ROLE.ally);
    h.game.profiles.set('p1', withP('p1', { multiParty: true, parties: { state: 'member', value: [{ id: 'pt_2', name: 'Two', roles: ['member'] }] } }));
    await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.ally]);
  });
  it('party leader / treasurer / council come from the per-party roles list', async () => {
    const h = await wsetup(); await updateGuildSettings(h.db, 'A', { modules: { government: true, party: true, unit: false, alliance: false, ranks: false } }, null);
    await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'party_leader', ROLE.pres, 'pt_1'); await map(h.db, 'A', 'party_role', ROLE.vice, 'treasurer'); h.discord.give('A', 'd1');
    h.game.profiles.set('p1', withP('p1', { multiParty: true, parties: { state: 'member', value: [{ id: 'pt_1', name: 'One', roles: ['leader', 'council', 'treasurer', 'member'] }] } }));
    await run(h); expect([...h.discord.has('A', 'd1')].sort()).toEqual([ROLE.pres, ROLE.vice].sort());
  });
  it('unknown party membership (index unreadable) never removes a party role', async () => {
    const h = await wsetup(); await updateGuildSettings(h.db, 'A', { modules: { government: true, party: true, unit: false, alliance: false, ranks: false } }, null);
    await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'party_member', ROLE.party, 'pt_1'); h.discord.give('A', 'd1', ROLE.party);
    h.game.profiles.set('p1', withP('p1', { multiParty: true, parties: { state: 'unknown' } })); await run(h); expect(h.discord.has('A', 'd1').has(ROLE.party)).toBe(true);
  });
  it('the engine asks the adapter only for what the enabled rules need (skills, parties, unit)', async () => {
    const h = await wsetup(); await updateGuildSettings(h.db, 'A', { modules: { government: true, party: true, unit: false, alliance: false, ranks: false } }, null);
    await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'party_member', ROLE.party, 'pt_1'); await map(h.db, 'A', 'build_war', ROLE.econ); h.discord.give('A', 'd1');
    h.game.profiles.set('p1', withP('p1', {})); await run(h);
    expect(h.game.optsSeen[0]).toMatchObject({ skills: true, partyIds: ['pt_1'], unit: false, countryId: 'eg' });
  });
});

describe('WarEra builds (D4): classification from skill data', () => {
  const setupBuild = async (skillData: Fetched<any> | undefined, initial: string[] = []) => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1');
    await map(h.db, 'A', 'build_war', ROLE.pres); await map(h.db, 'A', 'build_eco', ROLE.vice); await map(h.db, 'A', 'build_hybrid', ROLE.econ); h.discord.give('A', 'd1', ...initial);
    h.game.profiles.set('p1', withP('p1', skillData === undefined ? {} : { skillData })); return h;
  };
  it('a war build gets only the War role; the other build roles are removed', async () => {
    const h = await setupBuild({ status: 'ok', data: skillInput({ attack: 5, health: 3 }, 24) }, [ROLE.vice]);
    const r = await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.pres]); expect(r.build).toBe('war');
  });
  it('an economy build and a hybrid build map to their own roles', async () => {
    expect([...(await (async () => { const h = await setupBuild({ status: 'ok', data: skillInput({ production: 4, companies: 3 }, 16) }); await run(h); return h.discord.has('A', 'd1'); })())]).toEqual([ROLE.vice]);
    expect([...(await (async () => { const h = await setupBuild({ status: 'ok', data: skillInput({ attack: 2, production: 2 }, 12) }); await run(h); return h.discord.has('A', 'd1'); })())]).toEqual([ROLE.econ]);
  });
  it('prestige / inconsistent / unknown skill => insufficient: NO build role is changed', async () => {
    for (const data of [skillInput({ attack: 5 }, 16, { prestigeLevel: 1 }), skillInput({ attack: 5 }, 16, { spentSkillPoints: 99 }), { ...skillInput({ attack: 5 }, 40), skills: { ...levels({ attack: 5 }), mystery: { level: 2 } } }]) {
      const h = await setupBuild({ status: 'ok', data }, [ROLE.vice, ROLE.econ]); const r = await run(h);
      expect([...h.discord.has('A', 'd1')].sort()).toEqual([ROLE.vice, ROLE.econ].sort()); expect(r.build).toBe('insufficient');
    }
  });
  it.each([['error', { status: 'error', message: 'x' }], ['rate_limited', { status: 'rate_limited' }], ['incomplete', { status: 'incomplete', missing: ['leveling'] }], ['not_found', { status: 'not_found' }]] as const)('skill data %s => UNKNOWN: build roles untouched', async (_n, bad) => {
    const h = await setupBuild(bad as Fetched<any>, [ROLE.pres]); await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.pres]);
  });
  it('stamina invested: still classified, and recorded for review (seen.buildReview)', async () => {
    const h = await setupBuild({ status: 'ok', data: skillInput({ attack: 7, stamina: 2 }, 40) }); const r = await run(h);
    expect(r.build).toBe('war'); expect(h.discord.has('A', 'd1').has(ROLE.pres)).toBe(true); expect(r.seen?.buildReview).toEqual(['stamina_invested']);
  });
});

describe('WarEra damage guard in the sync engine', () => {
  const ranked = async () => { const h = await wsetup({ withRanks: true }); await link(h.db, 'A', 'd1', 'p1'); h.discord.give('A', 'd1'); return h; };
  const audits = async (h: { db: any }) => (await h.db.query(`SELECT action FROM audit_events WHERE action LIKE 'sync.damage%'`)).rows.map((r: any) => r.action);
  it('a normal increase promotes and stores the value', async () => {
    const h = await ranked(); h.game.damage.set('p1', { status: 'ok', data: 5_000_000 }); await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([rankRole(9)]);
    h.game.damage.set('p1', { status: 'ok', data: 6_000_000 }); await run(h); expect((await listActiveLinks(h.db, 'A'))[0]!.lastDamage).toBe(6_000_000);
  });
  it('a LOWER value is untrusted: rank kept even with the immediate-demotion policy, baseline kept, one audit event per day', async () => {
    const h = await ranked(); h.game.damage.set('p1', { status: 'ok', data: 63_688_974 }); await run(h); const top = [...h.discord.has('A', 'd1')];
    h.game.damage.set('p1', { status: 'ok', data: 1_000 });
    const r1 = await run(h); const r2 = await run(h);
    expect([...h.discord.has('A', 'd1')]).toEqual(top); expect((await listActiveLinks(h.db, 'A'))[0]!.lastDamage).toBe(63_688_974);
    expect(r1.notes).toContain('damage_regression'); expect(r1.lookups['damage']).toBe('incomplete'); expect(r2.notes).toContain('damage_regression');
    expect(await audits(h)).toEqual(['sync.damage_regression']);
    const ev = (await h.db.query(`SELECT details FROM audit_events WHERE action='sync.damage_regression'`)).rows[0]!.details; expect(ev).toEqual({ playerId: 'p1', previousDamage: 63_688_974, currentDamage: 1_000 });
  });
  it('after the admin accepts the new baseline, the engine adopts the lower value and re-ranks (audited)', async () => {
    const h = await ranked(); h.game.damage.set('p1', { status: 'ok', data: 63_688_974 }); await run(h);
    h.game.damage.set('p1', { status: 'ok', data: 12_000 }); await run(h); const stuck = [...h.discord.has('A', 'd1')];
    expect(await acceptDamageBaseline(h.db, { guildId: 'A', discordUserId: 'd1', actorId: 'admin' })).toMatchObject({ ok: true });
    await run(h);
    expect([...h.discord.has('A', 'd1')]).toEqual([rankRole(1)]); expect(stuck).not.toEqual([rankRole(1)]);          // soldier (>= 10,000)
    expect((await listActiveLinks(h.db, 'A'))[0]!.lastDamage).toBe(12_000); expect((await audits(h))).toContain('sync.damage_regression');
    expect((await h.db.query(`SELECT 1 FROM audit_events WHERE action='link.damage_baseline_accepted'`)).rows.length).toBe(1);
  });
  it('equal damage is fine; absent damage (not_found/incomplete) keeps the rank', async () => {
    const h = await ranked(); h.game.damage.set('p1', { status: 'ok', data: 5_000_000 }); await run(h);
    await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([rankRole(9)]);
    h.game.damage.set('p1', { status: 'incomplete', missing: ['stats.damagesCount'] }); await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([rankRole(9)]);
  });
  it('a game WITHOUT the flag (AoN) keeps its demotion policy: the guard is not applied', async () => {
    const h = await setup({ withRanks: true }); await link(h.db, 'A', 'd1', 'p1'); h.discord.give('A', 'd1');
    h.game.damage.set('p1', { status: 'ok', data: 63_688_974 }); await run(h); h.game.damage.set('p1', { status: 'ok', data: 12_000 }); await run(h);
    expect([...h.discord.has('A', 'd1')]).toEqual([rankRole(1)]);
  });
  it('explain-only (dry run) never writes the audit event', async () => {
    const h = await ranked(); h.game.damage.set('p1', { status: 'ok', data: 63_688_974 }); await run(h);
    h.game.damage.set('p1', { status: 'ok', data: 1_000 });
    const { syncMemberExplain } = await import('../src/index.js'); const { listActiveLinks: l2, getGuildConfig, listRoleMappings, getLadder } = await import('@aon/db');
    const links = await l2(h.db, 'A'); const cfg = (await getGuildConfig(h.db, 'A'))!;
    await syncMemberExplain({ db: h.db, game: h.game, discord: h.discord, now: () => new Date(), cfg, mappings: await listRoleMappings(h.db, 'A'), ladder: await getLadder(h.db, 'A') }, links[0]!);
    expect(await audits(h)).toEqual([]);
  });
});

describe('whole-guild runs keep the game contract (options and damage guard survive the per-run cache wrapper)', () => {
  it('syncGuild passes the profile options and honours damageNeverDecreases', async () => {
    const h = await wsetup({ withRanks: true }); await updateGuildSettings(h.db, 'A', { modules: { government: true, party: true, unit: false, alliance: false, ranks: true } }, null);
    await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'party_member', ROLE.party, 'pt_1'); h.discord.give('A', 'd1');
    h.game.profiles.set('p1', withP('p1', { multiParty: true, parties: { state: 'member', value: [{ id: 'pt_1', name: 'One', roles: ['member'] }] } }));
    h.game.damage.set('p1', { status: 'ok', data: 63_688_974 });
    const go = () => syncGuild({ db: h.db, game: h.game, discord: h.discord }, { guildId: 'A', kind: 'all', requestedBy: null });
    await go(); expect(h.game.optsSeen[0]).toMatchObject({ partyIds: ['pt_1'], countryId: 'eg' }); const held = [...h.discord.has('A', 'd1')].sort();
    expect(held).toEqual([ROLE.party, rankRole(13)].sort());
    h.game.damage.set('p1', { status: 'ok', data: 1_000 }); await go();
    expect([...h.discord.has('A', 'd1')].sort()).toEqual(held);                                      // a lower value is never a demotion for this game
    expect((await h.db.query(`SELECT 1 FROM audit_events WHERE action='sync.damage_regression'`)).rows.length).toBe(1);
  });
  it('the membership re-check (before a write) re-reads the profile WITH the same options', async () => {
    const h = await wsetup(); await updateGuildSettings(h.db, 'A', { modules: { government: true, party: true, unit: false, alliance: false, ranks: false } }, null);
    await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'party_member', ROLE.party, 'pt_1'); h.discord.give('A', 'd1');
    h.game.profiles.set('p1', withP('p1', { multiParty: true, parties: { state: 'member', value: [{ id: 'pt_1', name: 'One', roles: ['member'] }] } }));
    await run(h); expect(h.game.optsSeen.length).toBe(2); expect(h.game.optsSeen[1]).toEqual({ ...h.game.optsSeen[0], fresh: { party: true, unit: false } }); expect(h.discord.has('A', 'd1').has(ROLE.party)).toBe(true);
  });
});

describe('unit_owner (per-unit ownership on military-unit servers)', () => {
  const setupU = async () => { const h = await wsetup(); await updateGuildSettings(h.db, 'A', { modules: { government: false, party: false, unit: true, alliance: false, ranks: false } }, null); await link(h.db, 'A', 'd1', 'p1'); return h; };
  const own = (id: string | null): Fetched<{ ownerId: string | null }> => ({ status: 'ok', data: { ownerId: id } });

  it('grants the role to the unit\'s owner EVEN WHEN the owner is not a member of the unit (owner and membership are independent)', async () => {
    const h = await setupU(); await map(h.db, 'A', 'unit_owner', ROLE.unit, 'u1'); h.discord.give('A', 'd1');
    h.game.profiles.set('p1', withP('p1', { unit: { state: 'not_member' } })); h.game.owners.set('u1', own('p1'));
    const r = await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.unit]); expect(r.added).toEqual([ROLE.unit]);
  });
  it('revokes when the COMPLETE unit record names someone else as owner', async () => {
    const h = await setupU(); await map(h.db, 'A', 'unit_owner', ROLE.unit, 'u1'); h.discord.give('A', 'd1', ROLE.unit);
    h.game.profiles.set('p1', withP('p1', { unit: { state: 'not_member' } })); h.game.owners.set('u1', own('someone-else'));
    await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([]);
  });
  it('UNKNOWN never changes anything: unit unreadable / not found / owner field missing (ownerId null)', async () => {
    for (const verdict of [{ status: 'error', message: 'down' }, { status: 'not_found' }, { status: 'incomplete', missing: ['user'] }, own(null)] as Fetched<{ ownerId: string | null }>[]) {
      const h = await setupU(); await map(h.db, 'A', 'unit_owner', ROLE.unit, 'u1'); h.discord.give('A', 'd1', ROLE.unit);
      h.game.profiles.set('p1', withP('p1', { unit: { state: 'not_member' } })); h.game.owners.set('u1', verdict);
      const r = await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.unit]); expect(r.removed).toEqual([]);
      // and nothing is GRANTED on unknown either
      const g = await setupU(); await map(g.db, 'A', 'unit_owner', ROLE.unit, 'u1'); g.discord.give('A', 'd1');
      g.game.profiles.set('p1', withP('p1', { unit: { state: 'not_member' } })); g.game.owners.set('u1', verdict); await run(g); expect([...g.discord.has('A', 'd1')]).toEqual([]);
    }
  });
  it('a game WITHOUT unitOwner support never grants or removes the role', async () => {
    const h = await setupU(); await map(h.db, 'A', 'unit_owner', ROLE.unit, 'u1'); h.discord.give('A', 'd1', ROLE.unit);
    h.game.profiles.set('p1', withP('p1', { unit: { state: 'not_member' } })); (h.game as unknown as { unitOwner?: unknown }).unitOwner = undefined;
    const r = await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.unit]); expect(r.removed).toEqual([]);
  });
  it('the unit comes from the server\'s configured unit when the mapping has no reference of its own', async () => {
    const h = await setupU(); await updateGuildSettings(h.db, 'A', { unit_id: 'u9' }, null); await map(h.db, 'A', 'unit_owner', ROLE.unit); h.discord.give('A', 'd1');
    h.game.profiles.set('p1', withP('p1', { unit: { state: 'not_member' } })); h.game.owners.set('u9', own('p1'));
    await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.unit]); expect(h.game.ownerCalls).toEqual(['u9']);
  });
  it('without any unit (no reference, none configured) nothing changes and the game is not asked', async () => {
    const h = await setupU(); await updateGuildSettings(h.db, 'A', { unit_id: null }, null); await map(h.db, 'A', 'unit_owner', ROLE.unit); h.discord.give('A', 'd1', ROLE.unit);
    h.game.profiles.set('p1', withP('p1', { unit: { state: 'not_member' } }));
    await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.unit]); expect(h.game.ownerCalls).toEqual([]);
  });
  it('several mappings of the same unit cost ONE ownership lookup per member sync', async () => {
    const h = await setupU(); await map(h.db, 'A', 'unit_owner', ROLE.unit, 'u1'); await map(h.db, 'A', 'unit_owner', ROLE.ally, 'u1'); h.discord.give('A', 'd1');
    h.game.profiles.set('p1', withP('p1', { unit: { state: 'not_member' } })); h.game.owners.set('u1', own('p1'));
    await run(h); expect([...h.discord.has('A', 'd1')].sort()).toEqual([ROLE.unit, ROLE.ally].sort()); expect(h.game.ownerCalls).toEqual(['u1']);
  });
  it('owner of one unit does not get the role mapped to ANOTHER unit', async () => {
    const h = await setupU(); await map(h.db, 'A', 'unit_owner', ROLE.unit, 'u1'); await map(h.db, 'A', 'unit_owner', ROLE.ally, 'u2'); h.discord.give('A', 'd1', ROLE.ally);
    h.game.profiles.set('p1', withP('p1', { unit: { state: 'not_member' } })); h.game.owners.set('u1', own('p1')); h.game.owners.set('u2', own('p2'));
    await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.unit]);
  });
});

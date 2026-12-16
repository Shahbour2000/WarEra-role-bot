/**
 * End-to-end: the REAL sync engine + the REAL WareraGameData + the WarEra client against a fake WarEra HTTP server (real fixtures as payloads)
 * and the fake Discord. Proves the whole read path (HTTP -> mapper -> adapter -> engine -> role plan) including every failure mode.
 */
import { describe, expect, it } from 'vitest';
import { acceptDamageBaseline, listActiveLinks, updateGuildSettings } from '@aon/db';
import { syncOneUser } from '@aon/sync';
import { link, map, rankRole, setup, ROLE } from '../../sync/test/harness.js';
import { WareraClient } from '../src/client.js';
import { WareraGameData } from '../src/game-data.js';
import { ID, fakeClock, fixture, json, ok, server } from './helpers.js';
import type { Handler } from './helpers.js';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
setOfficeCodes(WARERA_OFFICE_CODES);   // these tests exercise WarEra's government office codes (the engine defaults to Age of Nations')

const userLite = fixture('001').response.body as any;
const COUNTRY = '6813b6d546e731854c7ac845';
const egypt = json('government_sample.json').egypt.government;
const skills = json('skills_sample.json').items as any[];

async function env(handlers: Record<string, Handler>, opts: { withRanks?: boolean } = {}) {
  const h = await setup(opts); await updateGuildSettings(h.db, 'A', { country_id: COUNTRY }, null);
  const k = fakeClock(); const s = server(handlers); s.setClock(k.now);
  const client = new WareraClient({ fetchImpl: s.fn, now: k.now, sleep: k.sleep, random: () => 0.5, maxRetries: 0, cacheTtlMs: 0 });
  const game = new WareraGameData(client, { now: k.now, listTtlMs: 0 });
  const run = async (user = 'd1') => { const r = await syncOneUser({ db: h.db, game, discord: h.discord }, 'A', user); if ('error' in r) throw new Error(r.error); return r; };
  return { ...h, game, run, s };
}
const lite = (over: Record<string, unknown> = {}): Handler => (i) => ok({ ...userLite.result.data, _id: i.userId, username: 'Somebody', country: COUNTRY, ...over });

describe('e2e: government roles from real WarEra data', () => {
  it('grants president, then REVOKES when the complete government shows the position vacant, and NEVER on an outage', async () => {
    let gov: any = egypt; let down = false;
    const e = await env({ 'government.getByCountryId': () => (down ? new Response('x', { status: 503 }) : ok(gov)), 'user.getUserLite': lite() });
    await link(e.db, 'A', 'd1', egypt.president); await map(e.db, 'A', 'president', ROLE.pres); e.discord.give('A', 'd1');
    await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([ROLE.pres]);
    down = true; await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([ROLE.pres]);                       // API down => UNKNOWN => kept
    gov = { ...egypt, president: ID(999) }; down = false; await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([]);   // somebody else is president => revoked
    gov = { ...egypt }; delete gov.president; e.discord.give('A', 'd1', ROLE.pres); await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([]);   // vacant president => revoked
    gov = { _id: egypt._id, country: COUNTRY }; e.discord.give('A', 'd1', ROLE.pres); await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([ROLE.pres]);   // malformed government (no ministers[]) => incomplete => kept
  });
  it('a standard minister title: granted to the holder, revoked from the previous holder on vacancy', async () => {
    const m = egypt.ministers.find((x: any) => x.title === 'minOfDefense') ?? egypt.ministers[0]; const title = m.title;
    let gov: any = egypt; const e = await env({ 'government.getByCountryId': () => ok(gov), 'user.getUserLite': lite() });
    await link(e.db, 'A', 'd1', m.user); await map(e.db, 'A', 'government_role', ROLE.econ, title); e.discord.give('A', 'd1');
    await e.run(); expect(e.discord.has('A', 'd1').has(ROLE.econ)).toBe(true);
    gov = { ...egypt, ministers: egypt.ministers.filter((x: any) => x.title !== title) }; await e.run(); expect(e.discord.has('A', 'd1').has(ROLE.econ)).toBe(false);
  });
});

describe('e2e: build roles from real skill data', () => {
  const real = skills[3]!;                                                       // 11 levels, economy build in the probe data
  const skillsOf = () => ({ leveling: real.leveling, skills: real.skills });
  it('classifies a real profile and grants the matching build role only', async () => {
    const P = ID(7); const e = await env({ 'user.getUserLite': lite(), 'user.getUserSkills': (i) => ok({ _id: i.userId, ...skillsOf() }) });
    await link(e.db, 'A', 'd1', P); await map(e.db, 'A', 'build_war', ROLE.pres); await map(e.db, 'A', 'build_eco', ROLE.vice); await map(e.db, 'A', 'build_hybrid', ROLE.econ); e.discord.give('A', 'd1', ROLE.pres);
    const r = await e.run(); expect(r.build).toBe('eco'); expect([...e.discord.has('A', 'd1')]).toEqual([ROLE.vice]);
  });
  it('skills endpoint failing => build roles untouched', async () => {
    const P = ID(7); const e = await env({ 'user.getUserLite': lite(), 'user.getUserSkills': () => new Response('x', { status: 503 }) });
    await link(e.db, 'A', 'd1', P); await map(e.db, 'A', 'build_war', ROLE.pres); e.discord.give('A', 'd1', ROLE.pres); await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([ROLE.pres]);
  });
  it('a prestige profile is refused: nothing changes', async () => {
    const P = ID(7); const e = await env({ 'user.getUserLite': lite(), 'user.getUserSkills': (i) => ok({ _id: i.userId, leveling: { ...real.leveling, prestigeLevel: 1 }, skills: real.skills }) });
    await link(e.db, 'A', 'd1', P); await map(e.db, 'A', 'build_war', ROLE.pres); await map(e.db, 'A', 'build_eco', ROLE.vice); e.discord.give('A', 'd1', ROLE.pres); const r = await e.run();
    expect(r.build).toBe('insufficient'); expect([...e.discord.has('A', 'd1')]).toEqual([ROLE.pres]);
  });
});

describe('e2e: damage ranks and the regression guard', () => {
  it('promotes from stats.damagesCount (63,688,974 => Brigadier General); a lower value changes nothing; the admin re-accepts the baseline', async () => {
    let dmg = 63_688_974; const P = ID(7);
    const e = await env({ 'user.getUserLite': (i) => ok({ ...userLite.result.data, _id: i.userId, username: 'S', country: COUNTRY, stats: { damagesCount: dmg } }) }, { withRanks: true });
    await link(e.db, 'A', 'd1', P); e.discord.give('A', 'd1');
    await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([rankRole(13)]);
    dmg = 1_000; await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([rankRole(13)]); expect((await listActiveLinks(e.db, 'A'))[0]!.lastDamage).toBe(63_688_974);
    expect((await e.db.query(`SELECT 1 FROM audit_events WHERE action='sync.damage_regression'`)).rows.length).toBe(1);
    await acceptDamageBaseline(e.db, { guildId: 'A', discordUserId: 'd1', actorId: 'admin' });
    dmg = 12_000; await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([rankRole(1)]);
  });
  it('profile without damagesCount keeps the current rank', async () => {
    const P = ID(7); const e = await env({ 'user.getUserLite': (i) => ok({ ...userLite.result.data, _id: i.userId, country: COUNTRY, stats: {} }) }, { withRanks: true });
    await link(e.db, 'A', 'd1', P); e.discord.give('A', 'd1', rankRole(6)); await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([rankRole(6)]);
  });
});

describe('e2e: citizens, parties and units', () => {
  it('citizen role: granted from the complete list, removed only when the COMPLETE list lacks the player, kept on a failed page', async () => {
    const P = ID(7); let pages: string[][] = [[P]]; let bad = false;
    const e = await env({ 'user.getUserLite': lite(), 'user.getUsersByCountry': (i) => { if (bad && i.cursor) return new Response('x', { status: 503 }); const idx = i.cursor ? Number(String(i.cursor).split('.')[1]) : 0; return ok({ items: (pages[idx] ?? []).map((id) => ({ _id: id, createdAt: 'x' })), ...(idx + 1 < pages.length ? { nextCursor: `v2.${idx + 1}` } : {}) }); } });
    await link(e.db, 'A', 'd1', P); await map(e.db, 'A', 'citizen', ROLE.citizen); e.discord.give('A', 'd1');
    await e.run(); expect(e.discord.has('A', 'd1').has(ROLE.citizen)).toBe(true);
    pages = [[ID(1)], [ID(2)]]; bad = true; await e.run(); expect(e.discord.has('A', 'd1').has(ROLE.citizen)).toBe(true);          // page 2 fails => unknown => kept
    bad = false; await e.run(); expect(e.discord.has('A', 'd1').has(ROLE.citizen)).toBe(false);                                     // complete list without the player => removed
  });
  it('FAIL-SAFE: a player listed by TWO parties gets NO party role granted and NONE removed; once only one party lists him the roles are decided again', async () => {
    const P = ID(7); const A = ID(50), B = ID(51); let parties: any[] = [{ _id: A, name: 'A', country: COUNTRY, members: [P], councilMembers: [] }, { _id: B, name: 'B', country: COUNTRY, members: [P], councilMembers: [] }];
    const e = await env({ 'user.getUserLite': lite(), 'party.getManyPaginated': () => ok({ items: parties }), 'party.getById': (i) => ok(parties.find((p) => p._id === i.partyId)) });
    await updateGuildSettings(e.db, 'A', { modules: { government: true, party: true, unit: false, alliance: false, ranks: false } }, null);
    await link(e.db, 'A', 'd1', P); await map(e.db, 'A', 'party_member', ROLE.party, A); await map(e.db, 'A', 'party_member', ROLE.ally, B);
    e.discord.give('A', 'd1');
    await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([]);                                               // ambiguous => nothing granted
    e.discord.give('A', 'd1', ROLE.party, ROLE.ally);
    await e.run(); expect([...e.discord.has('A', 'd1')].sort()).toEqual([ROLE.party, ROLE.ally].sort());            // ambiguous => nothing removed
    parties = [{ ...parties[0], members: [] }, parties[1]]; await e.run(); expect([...e.discord.has('A', 'd1')]).toEqual([ROLE.ally]);   // now provably only in B
  });
});

import { describe, expect, it } from 'vitest';
import type { GameData } from '@aon/sync';
import { WareraClient } from '../src/client.js';
import { WareraGameData, buildInputOf, rosterOf } from '../src/game-data.js';
import { mapGovernment, mapUserSkills } from '../src/mappers.js';
import { ID, fakeClock, fixture, json, ok, server, trpcError } from './helpers.js';
import type { Handler } from './helpers.js';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
setOfficeCodes(WARERA_OFFICE_CODES);   // these tests exercise WarEra's government office codes (the engine defaults to Age of Nations')

const userLite = fixture('001').response.body as any;
const notFound = fixture('002').response.body;
const gov = json('government_sample.json');
const skills = json('skills_sample.json').items as any[];
const COUNTRY = ID(900);

interface W { users?: Record<string, any>; parties?: any[]; units?: any[]; unitsPages?: any[][]; government?: any; citizenPages?: any[][]; skills?: Record<string, any> }
function world(w: W, extra: Record<string, Handler> = {}) {
  const k = fakeClock();
  const s = server({
    'user.getUserLite': (i) => { const u = w.users?.[i.userId]; return u === undefined ? notFound : u === 'error' ? trpcError(500, 'INTERNAL_SERVER_ERROR', 'x') : ok({ ...userLite.result.data, _id: i.userId, username: `U-${i.userId.slice(-3)}`, ...u }); },
    'user.getUserSkills': (i) => { const sk = w.skills?.[i.userId]; return sk === undefined ? notFound : ok({ _id: i.userId, ...sk }); },
    'party.getManyPaginated': () => ok({ items: w.parties ?? [] }),
    'party.getById': (i) => { const p = (w.parties ?? []).find((x) => x._id === i.partyId); return p ? ok(p) : fixture('007').response.body; },
    'mu.getById': (i) => { const u = (w.units ?? []).find((x) => x._id === i.muId); return u ? ok(u) : fixture('008').response.body; },
    'mu.getManyPaginated': (i) => { const pages = w.unitsPages ?? [w.units ?? []]; const idx = i.cursor ? Number(String(i.cursor).split('.')[1]) : 0; return ok({ items: pages[idx] ?? [], ...(idx + 1 < pages.length ? { nextCursor: `v2.${idx + 1}` } : {}) }); },
    'government.getByCountryId': () => (w.government === undefined ? fixture('010').response.body : ok(w.government)),
    'user.getUsersByCountry': (i) => { const pages = w.citizenPages ?? [[]]; const idx = i.cursor ? Number(String(i.cursor).split('.')[1]) : 0; return ok({ items: (pages[idx] ?? []).map((id) => ({ _id: id, createdAt: 'x' })), ...(idx + 1 < pages.length ? { nextCursor: `v2.${idx + 1}` } : {}) }); },
    ...extra,
  });
  s.setClock(k.now);
  const client = new WareraClient({ baseUrl: 'https://api2.warera.io/trpc', fetchImpl: s.fn, now: k.now, sleep: k.sleep, random: () => 0.5, maxRetries: 0 });
  return { game: new WareraGameData(client, { now: k.now }), s, k, client };
}
const party = (id: string, members: string[], over: Record<string, unknown> = {}) => ({ _id: id, name: `Party ${id.slice(-2)}`, country: COUNTRY, members, councilMembers: [], ...over });
const unit = (id: string, owner: string, members: string[], over: Record<string, unknown> = {}) => ({ _id: id, user: owner, name: `Unit ${id.slice(-2)}`, country: COUNTRY, members, roles: { commanders: [], managers: [] }, ...over });
const P1 = ID(1), P2 = ID(2), P3 = ID(3);

describe('conformance: the adapter IS the sync engine\'s GameData port', () => {
  it('is assignable to GameData and declares the damage guard', () => {
    const { game } = world({}); const port: GameData = game; expect(port.damageNeverDecreases).toBe(true);
  });
});

describe('governmentRoster (real governments)', () => {
  it('Egypt: president, vice president, ministers (role = title), congress', async () => {
    const e = gov.egypt.government; const { game } = world({ government: e });
    const r = await game.governmentRoster(e.country); expect(r.status).toBe('ok'); if (r.status !== 'ok') return;
    const roles = (name: string) => r.data.members.filter((m) => m.role === name).map((m) => m.playerId);
    expect(roles('president')).toEqual([e.president]); expect(roles('vicePresident')).toEqual(e.vicePresident ? [e.vicePresident] : []);
    expect(r.data.members.filter((m) => m.role === 'congress').length).toBe(e.congressMembers.length);
    for (const m of e.ministers) expect(r.data.members.some((x) => x.playerId === m.user && x.role === m.title)).toBe(true);
    expect(r.data.unknownRoles).toEqual([]); expect(r.data.countryId).toBe(e.country);
  });
  it('a country with no president simply has no president member (a real vacancy of a standard position)', async () => {
    const g = gov.no_president.government; const r = await world({ government: g }).game.governmentRoster(g.country);
    expect(r.status === 'ok' && r.data.members.some((m) => m.role === 'president')).toBe(false);
  });
  it('custom titles travel as `label` on the minister entry; title stays the raw role', async () => {
    const g = gov.custom_minister.government; const r = await world({ government: g }).game.governmentRoster(g.country);
    const m = g.ministers.find((x: any) => x.customTitle); expect(r.status === 'ok' && r.data.members.find((x) => x.playerId === m.user && x.role === m.title)?.label).toBe(m.customTitle);
  });
  it('kinds: minOfDefense/minOfEconomy/minOfForeignAffairs map to the ministry kinds, the others to `other`', () => {
    const g = mapGovernment({ _id: ID(5), country: COUNTRY, ministers: [{ user: P1, title: 'minOfDefense' }, { user: P2, title: 'advisor' }, { user: P3, title: 'brandNewTitle' }] });
    if (g.status !== 'ok') throw new Error('x'); const r = rosterOf(g.data);
    expect(r.members.map((m) => [m.role, m.kind])).toEqual([['minOfDefense', 'minister_defense'], ['advisor', 'other'], ['brandNewTitle', 'other']]); expect(r.unknownRoles).toEqual(['brandNewTitle']);
  });
  it('404 => not_found, malformed body => incomplete, outage => error: never a roster', async () => {
    expect((await world({}).game.governmentRoster(COUNTRY)).status).toBe('not_found');
    expect((await world({ government: { _id: ID(5), country: COUNTRY } }).game.governmentRoster(COUNTRY)).status).toBe('incomplete');
    expect((await world({}, { 'government.getByCountryId': () => new Response('x', { status: 503 }) }).game.governmentRoster(COUNTRY)).status).toBe('error');
  });
});

describe('countryCitizens', () => {
  it('complete walk over pages => index of ids', async () => {
    const { game } = world({ citizenPages: [[P1, P2], [P3]] }); const r = await game.countryCitizens(COUNTRY);
    expect(r.status === 'ok' && [r.data.total, [...r.data.byId.keys()]]).toEqual([3, [P1, P2, P3]]);
  });
  it('a failing page => NOT ok (a partial citizen list would remove roles)', async () => {
    const { game } = world({ citizenPages: [[P1], [P2]] }, { 'user.getUsersByCountry': (i) => (i.cursor ? new Response('x', { status: 503 }) : ok({ items: [{ _id: P1, createdAt: 'x' }], nextCursor: 'v2.1' })) });
    expect((await game.countryCitizens(COUNTRY)).status).not.toBe('ok');
  });
  it('a complete result is reused briefly, a failure never is', async () => {
    let fail = true; const { game, s, k } = world({}, { 'user.getUsersByCountry': () => (fail ? new Response('x', { status: 503 }) : ok({ items: [{ _id: P1, createdAt: 'x' }] })) });
    expect((await game.countryCitizens(COUNTRY)).status).toBe('error'); fail = false;
    expect((await game.countryCitizens(COUNTRY)).status).toBe('ok'); const n = s.log.length; await game.countryCitizens(COUNTRY); expect(s.log.length).toBe(n);
    k.c.t += 121_000; await game.countryCitizens(COUNTRY); expect(s.log.length).toBeGreaterThan(n);
  });
});

describe('playerProfile / damage', () => {
  it('base fields come from getUserLite; damage = stats.damagesCount', async () => {
    const { game } = world({ users: { [P1]: { country: COUNTRY, stats: { damagesCount: 63_688_974 } } } }); const r = await game.playerProfile(P1);
    expect(r.status === 'ok' && [r.data.countryId, r.data.damageTotal, r.data.multiParty, r.data.parties, r.data.skillData]).toEqual([COUNTRY, { status: 'ok', data: 63_688_974 }, undefined, undefined, undefined]);
    expect(await game.playerAllTimeDamage(P1)).toEqual({ status: 'ok', data: 63_688_974 });
  });
  it('absent damagesCount => incomplete (never 0); missing user => not_found; outage => error', async () => {
    const { game } = world({ users: { [P1]: { stats: {} }, [P2]: 'error' } });
    expect(await game.playerAllTimeDamage(P1)).toEqual({ status: 'incomplete', missing: ['stats.damagesCount'] }); expect((await game.playerAllTimeDamage(ID(404))).status).toBe('not_found'); expect((await game.playerProfile(P2)).status).toBe('error');
  });
  it('parties: a player in ONE party gets that party with leader / treasurer / council roles', async () => {
    const A = ID(50), B = ID(51), C = ID(52);
    const { game } = world({ users: { [P1]: {}, [P2]: {} }, parties: [party(A, [P1, P2], { leader: P1, councilMembers: [P1] }), party(B, [P3], { treasurer: P3 }), party(C, [P2])] });
    const r = await game.playerProfile(P1, { countryId: COUNTRY }); expect(r.status).toBe('ok'); if (r.status !== 'ok') return;
    expect(r.data.parties).toEqual({ state: 'member', value: [{ id: A, name: `Party ${A.slice(-2)}`, roles: ['member', 'leader', 'council'] }] });
  });
  it('FAIL-SAFE multi-party rule: a player listed by TWO distinct parties is UNKNOWN (no party role granted or removed) — the game rule is not established', async () => {
    const A = ID(50), B = ID(51);
    const { game } = world({ users: { [P1]: {} }, parties: [party(A, [P1, P2], { leader: P1 }), party(B, [P1], { treasurer: P1 })] });
    const r = await game.playerProfile(P1, { countryId: COUNTRY }); expect(r.status).toBe('ok'); if (r.status !== 'ok') return;
    expect(r.data.parties).toEqual({ state: 'unknown' });
    const byIds = await game.playerProfile(P1, { partyIds: [A, B] }); expect(byIds.status === 'ok' && byIds.data.parties).toEqual({ state: 'unknown' });   // same rule for dedicated party servers
  });
  it('a DUPLICATED member id inside ONE party is still a single membership (not the two-party case)', async () => {
    const A = ID(50);
    const { game } = world({ users: { [P1]: {} }, parties: [party(A, [P1, P1, P2], { leader: P1 })] });
    const r = await game.playerProfile(P1, { countryId: COUNTRY }); expect(r.status === 'ok' && r.data.parties).toEqual({ state: 'member', value: [{ id: A, name: `Party ${A.slice(-2)}`, roles: ['member', 'leader'] }] });
  });
  it('not in any party of a COMPLETE index => not_member; index unreadable => unknown', async () => {
    expect((await world({ users: { [P3]: {} }, parties: [party(ID(50), [P1])] }).game.playerProfile(P3, { countryId: COUNTRY })).status === 'ok').toBe(true);
    const a = await world({ users: { [P3]: {} }, parties: [party(ID(50), [P1])] }).game.playerProfile(P3, { countryId: COUNTRY }); expect(a.status === 'ok' && a.data.parties).toEqual({ state: 'not_member' });
    const b = await world({ users: { [P3]: {} } }, { 'party.getManyPaginated': () => new Response('x', { status: 503 }) }).game.playerProfile(P3, { countryId: COUNTRY }); expect(b.status === 'ok' && b.data.parties).toEqual({ state: 'unknown' });
  });
  it('specific party ids (dedicated party server) are read with party.getById; an unreadable one => unknown', async () => {
    const A = ID(50); const { game } = world({ users: { [P1]: {} }, parties: [party(A, [P1], { leader: P1 })] });
    const r = await game.playerProfile(P1, { partyIds: [A] }); expect(r.status === 'ok' && r.data.parties).toEqual({ state: 'member', value: [{ id: A, name: `Party ${A.slice(-2)}`, roles: ['member', 'leader'] }] });
    const u = await game.playerProfile(P1, { partyIds: [ID(77)] }); expect(u.status === 'ok' && u.data.parties).toEqual({ state: 'unknown' });
  });
  it('unit: commander / member / none; missing commanders list or inconsistent data => UNKNOWN (never "not a commander")', async () => {
    const M = ID(60);
    const users = { [P1]: { mu: M }, [P2]: { mu: M }, [P3]: {} };
    const w = (units: any[]) => world({ users: { ...users, [P3]: { mu: undefined } }, units });
    const base = [unit(M, P3, [P1, P2], { roles: { commanders: [P1], managers: [] } })];
    const a = await w(base).game.playerProfile(P1, { unit: true }); expect(a.status === 'ok' && a.data.unit).toEqual({ state: 'member', value: { id: M, name: `Unit ${M.slice(-2)}`, role: 'commander' } });
    const b = await w(base).game.playerProfile(P2, { unit: true }); expect(b.status === 'ok' && b.data.unit).toMatchObject({ state: 'member', value: { role: 'member' } });
    const c = await w(base).game.playerProfile(P3, { unit: true }); expect(c.status === 'ok' && c.data.unit).toEqual({ state: 'not_member' });
    const d = await w([unit(M, P3, [P1], { roles: undefined })]).game.playerProfile(P1, { unit: true }); expect(d.status === 'ok' && d.data.unit).toEqual({ state: 'unknown' });
    const e = await w([unit(M, P3, [P2], { roles: { commanders: [P1], managers: [] } })]).game.playerProfile(P1, { unit: true }); expect(e.status === 'ok' && e.data.unit).toEqual({ state: 'unknown' });   // the unit does not list the player
    const f = await w([]).game.playerProfile(P1, { unit: true }); expect(f.status === 'ok' && f.data.unit).toEqual({ state: 'unknown' });                                                                     // unit 404
  });
  it('unit not requested => unknown (costs nothing, claims nothing)', async () => {
    const { game, s } = world({ users: { [P1]: { mu: ID(60) } } }); const r = await game.playerProfile(P1); expect(r.status === 'ok' && r.data.unit).toEqual({ state: 'unknown' }); expect(s.log.every((l) => l.procs[0] === 'user.getUserLite')).toBe(true);
  });
  it('skills (on request): the 20 real profiles convert to build input and classify; failures pass through as non-ok', async () => {
    const real = skills.map((r) => ({ _id: r.id, leveling: r.leveling, skills: r.skills }));
    for (const r of real.slice(0, 5)) { const m = mapUserSkills(r); if (m.status !== 'ok') throw new Error('map'); const input = buildInputOf(m.data); expect(input.totalSkillPoints).toBe(r.leveling.totalSkillPoints); expect(Object.keys(input.skills as object).sort()).toEqual(Object.keys(r.skills).sort()); }
    const { game } = world({ users: { [P1]: {}, [P2]: {} }, skills: { [P1]: { leveling: real[3]!.leveling, skills: real[3]!.skills } } });
    const ok1 = await game.playerProfile(P1, { skills: true }); expect(ok1.status === 'ok' && ok1.data.skillData?.status).toBe('ok');
    const nf = await game.playerProfile(P2, { skills: true }); expect(nf.status === 'ok' && nf.data.skillData).toEqual({ status: 'not_found' });
  });
  it('prestige travels with the skill data so the classifier can refuse it', async () => {
    const pr = skills[0]!; const m = mapUserSkills({ _id: pr.id, leveling: { ...pr.leveling, prestigeLevel: 1 }, skills: { ...pr.skills, attack: { ...pr.skills.attack, prestige: 1 } } }); if (m.status !== 'ok') throw new Error('map');
    const bi = buildInputOf(m.data); expect(bi.prestigeLevel).toBe(1); expect((bi.skills as any).attack.prestige).toBe(1);
  });
});

describe('country lists for identity roles', () => {
  it('countryParties: complete index with leaders; incomplete => non-ok', async () => {
    const { game } = world({ parties: [party(ID(50), [P1, P2], { leader: P1 }), party(ID(51), [P3])] }); const r = await game.countryParties(COUNTRY);
    expect(r.status === 'ok' && r.data.map((p) => [p.id, p.leaderId, p.members])).toEqual([[ID(50), P1, 2], [ID(51), null, 1]]);
    const bad = world({}, { 'party.getManyPaginated': () => ok({ items: [{ _id: ID(50), name: 'x' }] }) }); expect((await bad.game.countryParties(COUNTRY)).status).toBe('incomplete');
  });
  it('countryUnits: scans ALL units, keeps this country\'s (and country-less ones, so non-membership is never over-claimed)', async () => {
    const { game } = world({ unitsPages: [[unit(ID(60), P1, [P1]), unit(ID(61), P2, [P2], { country: ID(901) })], [unit(ID(62), P3, [P3], { country: undefined })]] });
    const r = await game.countryUnits(COUNTRY); expect(r.status === 'ok' && r.data.map((u) => [u.id, u.countryId, u.ownerId])).toEqual([[ID(60), COUNTRY, P1], [ID(62), null, P3]]);
  });
  it('a failing units page => non-ok (no ownership claims from a partial scan)', async () => {
    const { game } = world({}, { 'mu.getManyPaginated': (i) => (i.cursor ? new Response('x', { status: 503 }) : ok({ items: [unit(ID(60), P1, [P1])], nextCursor: 'v2.1' })) }); expect((await game.countryUnits(COUNTRY)).status).not.toBe('ok');
  });
});

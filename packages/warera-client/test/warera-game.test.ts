import { describe, expect, it } from 'vitest';
import type { GameData } from '@aon/sync';
import type { BotDeps } from '@aon/bot';
import type { WebGame } from '@aon/web';
import { WareraClient } from '../src/client.js';
import { WareraGame } from '../src/warera-game.js';
import { mapUserLite, mapUserSkills } from '../src/mappers.js';
import { ID, fakeClock, fixture, json, ok, server, trpcError } from './helpers.js';
import type { Handler } from './helpers.js';

const userLite = fixture('001').response.body as any;
const notFound = fixture('002').response.body;
const skills = json('skills_sample.json').items as any[];
const COUNTRY = ID(900); const OTHER_COUNTRY = ID(901);
const P1 = ID(1), P2 = ID(2);

interface W { users?: Record<string, any>; skills?: Record<string, any>; parties?: any[]; units?: any[] }
const party = (id: string, members: string[], over: Record<string, unknown> = {}) => ({ _id: id, name: `Party ${id.slice(-2)}`, country: COUNTRY, members, councilMembers: [], ...over });
const unit = (id: string, owner: string | undefined, members: string[], over: Record<string, unknown> = {}) => ({ _id: id, ...(owner ? { user: owner } : {}), name: `Unit ${id.slice(-2)}`, country: COUNTRY, members, roles: { commanders: [], managers: [] }, ...over });

function world(w: W, extra: Record<string, Handler> = {}) {
  const k = fakeClock();
  const s = server({
    'user.getUserLite': (i) => { const u = w.users?.[i.userId]; return u === undefined ? notFound : ok({ ...userLite.result.data, _id: i.userId, username: `U-${i.userId.slice(-3)}`, country: COUNTRY, ...u }); },
    'user.getUserSkills': (i) => { const sk = w.skills?.[i.userId]; return sk === undefined ? notFound : ok({ _id: i.userId, ...sk }); },
    'party.getManyPaginated': () => ok({ items: w.parties ?? [] }),
    'party.getById': (i) => { const p = (w.parties ?? []).find((x) => x._id === i.partyId); return p ? ok(p) : fixture('007').response.body; },
    'mu.getById': (i) => { const u = (w.units ?? []).find((x) => x._id === i.muId); return u ? ok(u) : fixture('008').response.body; },
    'mu.getManyPaginated': () => ok({ items: w.units ?? [] }),
    ...extra,
  });
  s.setClock(k.now);
  const client = new WareraClient({ baseUrl: 'https://api2.warera.io/trpc', fetchImpl: s.fn, now: k.now, sleep: k.sleep, random: () => 0.5, maxRetries: 0 });
  return { game: new WareraGame(client, { now: k.now } as never), s, k, client };
}

describe('conformance: WareraGame IS what the shared runtime asks of a game', () => {
  it('is assignable to GameData, BotDeps.game and WebGame (compile-time) and declares the guard flags', () => {
    const { game } = world({});
    const a: GameData = game; const b: BotDeps['game'] = game; const c: WebGame = game; void a; void b; void c;
    expect(game.damageNeverDecreases).toBe(true); expect(game.governmentCodesVerified).toBe(true);
  });
  it('offers the country list and country names the dashboard and bot ask for', () => {
    const { game } = world({});
    expect(typeof game.countryOptions).toBe('function'); expect(typeof game.countryName).toBe('function');
  });
});

describe('countries (raw fixture 029)', () => {
  const recorded = fixture('029').response.body as any;
  const list = recorded.result.data as Array<{ _id: string; name: string }>;
  const countries = () => world({}, { 'country.getAllCountries': () => recorded });

  it('countryOptions lists every recorded country as { id, name }', async () => {
    expect(await countries().game.countryOptions()).toEqual({ status: 'ok', data: list.map((c) => ({ id: c._id, name: c.name })) });
  });
  it('countryName returns the recorded name, sharing one request with the list', async () => {
    const { game, s } = countries(); const c = list[0]!;
    await game.countryOptions();
    expect(await game.countryName(c._id)).toBe(c.name);
    expect(s.log.length).toBe(1);
  });
  it('countryName is null for an id that is not in the list', async () => {
    expect(await countries().game.countryName(ID(999))).toBeNull();
  });
  it('an unreadable list is not an empty list: options stay non-ok and the name is null', async () => {
    const { game } = world({}, { 'country.getAllCountries': () => trpcError(500, 'INTERNAL_SERVER_ERROR', 'x') });
    expect((await game.countryOptions()).status).toBe('error');
    expect(await game.countryName(list[0]!._id)).toBeNull();
  });
});

describe('playerCard — only fields with a verified source, honest "unavailable" for the rest', () => {
  const liteOf = mapUserLite(userLite.result.data); const L = liteOf.status === 'ok' ? liteOf.data : (undefined as never);
  const sk = mapUserSkills({ _id: P1, ...skills[0] }); const SK = sk.status === 'ok' ? sk.data : (undefined as never);

  it('fills id/name/level/total damage/prestige/join date from the API and leaves everything unproven null (never 0)', async () => {
    const { game } = world({ users: { [P1]: { mu: undefined } }, skills: { [P1]: skills[0] } });
    const r = await game.playerCard(P1); expect(r.profile.status).toBe('ok'); expect(r.stats.status).toBe('ok');
    if (r.profile.status !== 'ok' || r.stats.status !== 'ok') return;
    const p = r.profile.data;
    expect(p).toMatchObject({ id: P1, username: `U-${P1.slice(-3)}`, countryId: COUNTRY, level: L.level, prestige: SK.prestigeLevel, joinedAt: L.createdAt });
    expect(p.damage).toEqual({ total: L.damagesCount, day: null, week: null, month: null });
    expect([p.xp, p.offices, p.avatarUrl, p.skills, p.serverTime]).toEqual([null, null, null, null, null]);
    expect(r.stats.data).toEqual({ damage: { all: L.damagesCount, day: null, week: null, month: null }, work: { all: null, day: null, week: null, month: null }, trade: { all: null, day: null, week: null, month: null }, companies: null });
  });

  it('unknown player => not_found for both parts; API failure => non-ok (never an invented card)', async () => {
    const { game } = world({});
    const a = await game.playerCard(ID(404)); expect([a.profile.status, a.stats.status]).toEqual(['not_found', 'not_found']);
    const b = await world({}, { 'user.getUserLite': () => trpcError(500, 'INTERNAL_SERVER_ERROR', 'x') }).game.playerCard(P1); expect(b.profile.status).not.toBe('ok'); expect(b.stats.status).not.toBe('ok');
  });

  it('skills unreadable => the card still renders, prestige null (not 0)', async () => {
    const { game } = world({ users: { [P1]: {} } });          // no skills for P1 => not_found
    const r = await game.playerCard(P1); expect(r.profile.status === 'ok' && r.profile.data.prestige).toBe(null);
  });

  it('party: exactly one party => member with the highest role (leader > treasurer > council > member); none => not_member', async () => {
    const A = ID(50), B = ID(51);
    const w = world({ users: { [P1]: {}, [P2]: {} }, skills: { [P1]: skills[0], [P2]: skills[0] }, parties: [party(A, [P1, P2], { leader: P1, councilMembers: [P1] }), party(B, [ID(9)])] });
    const one = await w.game.playerCard(P1); expect(one.profile.status === 'ok' && one.profile.data.party).toEqual({ state: 'member', value: { id: A, name: `Party ${A.slice(-2)}`, role: 'leader' } });
    const member = await w.game.playerCard(P2); expect(member.profile.status === 'ok' && member.profile.data.party).toEqual({ state: 'member', value: { id: A, name: `Party ${A.slice(-2)}`, role: 'member' } });
    const none = await world({ users: { [P1]: {} }, skills: { [P1]: skills[0] }, parties: [party(B, [ID(9)])] }).game.playerCard(P1); expect(none.profile.status === 'ok' && none.profile.data.party).toEqual({ state: 'not_member' });
  });

  it('party: listed by TWO parties => unknown (multi-party rule), card still renders', async () => {
    const A = ID(50), B = ID(51);
    const { game } = world({ users: { [P1]: {} }, skills: { [P1]: skills[0] }, parties: [party(A, [P1]), party(B, [P1])] });
    const r = await game.playerCard(P1); expect(r.profile.status === 'ok' && r.profile.data.party).toEqual({ state: 'unknown' });
  });

  it('unit: member / commander from the unit record; not in a unit => not_member', async () => {
    const U = ID(70);
    const w = world({ users: { [P1]: { mu: U }, [P2]: { mu: undefined } }, skills: { [P1]: skills[0], [P2]: skills[0] }, units: [unit(U, ID(9), [P1], { roles: { commanders: [P1], managers: [] } })] });
    const c = await w.game.playerCard(P1); expect(c.profile.status === 'ok' && c.profile.data.unit).toEqual({ state: 'member', value: { id: U, name: `Unit ${U.slice(-2)}`, role: 'commander' } });
    const n = await w.game.playerCard(P2); expect(n.profile.status === 'ok' && n.profile.data.unit).toEqual({ state: 'not_member' });
  });
});

describe('searchUnits / entityName / unitOwner', () => {
  const U1 = ID(71), U2 = ID(72), U3 = ID(73);
  const units = [unit(U1, ID(9), [], { name: 'Alpha Wolves' }), unit(U2, ID(8), [], { name: 'beta alpha squad', country: OTHER_COUNTRY }), unit(U3, ID(7), [], { name: 'Gamma' })];

  it('searchUnits: case-insensitive name search over ALL units; optional country filter; empty query lists; capped at 25', async () => {
    const { game } = world({ units });
    const all = await game.searchUnits('ALPHA'); expect(all.status === 'ok' && all.data.map((u) => u.id).sort()).toEqual([U1, U2].sort());
    const one = await game.searchUnits('alpha', OTHER_COUNTRY); expect(one.status === 'ok' && one.data.map((u) => u.id)).toEqual([U2]);
    const empty = await game.searchUnits('  '); expect(empty.status === 'ok' && empty.data).toHaveLength(3);
    const many = world({ units: Array.from({ length: 40 }, (_, i) => unit(ID(100 + i), ID(9), [], { name: `Squad ${i}` })) }).game;
    const cap = await many.searchUnits('squad'); expect(cap.status === 'ok' && cap.data).toHaveLength(25);
  });
  it('searchUnits: unit list unreadable => non-ok (never an empty "no results")', async () => {
    const { game } = world({}, { 'mu.getManyPaginated': () => new Response('x', { status: 503 }) });
    expect((await game.searchUnits('a')).status).not.toBe('ok');
  });

  it('entityName: party and unit names; invalid id => error without a request; unknown => not_found; nameless => incomplete', async () => {
    const A = ID(50);
    const w = world({ parties: [party(A, [])], units });
    const calls = () => w.s.log.length;
    expect(await w.game.entityName('party', A)).toEqual({ status: 'ok', data: `Party ${A.slice(-2)}` });
    expect(await w.game.entityName('unit', U1)).toEqual({ status: 'ok', data: 'Alpha Wolves' });
    const before = calls(); expect((await w.game.entityName('unit', 'not-an-id')).status).toBe('error'); expect(calls()).toBe(before);
    expect((await w.game.entityName('party', ID(60))).status).toBe('not_found');
    const nameless = world({ units: [unit(U1, ID(9), [], { name: undefined })] }); expect((await nameless.game.entityName('unit', U1)).status).toBe('incomplete');
  });

  it('unitOwner: owner id from the unit record even when the owner is not a member; record without owner => incomplete; bad id / unknown unit => non-ok', async () => {
    const OWNER = ID(9);
    const { game } = world({ units: [unit(U1, OWNER, []), unit(U3, undefined, [])] });
    expect(await game.unitOwner(U1)).toEqual({ status: 'ok', data: { ownerId: OWNER } });
    expect((await game.unitOwner(U3)).status).toBe('incomplete');           // a unit record WITHOUT an owner field proves nothing: never "no owner" 
    expect((await game.unitOwner('nope')).status).toBe('error');
    expect((await game.unitOwner(ID(500))).status).toBe('not_found');
  });
});

describe('http diagnostics', () => {
  it('http.stats maps the transport/cache/limiter counters and reports what it does not track as null', async () => {
    const { game } = world({ users: { [P1]: {} } });
    expect(game.http.stats).toEqual({ requestsSent: 0, cacheHits: 0, dedupHits: 0, rateLimited: 0, errors: 0, lastSuccessAt: null, blockedUntil: null });
    await game.client.getUserLite(P1); await game.client.getUserLite(P1);
    const s = game.http.stats; expect(s.requestsSent).toBeGreaterThanOrEqual(1); expect(s.cacheHits + s.dedupHits).toBeGreaterThanOrEqual(1); expect(s.lastSuccessAt).toBe(null); expect(s.errors).toBe(0);
    await game.client.getUserLite(ID(404)).catch(() => undefined);
    expect(game.http.stats.requestsSent).toBeGreaterThan(s.requestsSent - 1);
  });
  it('each read returns a fresh snapshot (the bot spreads it)', async () => {
    const { game } = world({}); const a = game.http.stats; const b = game.http.stats; expect(a).not.toBe(b);
  });
});

import { describe, expect, it } from 'vitest';
import { findCodeInCompanies, generateVerificationCode, hashVerificationCode } from '@aon/core';
import { WareraClient } from '../src/client.js';
import { WareraVerificationSource } from '../src/verification-source.js';
import { ID, fakeClock, fixture, ok, server, trpcError } from './helpers.js';
import type { Handler } from './helpers.js';

const userLite = fixture('001').response.body as any;
const notFound = fixture('002').response.body;
const PLAYER = ID(100); const OTHER = ID(200);

interface World { companies: Record<string, { user?: string; name: string } | 'gone' | 'error'>; owned: string[]; pages?: string[][]; names?: Record<string, string> }
function build(w: World, extra: Record<string, Handler> = {}, opts: ConstructorParameters<typeof WareraClient>[0] = {}) {
  const k = fakeClock(); const pages = w.pages ?? [w.owned];
  const s = server({
    'user.getUserLite': (i) => (i.userId === ID(404) ? notFound : { result: { data: { ...userLite.result.data, _id: i.userId, username: w.names?.[i.userId] ?? 'Player' } } }),
    'company.getCompanies': (i) => { const idx = i.cursor ? Number(String(i.cursor).split('.')[1]) : 0; const items = pages[idx] ?? []; return ok({ items, ...(idx + 1 < pages.length ? { nextCursor: `v2.${idx + 1}` } : {}) }); },
    'company.getById': (i) => { const c = w.companies[i.companyId]; if (!c || c === 'gone') return fixture('005').response.body; if (c === 'error') return trpcError(500, 'INTERNAL_SERVER_ERROR', 'boom'); const { user, name } = c; return ok({ _id: i.companyId, ...(user === undefined ? {} : { user }), name, region: ID(9) }); },
    ...extra,
  });
  s.setClock(k.now);
  const client = new WareraClient({ baseUrl: 'https://api2.warera.io/trpc', fetchImpl: s.fn, now: k.now, sleep: k.sleep, random: () => 0.5, maxRetries: 0, ...opts });
  return { src: new WareraVerificationSource(client), s, client, k };
}
const attempt = () => { const code = generateVerificationCode(() => 7); return { id: 'att-1', code, hash: hashVerificationCode('att-1', code) }; };
const proof = (a: ReturnType<typeof attempt>, r: any) => (r.status === 'ok' ? findCodeInCompanies(a.id, a.hash, r.data.companies) : null);

describe('playerCompanies: the proof of ownership (D1)', () => {
  it('code present in an OWNED company => found, with the company id', async () => {
    const a = attempt(); const c1 = ID(1); const { src } = build({ owned: [c1], companies: { [c1]: { user: PLAYER, name: `Steel ${a.code}` } } });
    const r = await src.playerCompanies(PLAYER); expect(proof(a, r)).toEqual({ found: true, companyId: c1, companyName: `Steel ${a.code}` });
  });
  it('code absent => ok list, not found (a legitimate answer that uses a check)', async () => {
    const a = attempt(); const { src } = build({ owned: [ID(1)], companies: { [ID(1)]: { user: PLAYER, name: 'Steel 01' } } });
    const r = await src.playerCompanies(PLAYER); expect(r.status).toBe('ok'); expect(proof(a, r)).toEqual({ found: false });
  });
  it('a player with no companies => ok, empty, code not found (not an error)', async () => {
    const { src } = build({ owned: [], companies: {} }); expect(await src.playerCompanies(PLAYER)).toEqual({ status: 'ok', data: { companies: [], pages: 1, ignoredForeignOwner: 0 } });
  });
  it('FOREIGN owner: a company listed for the player but owned by someone else proves nothing', async () => {
    const a = attempt(); const { src } = build({ owned: [ID(1), ID(2)], companies: { [ID(1)]: { user: OTHER, name: `Managed ${a.code}` }, [ID(2)]: { user: PLAYER, name: 'Mine' } } });
    const r = await src.playerCompanies(PLAYER); expect(proof(a, r)).toEqual({ found: false }); expect(r.status === 'ok' && r.data.ignoredForeignOwner).toBe(1);
  });
  it('company with MISSING owner field => incomplete (ownership cannot be proved by data)', async () => {
    const a = attempt(); const { src } = build({ owned: [ID(1)], companies: { [ID(1)]: { name: `X ${a.code}` } } });
    expect(await src.playerCompanies(PLAYER)).toEqual({ status: 'incomplete', missing: ['user'] });
  });
  it('company without a name, or with a malformed owner id => incomplete / error-shaped => never "code not found"', async () => {
    const { src } = build({ owned: [ID(1)], companies: {} }, { 'company.getById': () => ok({ _id: ID(1), user: 'not-an-id', name: 'x' }) });
    expect((await src.playerCompanies(PLAYER)).status).toBe('incomplete');
  });
  it('company DELETED (404 right after being listed) => incomplete, not "code not found" and not "player missing"', async () => {
    const a = attempt(); const { src } = build({ owned: [ID(1), ID(2)], companies: { [ID(1)]: 'gone', [ID(2)]: { user: PLAYER, name: 'Other' } } });
    const r = await src.playerCompanies(PLAYER); expect(r).toEqual({ status: 'incomplete', missing: ['company_vanished'] }); expect(proof(a, r)).toBeNull();
  });
  it('`null` company list => incomplete', async () => {
    const { src } = build({ owned: [], companies: {} }, { 'company.getCompanies': () => ok(null) }); expect((await src.playerCompanies(PLAYER)).status).toBe('incomplete');
  });
  it('list without `items` => incomplete; items containing a non-id => incomplete', async () => {
    expect((await build({ owned: [], companies: {} }, { 'company.getCompanies': () => ok({}) }).src.playerCompanies(PLAYER)).status).toBe('incomplete');
    expect((await build({ owned: [], companies: {} }, { 'company.getCompanies': () => ok({ items: ['x'] }) }).src.playerCompanies(PLAYER)).status).toBe('incomplete');
  });
  it('PAGE FAILURE mid-walk => never ok (no verdict from a partial list), no check can be consumed from it', async () => {
    const a = attempt(); const c = ID(1);
    const { src } = build({ owned: [], pages: [[ID(2)], [c]], companies: { [ID(2)]: { user: PLAYER, name: 'x' }, [c]: { user: PLAYER, name: `Hidden ${a.code}` } } },
      { 'company.getCompanies': (i) => (i.cursor ? new Response('down', { status: 503 }) : ok({ items: [ID(2)], nextCursor: 'v2.1' })) });
    const r = await src.playerCompanies(PLAYER); expect(r.status).not.toBe('ok'); expect(r.status).not.toBe('not_found'); expect(proof(a, r)).toBeNull();
  });
  it('MORE than one page / more than one batch: 25 companies over 3 pages, the code sits in the very last one', async () => {
    const a = attempt(); const ids = Array.from({ length: 25 }, (_, i) => ID(1000 + i)); const companies: World['companies'] = {};
    ids.forEach((id, i) => { companies[id] = { user: PLAYER, name: i === 24 ? `Last ${a.code}` : `Co ${i}` }; });
    const { src, s } = build({ owned: [], pages: [ids.slice(0, 10), ids.slice(10, 20), ids.slice(20)], companies }, {}, { pageSize: 10 });
    const r = await src.playerCompanies(PLAYER); expect(r.status === 'ok' && r.data.companies.length).toBe(25); expect(proof(a, r)).toMatchObject({ found: true, companyId: ids[24] });
    expect(s.log.filter((l) => l.procs[0] === 'company.getById').map((l) => l.procs.length)).toEqual([10, 10, 5]);   // batched, 3 requests for 25 companies
    expect(s.log.filter((l) => l.procs[0] === 'company.getCompanies').length).toBe(3);
  });
  it('STALE NAME: a rename is seen at once (no cached name is ever proof), in both directions', async () => {
    const a = attempt(); const w: World = { owned: [ID(1)], companies: { [ID(1)]: { user: PLAYER, name: 'Plain' } } }; const { src } = build(w);
    expect(proof(a, await src.playerCompanies(PLAYER))).toEqual({ found: false });
    w.companies[ID(1)] = { user: PLAYER, name: `Renamed ${a.code}` };                       // the member renames the company (free in WarEra)
    expect(proof(a, await src.playerCompanies(PLAYER))).toMatchObject({ found: true });
    w.companies[ID(1)] = { user: PLAYER, name: 'Renamed back' };                            // ... and removes the code again
    expect(proof(a, await src.playerCompanies(PLAYER))).toEqual({ found: false });
  });
  it('ownership change is seen at once: the company is sold to another player after the proof', async () => {
    const a = attempt(); const w: World = { owned: [ID(1)], companies: { [ID(1)]: { user: PLAYER, name: `X ${a.code}` } } }; const { src } = build(w);
    expect(proof(a, await src.playerCompanies(PLAYER))).toMatchObject({ found: true });
    w.companies[ID(1)] = { user: OTHER, name: `X ${a.code}` }; expect(proof(a, await src.playerCompanies(PLAYER))).toEqual({ found: false });
  });
  it('PLAYER missing (404) => not_found (the bot says the account is gone); never confused with an empty list', async () => {
    const { src } = build({ owned: [], companies: {} }); expect(await src.playerCompanies(ID(404))).toEqual({ status: 'not_found' });
  });
  it('API DOWN (network error / 5xx) => error, never ok / not_found', async () => {
    const down = (async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch; const k = fakeClock();
    const src = new WareraVerificationSource(new WareraClient({ fetchImpl: down, now: k.now, sleep: k.sleep, maxRetries: 1, random: () => 0.5 }));
    expect((await src.playerCompanies(PLAYER)).status).toBe('error');
    const b = build({ owned: [], companies: {} }, { 'user.getUserLite': () => new Response('x', { status: 503 }) }); expect((await b.src.playerCompanies(PLAYER)).status).toBe('error');
  });
  it('a company read failing with a server error => error (a single unreadable company could be the one with the code)', async () => {
    const { src } = build({ owned: [ID(1), ID(2)], companies: { [ID(1)]: 'error', [ID(2)]: { user: PLAYER, name: 'ok' } } }); expect((await src.playerCompanies(PLAYER)).status).toBe('error');
  });
  it('rate limited => rate_limited (not a verdict)', async () => {
    const { src } = build({ owned: [], companies: {} }, { 'user.getUserLite': () => new Response('', { status: 429, headers: { 'retry-after': '300' } }) }); expect((await src.playerCompanies(PLAYER)).status).toBe('rate_limited');
  });
  it('malformed player id is rejected without a request', async () => {
    const { src, s } = build({ owned: [], companies: {} }); expect((await src.playerCompanies('nope')).status).toBe('error'); expect(s.log.length).toBe(0);
  });
  it('the code hash is bound to the attempt: the same company name does not verify another attempt', async () => {
    const a = attempt(); const { src } = build({ owned: [ID(1)], companies: { [ID(1)]: { user: PLAYER, name: `Steel ${a.code}` } } });
    const r: any = await src.playerCompanies(PLAYER); expect(findCodeInCompanies('att-2', a.hash, r.data.companies)).toEqual({ found: false });
  });
});

describe('playerByName', () => {
  const names: Record<string, string> = { [ID(1)]: 'GuiltyCarrot', [ID(2)]: 'GuiltyCarrot2', [ID(3)]: 'Guilty', [ID(4)]: 'guiltycarrot' };
  const mk = (ids: string[], extra: Record<string, Handler> = {}) => build({ owned: [], companies: {}, names }, { 'search.searchUsers': () => ok(ids), ...extra });
  it('exact username among the prefix hits => that player (case-insensitive when unambiguous)', async () => {
    expect(await mk([ID(1), ID(2)]).src.playerByName('GuiltyCarrot')).toEqual({ status: 'ok', data: { id: ID(1), username: 'GuiltyCarrot' } });
    expect(await mk([ID(2), ID(3)]).src.playerByName('guilty')).toEqual({ status: 'ok', data: { id: ID(3), username: 'Guilty' } });
  });
  it('two accounts differing only by case: the exact-case one wins; otherwise ambiguous => incomplete', async () => {
    expect(await mk([ID(1), ID(4)]).src.playerByName('guiltycarrot')).toEqual({ status: 'ok', data: { id: ID(4), username: 'guiltycarrot' } });
    expect((await mk([ID(1), ID(4)]).src.playerByName('GUILTYCARROT')).status).toBe('incomplete');
  });
  it('no search hits => not_found; hits but none exact (fewer than 5) => not_found', async () => {
    expect(await mk([]).src.playerByName('Nobody')).toEqual({ status: 'not_found' }); expect(await mk([ID(2), ID(3)]).src.playerByName('Gui')).toEqual({ status: 'not_found' });
  });
  it('SATURATED search (5 hits, none exact) cannot prove absence => incomplete, never not_found', async () => {
    const five = [ID(11), ID(12), ID(13), ID(14), ID(15)]; const r = await build({ owned: [], companies: {}, names: Object.fromEntries(five.map((x, i) => [x, `Gui${i}`])) }, { 'search.searchUsers': () => ok(five) }).src.playerByName('Gui');
    expect(r.status).toBe('incomplete');
  });
  it('a candidate that cannot be read while no exact match was found => not proven absent (error/incomplete, not not_found)', async () => {
    const r = await mk([ID(2), ID(3)], { 'user.getUserLite': (i) => (i.userId === ID(3) ? trpcError(500, 'INTERNAL_SERVER_ERROR', 'boom') : { result: { data: { ...userLite.result.data, _id: i.userId, username: 'GuiltyCarrot2' } } }) }).src.playerByName('Guilty');
    expect(r.status).toBe('error');
  });
  it('a pasted player id is looked up directly', async () => {
    const { src, s } = mk([]); expect(await src.playerByName(ID(1))).toEqual({ status: 'ok', data: { id: ID(1), username: 'GuiltyCarrot' } }); expect(s.log.every((l) => l.procs[0] === 'user.getUserLite')).toBe(true);
    expect(await mk([]).src.playerByName(ID(404))).toEqual({ status: 'not_found' });
  });
  it('length limits are enforced locally (no request); search failures are not verdicts', async () => {
    const { src, s } = mk([]); expect((await src.playerByName('')).status).toBe('error'); expect((await src.playerByName('x'.repeat(41))).status).toBe('error'); expect(s.log.length).toBe(0);
    expect((await mk([], { 'search.searchUsers': () => new Response('x', { status: 503 }) }).src.playerByName('Bob')).status).toBe('error');
    expect((await mk([], { 'search.searchUsers': () => ok({ a: 1 }) }).src.playerByName('Bob')).status).toBe('incomplete');
  });
});

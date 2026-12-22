import { describe, expect, it } from 'vitest';
import { WareraClient, DEFAULT_BASE_URL } from '../src/client.js';
import { body, fakeClock, fixture, json, ok, trpcError } from './helpers.js';

type Handler = (input: any, proc: string) => unknown | Response;
/** A tiny tRPC server: routes single and batch GETs to per-procedure handlers returning envelopes. */
function server(handlers: Record<string, Handler>) {
  const log: Array<{ procs: string[]; inputs: any[]; at: number }> = []; let now = () => 0;
  const fn = (async (input: string | URL | Request) => {
    const u = new URL(String(input)); const procs = decodeURIComponent(u.pathname.replace(/^\/trpc\//, '')).split(','); const raw = JSON.parse(u.searchParams.get('input') ?? '{}');
    const isBatch = u.searchParams.get('batch') === '1'; const inputs = isBatch ? procs.map((_, i) => raw[String(i)]) : [raw];
    log.push({ procs, inputs, at: now() });
    const run = (p: string, i: any) => { const h = handlers[p]; if (!h) return trpcError(404, 'NOT_FOUND', `No procedure found on path "${p}"`, p); return h(i, p); };
    if (!isBatch) { const r = run(procs[0] as string, inputs[0]); return r instanceof Response ? r : body(r, (r as any)?.error ? (r as any).error.data.httpStatus : 200); }
    const items = procs.map((p, i) => run(p, inputs[i]));
    return body(items, items.some((x: any) => x?.error) ? 207 : 200);
  }) as typeof fetch;
  return { fn, log, setClock: (n: () => number) => { now = n; } };
}
const user1 = fixture('001').response.body as any;
const ID = (n: number) => n.toString(16).padStart(24, '0');
const liteHandler: Handler = (i) => (i.userId === ID(404) ? fixture('002').response.body : i.userId === ID(500) ? trpcError(500, 'INTERNAL_SERVER_ERROR', 'boom') : { result: { data: { ...user1.result.data, _id: i.userId } } });

function client(handlers: Record<string, Handler>, extra: ConstructorParameters<typeof WareraClient>[0] = {}) {
  const k = fakeClock(); const s = server(handlers); s.setClock(k.now);
  const c = new WareraClient({ baseUrl: 'https://api2.warera.io/trpc', fetchImpl: s.fn, now: k.now, sleep: k.sleep, random: () => 0.5, ...extra });
  return { c, s, k };
}

describe('WareraClient: single calls, cache, validation', () => {
  it('default base URL is the real API', () => { expect(DEFAULT_BASE_URL).toBe('https://api2.warera.io/trpc'); });
  it('getUserLite maps the real fixture; the second call is served from cache; fresh refetches', async () => {
    const { c, s } = client({ 'user.getUserLite': () => user1 });
    const a = await c.getUserLite('6a5c1e58e6be3b582b0baf3e'); expect(a.status).toBe('ok'); await c.getUserLite('6a5c1e58e6be3b582b0baf3e'); expect(s.log.length).toBe(1);
    await c.getUserLite('6a5c1e58e6be3b582b0baf3e', { fresh: true }); expect(s.log.length).toBe(2);
  });
  it('malformed ids are rejected locally: zero requests (the API answers 400/500 for them)', async () => {
    const { c, s } = client({});
    for (const bad of ['', 'not-an-id', '6A5C1E58E6BE3B582B0BAF3E', ID(1) + 'x', '<script>']) {
      expect((await c.getUserLite(bad)).status).toBe('error'); expect((await c.getCompany(bad)).status).toBe('error'); expect((await c.getGovernment(bad)).status).toBe('error');
      expect((await c.listCitizens(bad)).complete).toBe(false);
    }
    expect(s.log.length).toBe(0);
  });
  it('not_found is cached briefly; errors are not', async () => {
    let n = 0; const { c, s } = client({ 'user.getUserLite': () => (++n === 1 ? trpcError(500, 'INTERNAL_SERVER_ERROR', 'boom') : fixture('002').response.body) });
    expect((await c.getUserLite(ID(1))).status).toBe('error'); expect((await c.getUserLite(ID(1))).status).toBe('not_found'); expect((await c.getUserLite(ID(1))).status).toBe('not_found'); expect(s.log.length).toBe(2);
  });
  it('null data (e.g. manager-style null) is an error for entity lookups, never a "not found"', async () => {
    const { c } = client({ 'company.getById': () => ok(null) }); expect((await c.getCompany(ID(5))).status).toBe('error');
  });
  it('concurrent identical lookups share one request', async () => {
    const { c, s } = client({ 'user.getUserLite': () => user1 }); await Promise.all([c.getUserLite(ID(1)), c.getUserLite(ID(1)), c.getUserLite(ID(1))]); expect(s.log.length).toBe(1);
  });
  it('a mapper failure (incomplete body) surfaces as incomplete, not ok', async () => {
    const { c } = client({ 'company.getById': () => ok({ _id: ID(1) }) }); expect(await c.getCompany(ID(1))).toEqual({ status: 'incomplete', missing: ['user', 'name'] });
  });
  it('searchUsers validates the text and maps the real result', async () => {
    const { c, s } = client({ 'search.searchUsers': () => fixture('028').response.body });
    expect((await c.searchUsers('   ')).status).toBe('error'); expect((await c.searchUsers('x'.repeat(101))).status).toBe('error'); expect(s.log.length).toBe(0);
    const r = await c.searchUsers('Gui'); expect(r.status === 'ok' && r.data.length).toBe(5); expect(s.log[0]?.inputs[0]).toEqual({ searchText: 'Gui' });
  });
  it('government for a real country maps; a 404 is not_found', async () => {
    const g = json('government_sample.json').egypt.government;
    const { c } = client({ 'government.getByCountryId': (i) => (i.countryId === g.country ? ok(g) : fixture('010').response.body) });
    expect((await c.getGovernment(g.country)).status).toBe('ok'); expect((await c.getGovernment(ID(9))).status).toBe('not_found');
  });
});

describe('WareraClient: batching with partial failures', () => {
  it('25 ids -> 3 requests (10+10+5), each id mapped individually', async () => {
    const { c, s } = client({ 'user.getUserLite': liteHandler }); const ids = Array.from({ length: 25 }, (_, i) => ID(i + 1));
    const m = await c.getUsersLite(ids); expect(s.log.map((l) => l.procs.length)).toEqual([10, 10, 5]); expect(ids.every((id) => m.get(id)?.status === 'ok')).toBe(true);
  });
  it('mixed batch: ok / not_found / server error / bad id are separated; only failures are retried next time', async () => {
    const { c, s } = client({ 'user.getUserLite': liteHandler }); const ids = [ID(1), ID(404), ID(500), 'bad-id', ID(2)];
    const m = await c.getUsersLite(ids);
    expect([...ids.map((i) => m.get(i)?.status)]).toEqual(['ok', 'not_found', 'error', 'error', 'ok']); expect(s.log.length).toBe(1); expect(s.log[0]?.procs.length).toBe(4);
    await c.getUsersLite(ids); expect(s.log.length).toBe(2); expect(s.log[1]?.procs.length).toBe(1); // only the server-error id is asked again
  });
  it('duplicates and already-cached ids are not re-requested', async () => {
    const { c, s } = client({ 'user.getUserLite': liteHandler }); await c.getUserLite(ID(1));
    await c.getUsersLite([ID(1), ID(2), ID(2), ID(3)]); expect(s.log[1]?.inputs.map((x) => x.userId)).toEqual([ID(2), ID(3)]);
  });
  it('a failed batch (HTTP 503 after retries) yields errors for every id and never throws', async () => {
    const { c } = client({ 'user.getUserLite': () => new Response('down', { status: 503 }) }, { maxRetries: 1 });
    const m = await c.getUsersLite([ID(1), ID(2)]); expect([...m.values()].map((x) => x.status)).toEqual(['error', 'error']);
  });
  it('batch size can be lowered but never above the verified 10', async () => {
    const a = client({ 'user.getUserLite': liteHandler }, { maxBatchSize: 3 }); await a.c.getUsersLite(Array.from({ length: 7 }, (_, i) => ID(i + 1))); expect(a.s.log.map((l) => l.procs.length)).toEqual([3, 3, 1]);
    const b = client({ 'user.getUserLite': liteHandler }, { maxBatchSize: 500 }); await b.c.getUsersLite(Array.from({ length: 12 }, (_, i) => ID(i + 1))); expect(b.s.log.map((l) => l.procs.length)).toEqual([10, 2]);
  });
  it('companies are batched too (company.getById)', async () => {
    const { c, s } = client({ 'company.getById': (i) => ok({ _id: i.companyId, user: ID(77), name: `Co ${i.companyId.slice(-2)}` }) });
    const m = await c.getCompanies([ID(1), ID(2), ID(3)]); expect(s.log.length).toBe(1); expect(m.get(ID(2))).toEqual({ status: 'ok', data: expect.objectContaining({ ownerId: ID(77) }) });
  });
});

describe('WareraClient: listings are complete only when every page was read', () => {
  const cursorPages = (kind: 'ok' | 'fail' | 'limit') => {
    const pages = [{ items: Array.from({ length: 3 }, (_, i) => ({ _id: ID(i + 1), createdAt: '2026-01-01T00:00:00Z' })), nextCursor: 'v2.A' }, { items: [{ _id: ID(4), createdAt: '2026-01-01T00:00:00Z' }] }];
    return (input: any) => { if (!input.cursor) return ok(pages[0]); if (kind === 'fail') return new Response('x', { status: 503 }); if (kind === 'limit') return new Response('', { status: 429, headers: { 'retry-after': '300' } }); return ok(pages[1]); };
  };
  it('two pages -> complete, all items, cursor passed on page 2', async () => {
    const { c, s } = client({ 'user.getUsersByCountry': cursorPages('ok') }); const r = await c.listCitizens(ID(9));
    expect(r.complete).toBe(true); expect(r.items.map((x) => x.id)).toEqual([ID(1), ID(2), ID(3), ID(4)]); expect(s.log[1]?.inputs[0]).toEqual({ countryId: ID(9), limit: 100, cursor: 'v2.A' });
  });
  it('page 2 fails -> NOT complete; partial items are exposed separately; result carries the error', async () => {
    const { c } = client({ 'user.getUsersByCountry': cursorPages('fail') }, { maxRetries: 0 }); const r = await c.listCitizens(ID(9));
    expect(r.complete).toBe(false); expect(r.result.status).toBe('error'); expect(r.items.length).toBe(3);
  });
  it('page 2 rate-limited -> result is rate_limited, still not complete', async () => {
    const { c } = client({ 'user.getUsersByCountry': cursorPages('limit') }); const r = await c.listCitizens(ID(9)); expect(r.result.status).toBe('rate_limited'); expect(r.complete).toBe(false);
  });
  it('company ids use perPage (not limit); unknown user => complete empty list', async () => {
    const { c, s } = client({ 'company.getCompanies': () => fixture('011').response.body });
    const r = await c.listUserCompanyIds(ID(404)); expect(r.complete).toBe(true); expect(r.items).toEqual([]); expect(s.log[0]?.inputs[0]).toEqual({ userId: ID(404), perPage: 100 });
  });
  it('real company list fixture (10 ids, no cursor) is complete', async () => {
    const { c } = client({ 'company.getCompanies': () => fixture('021').response.body }); const r = await c.listUserCompanyIds('6a5c1e58e6be3b582b0baf3e'); expect(r.complete && r.items.length).toBe(10);
  });
  it('parties / units use limit; units take NO country filter', async () => {
    const { c, s } = client({ 'party.getManyPaginated': () => fixture('025').response.body, 'mu.getManyPaginated': () => ok({ items: [] }) });
    const p = await c.listParties('6813b6d546e731854c7ac845'); expect(p.complete && p.items.length).toBe(23); await c.listMilitaryUnits();
    expect(s.log[0]?.inputs[0]).toEqual({ countryId: '6813b6d546e731854c7ac845', limit: 100 }); expect(s.log[1]?.inputs[0]).toEqual({ limit: 100 });
  });
  it('one corrupt party document makes the listing incomplete, not shorter', async () => {
    const d = JSON.parse(JSON.stringify(fixture('025').response.body)); delete d.result.data.items[0].members;
    const { c } = client({ 'party.getManyPaginated': () => d }); const r = await c.listParties(ID(9)); expect(r.complete).toBe(false); expect(r.result.status).toBe('incomplete');
  });
  it('maxPages guard turns a runaway cursor chain into incomplete', async () => {
    let n = 0; const { c } = client({ 'user.getUsersByCountry': () => ok({ items: [{ _id: ID(++n), createdAt: 'x' }], nextCursor: `v2.${n}` }) }, { maxPages: 4 });
    const r = await c.listCitizens(ID(9)); expect(r.complete).toBe(false); expect(r.pages).toBe(4);
  });
});

describe('WareraClient: shared budget and 429 behaviour', () => {
  it('100 distinct lookups never exceed 80 requests in any rolling minute', async () => {
    const { c, s, k } = client({ 'user.getUserLite': liteHandler }); s.setClock(k.now);
    for (let i = 1; i <= 100; i++) await c.getUserLite(ID(i));
    const ts = s.log.map((l) => l.at); expect(ts.length).toBe(100);
    for (const t0 of ts) expect(ts.filter((t) => t >= t0 && t < t0 + 60_000).length).toBeLessThanOrEqual(80);
  });
  it('a batch of 10 costs one unit of the budget', async () => {
    const { c, k } = client({ 'user.getUserLite': liteHandler }); await c.getUsersLite(Array.from({ length: 10 }, (_, i) => ID(i + 1))); expect(c.limiter.stats.sent).toBe(1); expect(k.c.sleeps).toEqual([]);
  });
  it('after a long 429 the whole client reports rate_limited without any network, then recovers when the block passes', async () => {
    let limited = true; const { c, s, k } = client({ 'user.getUserLite': () => (limited ? new Response('', { status: 429, headers: { 'retry-after': '120' } }) : user1) });
    expect((await c.getUserLite(ID(1))).status).toBe('rate_limited'); const sent = s.log.length;
    for (let i = 2; i < 6; i++) expect((await c.getUserLite(ID(i))).status).toBe('rate_limited'); expect(s.log.length).toBe(sent);
    limited = false; k.c.t += 121_000; expect((await c.getUserLite(ID(1))).status).toBe('ok');
  });
  it('rate_limited results are never cached', async () => {
    let limited = true; const { c, k } = client({ 'user.getUserLite': () => (limited ? new Response('', { status: 429, headers: { 'retry-after': '120' } }) : user1) });
    await c.getUserLite(ID(1)); limited = false; k.c.t += 121_000; expect((await c.getUserLite(ID(1))).status).toBe('ok');
  });
  it('stats expose limiter / transport / cache counters', async () => {
    const { c } = client({ 'user.getUserLite': () => user1 }); await c.getUserLite(ID(1)); await c.getUserLite(ID(1)); const st = c.stats();
    expect(st.transport.requests).toBe(1); expect(st.cache.hits).toBe(1); expect(st.limiter.sent).toBe(1);
  });
});

describe('WareraClient: country list (raw fixture 029)', () => {
  const recorded = fixture('029').response.body as any;

  it('maps every recorded country to _id, name and code with one request', async () => {
    const { c, s } = client({ 'country.getAllCountries': () => recorded });
    const r = await c.getAllCountries();
    const expected = recorded.result.data.map((x: any) => ({ id: x._id, name: x.name, code: x.code }));
    expect(expected.length).toBe(181);
    expect(r).toEqual({ status: 'ok', data: expected });
    await c.getAllCountries();
    expect(s.log.length).toBe(1);
    expect(s.log[0]).toMatchObject({ procs: ['country.getAllCountries'], inputs: [{}] });
  });

  it('an API failure is an error, never an empty list', async () => {
    const { c } = client({ 'country.getAllCountries': () => trpcError(500, 'INTERNAL_SERVER_ERROR', 'boom') });
    expect((await c.getAllCountries()).status).toBe('error');
  });
});

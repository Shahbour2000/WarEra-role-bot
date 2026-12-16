import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/limiter.js';
import { WareraTransport, parseRetryAfterMs } from '../src/transport.js';
import { body, fakeClock, fixture, ok, replay, scriptedFetch, trpcError } from './helpers.js';

function make(script: Parameters<typeof scriptedFetch>[0], extra: Partial<ConstructorParameters<typeof WareraTransport>[0]> = {}, repeat = false) {
  const k = fakeClock(); const f = scriptedFetch(script, repeat);
  const limiter = new RateLimiter({ now: k.now, sleep: k.sleep });
  const t = new WareraTransport({ baseUrl: 'https://api2.warera.io/trpc', limiter, fetchImpl: f.fn, sleep: k.sleep, random: () => 0.5, backoffBaseMs: 100, ...extra });
  return { t, f, k, limiter };
}

describe('transport: URL formats (verified against fixture request paths)', () => {
  it('single call URL equals the captured request path', () => {
    const { t } = make([]);
    const fx = fixture('001');
    expect(t.singleUrl('user.getUserLite', fx.request.input)).toBe(`https://api2.warera.io/trpc${fx.request.path}`);
    const c = fixture('021'); expect(t.singleUrl('company.getCompanies', c.request.input)).toBe(`https://api2.warera.io/trpc${c.request.path}`);
  });
  it('batch URL: comma-joined procedures, batch=1, input keyed by index', () => {
    const { t } = make([]);
    const u = t.batchUrl([{ proc: 'user.getUserLite', input: { userId: 'a'.repeat(24) } }, { proc: 'user.getUserLite', input: { userId: 'b'.repeat(24) } }]);
    expect(u.startsWith('https://api2.warera.io/trpc/user.getUserLite,user.getUserLite?batch=1&input=')).toBe(true);
    expect(JSON.parse(decodeURIComponent(u.split('input=')[1] as string))).toEqual({ '0': { userId: 'a'.repeat(24) }, '1': { userId: 'b'.repeat(24) } });
  });
});

describe('transport: single responses (real fixtures)', () => {
  it('200 -> ok with the data', async () => {
    const { t } = make([replay(fixture('001'))]);
    const r = await t.call('user.getUserLite', fixture('001').request.input);
    expect(r.status).toBe('ok'); if (r.status === 'ok') expect((r.data as any).username).toBe('GuiltyCarrot');
  });
  it.each(['002', '003', '004', '005', '007', '008', '009', '010'])('fixture %s: 404 NOT_FOUND -> not_found', async (n) => {
    const { t } = make([replay(fixture(n))]);
    expect((await t.call('p.q', {})).status).toBe('not_found');
  });
  it('unknown PROCEDURE is 404 too (fixture 017) but must be an ERROR, never not_found', async () => {
    const { t } = make([replay(fixture('017'))]); const r = await t.call('zzz.notARealProcedure', { a: 1 });
    expect(r.status).toBe('error');
  });
  it('400 validation (fixture 012) -> error, not retried', async () => {
    const { t, f } = make([replay(fixture('012'))]); expect((await t.call('user.getUserLite', {})).status).toBe('error'); expect(f.calls.length).toBe(1);
  });
  it.each(['013', '014', '015', '016'])('500 Cast-to-ObjectId (fixture %s) -> error, deterministic so NOT retried', async (n) => {
    const { t, f } = make([replay(fixture(n))]); const r = await t.call('x.y', {});
    expect(r.status).toBe('error'); expect(f.calls.length).toBe(1);
  });
  it('200 with data:null (fixture 006) is ok(null): the mapper layer decides, transport never invents not_found', async () => {
    const { t } = make([replay(fixture('006'))]); expect(await t.call('manager.getByCompanyId', {})).toEqual({ status: 'ok', data: null });
  });
  it('unknown user company list (fixture 011) is ok with empty items, NOT not_found', async () => {
    const { t } = make([replay(fixture('011'))]); expect(await t.call('company.getCompanies', {})).toEqual({ status: 'ok', data: { items: [] } });
  });
  it('unparseable body, empty body, wrong envelope -> error', async () => {
    for (const res of [new Response('<html>cf</html>', { status: 200 }), new Response('', { status: 200 }), body({ hello: 1 }), body([1, 2]), body({ result: {} })]) {
      const { t } = make([res]); expect((await t.call('x.y', {})).status).toBe('error');
    }
  });
  it('non-2xx without a tRPC error body is an error, even if it says 404', async () => {
    const { t } = make([new Response('not here', { status: 404 })]); expect((await t.call('x.y', {})).status).toBe('error');
  });
});

describe('transport: failures, retries, timeouts', () => {
  it('502 is retried with backoff and then succeeds', async () => {
    const { t, f, k } = make([new Response('bad gateway', { status: 502 }), body(ok({ a: 1 }))]);
    expect(await t.call('x.y', {})).toEqual({ status: 'ok', data: { a: 1 } }); expect(f.calls.length).toBe(2); expect(k.c.sleeps.length).toBe(1);
  });
  it('persistent 503 gives an error after maxRetries+1 attempts (never throws)', async () => {
    const { t, f } = make([new Response('x', { status: 503 })], { maxRetries: 2 }, true);
    expect((await t.call('x.y', {})).status).toBe('error'); expect(f.calls.length).toBe(3);
  });
  it('network error is retried, then reported as error', async () => {
    const { t, f } = make([new Error('ECONNRESET')], { maxRetries: 1 }, true);
    const r = await t.call('x.y', {}); expect(r.status).toBe('error'); if (r.status === 'error') expect(r.message).toMatch(/network/); expect(f.calls.length).toBe(2);
  });
  it('timeout aborts the request and reports a timeout error', async () => {
    const hang = ((_u: string, init?: RequestInit) => new Promise((_res, rej) => { init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))); })) as unknown as typeof fetch;
    const k = fakeClock(); const t = new WareraTransport({ baseUrl: 'https://x/trpc', limiter: new RateLimiter({ now: k.now, sleep: k.sleep }), fetchImpl: hang, timeoutMs: 20, maxRetries: 0 });
    const r = await t.call('x.y', {}); expect(r).toEqual({ status: 'error', message: 'timeout' });
  });
  it('transient 500 WITHOUT a tRPC body is retried (unlike a deterministic API 500)', async () => {
    const { t, f } = make([new Response('boom', { status: 500 }), body(ok(1))]); expect((await t.call('x.y', {})).status).toBe('ok'); expect(f.calls.length).toBe(2);
  });
});

describe('transport: HTTP 429 (Retry-After format is UNVERIFIED, handled defensively)', () => {
  it('short Retry-After: waits, retries once, succeeds; other callers were blocked meanwhile', async () => {
    const { t, f, k } = make([new Response('', { status: 429, headers: { 'retry-after': '2' } }), body(ok('fine'))]);
    expect(await t.call('x.y', {})).toEqual({ status: 'ok', data: 'fine' }); expect(f.calls.length).toBe(2); expect(k.c.sleeps).toContain(2000);
  });
  it('long Retry-After: returns rate_limited with the wait, does not retry inside the call', async () => {
    const { t, f } = make([new Response('', { status: 429, headers: { 'retry-after': '120' } })]);
    expect(await t.call('x.y', {})).toEqual({ status: 'rate_limited', retryAfterMs: 120_000 }); expect(f.calls.length).toBe(1);
  });
  it('after a long 429 the limiter refuses further calls without touching the network', async () => {
    const { t, f } = make([new Response('', { status: 429, headers: { 'retry-after': '120' } }), body(ok(1))]);
    await t.call('x.y', {}); const second = await t.call('x.y', {});
    expect(second.status).toBe('rate_limited'); expect(f.calls.length).toBe(1);
  });
  it('429 with no headers at all falls back to 60 s (never zero)', async () => {
    const { t } = make([new Response('', { status: 429 })]); const r = await t.call('x.y', {});
    expect(r).toEqual({ status: 'rate_limited', retryAfterMs: 60_000 });
  });
  it('a 429 is never reported as not_found/ok (cannot cause removals downstream)', async () => {
    const { t } = make([new Response(JSON.stringify(trpcError(404, 'NOT_FOUND', 'x')), { status: 429 })]);
    expect((await t.call('x.y', {})).status).toBe('rate_limited');
  });
  it('parseRetryAfterMs: seconds, http-date, reset fallback, garbage, cap', () => {
    expect(parseRetryAfterMs('3', null)).toBe(3000);
    expect(parseRetryAfterMs(new Date(10_000 + 5000).toUTCString(), null, () => Date.parse(new Date(10_000).toUTCString()))).toBeGreaterThanOrEqual(4000);
    expect(parseRetryAfterMs(null, '7')).toBe(7000);
    expect(parseRetryAfterMs('soon', 'later')).toBe(60_000);
    expect(parseRetryAfterMs('99999999', null)).toBe(3_600_000);
  });
  it('server ratelimit headers on normal responses throttle us before a 429 ever happens', async () => {
    const low = body(ok(1), 200, { 'ratelimit-remaining': '1', 'ratelimit-reset': '30' });
    const { t, k } = make([low, body(ok(2))]); await t.call('x.y', {}); await t.call('x.y', {});
    expect(k.c.sleeps).toContain(30_000);
  });
});

describe('transport: batch (5 and 10 procedures = 1 unit; mixed results come back as 207 with one envelope per item)', () => {
  const okItem = fixture('001').response.body; const nf = fixture('002').response.body; const bad = fixture('012').response.body;
  it('maps ok / not_found / 400 per item, in order, from real envelopes (207)', async () => {
    const { t, f } = make([body([okItem, nf, bad], 207)]);
    const r = await t.batch([{ proc: 'user.getUserLite', input: {} }, { proc: 'user.getUserLite', input: {} }, { proc: 'user.getUserLite', input: {} }]);
    expect(r.map((x) => x.status)).toEqual(['ok', 'not_found', 'error']); expect(f.calls.length).toBe(1);
  });
  it('a batch of 10 is one HTTP request', async () => {
    const { t, f } = make([body(Array.from({ length: 10 }, () => okItem))]);
    const r = await t.batch(Array.from({ length: 10 }, () => ({ proc: 'user.getUserLite', input: {} })));
    expect(r.every((x) => x.status === 'ok')).toBe(true); expect(f.calls.length).toBe(1);
  });
  it('length mismatch -> every item an error (never silently shifts results)', async () => {
    const { t } = make([body([okItem])]); const r = await t.batch([{ proc: 'a.b', input: {} }, { proc: 'a.b', input: {} }]);
    expect(r.map((x) => x.status)).toEqual(['error', 'error']);
  });
  it('batch-level 429 -> every item rate_limited', async () => {
    const { t } = make([new Response('', { status: 429, headers: { 'retry-after': '90' } })]); const r = await t.batch([{ proc: 'a.b', input: {} }, { proc: 'a.b', input: {} }]);
    expect(r.map((x) => x.status)).toEqual(['rate_limited', 'rate_limited']);
  });
  it('batch-level NOT_FOUND-looking error is NOT turned into not_found for items', async () => {
    const { t } = make([body(trpcError(404, 'NOT_FOUND', 'Users not found.'), 404)]); const r = await t.batch([{ proc: 'a.b', input: {} }, { proc: 'a.b', input: {} }]);
    expect(r.map((x) => x.status)).toEqual(['error', 'error']);
  });
  it('batch-level 200 object (not array) -> errors, not ok', async () => {
    const { t } = make([body(ok({ a: 1 }))]); expect((await t.batch([{ proc: 'a.b', input: {} }]))[0]?.status).toBe('error');
  });
  it('empty batch sends nothing', async () => { const { t, f } = make([]); expect(await t.batch([])).toEqual([]); expect(f.calls.length).toBe(0); });
  it('one malformed item does not poison its siblings', async () => {
    const { t } = make([body([okItem, 'garbage', okItem], 207)]); const r = await t.batch([1, 2, 3].map(() => ({ proc: 'a.b', input: {} })));
    expect(r.map((x) => x.status)).toEqual(['ok', 'error', 'ok']);
  });
});

import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/limiter.js';
import { fakeClock } from './helpers.js';

const hdr = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });

describe('RateLimiter (shared ~80 units/minute budget)', () => {
  it('lets calls through immediately while under budget', async () => {
    const k = fakeClock(); const l = new RateLimiter({ budgetPerWindow: 5, now: k.now, sleep: k.sleep });
    for (let i = 0; i < 5; i++) expect(await l.acquire()).toEqual({ ok: true });
    expect(k.c.sleeps).toEqual([]);
  });
  it('the (budget+1)th call waits until the oldest stamp leaves the window', async () => {
    const k = fakeClock(); const l = new RateLimiter({ budgetPerWindow: 3, windowMs: 60_000, now: k.now, sleep: k.sleep });
    for (let i = 0; i < 3; i++) { await l.acquire(); k.c.t += 1000; }
    await l.acquire();
    expect(k.c.sleeps).toEqual([57_000]); // first stamp was 3 s ago
  });
  it('never exceeds the budget inside any 60 s window, over 200 calls', async () => {
    const k = fakeClock(); const l = new RateLimiter({ budgetPerWindow: 80, now: k.now, sleep: k.sleep }); const times: number[] = [];
    for (let i = 0; i < 200; i++) { await l.acquire(); times.push(k.c.t); }
    for (let i = 0; i < times.length; i++) { const inWin = times.filter((t) => t >= (times[i] as number) && t < (times[i] as number) + 60_000).length; expect(inWin).toBeLessThanOrEqual(80); }
  });
  it('serves concurrent callers in FIFO order', async () => {
    const k = fakeClock(); const l = new RateLimiter({ budgetPerWindow: 1, now: k.now, sleep: k.sleep }); const order: number[] = [];
    await Promise.all([0, 1, 2, 3].map((n) => l.acquire().then(() => order.push(n))));
    expect(order).toEqual([0, 1, 2, 3]);
  });
  it('defaults to a budget of 80 per minute', async () => {
    const k = fakeClock(); const l = new RateLimiter({ now: k.now, sleep: k.sleep });
    for (let i = 0; i < 80; i++) await l.acquire();
    expect(k.c.sleeps).toEqual([]);
    await l.acquire(); expect(k.c.sleeps.length).toBe(1);
  });
  it('honours the server counters: low `ratelimit-remaining` waits for `ratelimit-reset`', async () => {
    const k = fakeClock(); const l = new RateLimiter({ now: k.now, sleep: k.sleep, reserve: 3 });
    l.observe(hdr({ 'ratelimit-remaining': '2', 'ratelimit-reset': '20' }));
    await l.acquire();
    expect(k.c.sleeps).toEqual([20_000]);
  });
  it('ignores garbage or missing rate-limit headers', async () => {
    const k = fakeClock(); const l = new RateLimiter({ now: k.now, sleep: k.sleep });
    l.observe(hdr({})); l.observe(hdr({ 'ratelimit-remaining': 'abc', 'ratelimit-reset': '-5' })); l.observe(hdr({ 'ratelimit-remaining': '-1' }));
    expect(await l.acquire()).toEqual({ ok: true }); expect(k.c.sleeps).toEqual([]);
  });
  it('a block (429) holds every caller; a long block is refused instead of stalling the sync', async () => {
    const k = fakeClock(); const l = new RateLimiter({ now: k.now, sleep: k.sleep, maxInlineWaitMs: 15_000 });
    l.block(5_000); await l.acquire(); expect(k.c.sleeps).toEqual([5_000]);
    l.block(120_000);
    const r = await l.acquire(); expect(r.ok).toBe(false); if (!r.ok) expect(r.retryAfterMs).toBeGreaterThan(100_000);
    expect(l.stats.refused).toBe(1);
  });
  it('own-budget pacing is queued (waited out), never refused, even when the wait is long', async () => {
    const k = fakeClock(); const l = new RateLimiter({ budgetPerWindow: 1, now: k.now, sleep: k.sleep, maxInlineWaitMs: 1_000 });
    await l.acquire(); expect(await l.acquire()).toEqual({ ok: true }); expect(k.c.sleeps).toEqual([60_000]);
  });
  it('a block that is exactly at the inline limit is waited out; one ms over is refused', async () => {
    const k = fakeClock(); const l = new RateLimiter({ now: k.now, sleep: k.sleep, maxInlineWaitMs: 5_000 });
    l.block(5_000); expect((await l.acquire()).ok).toBe(true);
    l.block(5_001); expect((await l.acquire()).ok).toBe(false);
  });
});

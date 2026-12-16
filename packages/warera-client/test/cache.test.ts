import { describe, expect, it } from 'vitest';
import type { Fetched } from '@aon/core';
import { FetchCache, stableKey } from '../src/cache.js';

const okv = (n: number): Fetched<number> => ({ status: 'ok', data: n });

describe('FetchCache', () => {
  it('caches ok within TTL and expires after', async () => {
    let t = 0; const c = new FetchCache(1000, () => t); let n = 0;
    const load = async () => okv(++n);
    expect(await c.get('k', load)).toEqual(okv(1)); expect(await c.get('k', load)).toEqual(okv(1)); t = 999; expect(await c.get('k', load)).toEqual(okv(1));
    t = 1000; expect(await c.get('k', load)).toEqual(okv(2)); expect(c.stats.hits).toBe(2);
  });
  it('caches not_found, but NEVER error / rate_limited / incomplete', async () => {
    const c = new FetchCache(10_000); let n = 0;
    await c.get('nf', async () => { n++; return { status: 'not_found' }; }); await c.get('nf', async () => { n++; return { status: 'not_found' }; }); expect(n).toBe(1);
    for (const bad of [{ status: 'error', message: 'x' }, { status: 'rate_limited' }, { status: 'incomplete', missing: ['a'] }] as Fetched<number>[]) {
      let calls = 0; await c.get(bad.status, async () => { calls++; return bad; }); await c.get(bad.status, async () => { calls++; return bad; }); expect(calls).toBe(2);
    }
  });
  it('de-duplicates concurrent identical loads', async () => {
    const c = new FetchCache(); let n = 0; let release!: () => void; const gate = new Promise<void>((r) => (release = r));
    const load = async () => { n++; await gate; return okv(7); };
    const ps = [c.get('k', load), c.get('k', load), c.get('k', load)]; release();
    expect((await Promise.all(ps)).map((x) => x.status)).toEqual(['ok', 'ok', 'ok']); expect(n).toBe(1); expect(c.stats.dedup).toBe(2);
  });
  it('fresh bypasses the cached value but still stores the new one', async () => {
    const c = new FetchCache(); let n = 0; const load = async () => okv(++n);
    await c.get('k', load); expect(await c.get('k', load, { fresh: true })).toEqual(okv(2)); expect(await c.get('k', load)).toEqual(okv(2));
  });
  it('store:false never writes', async () => {
    const c = new FetchCache(); let n = 0; const load = async () => okv(++n);
    await c.get('k', load, { store: false }); await c.get('k', load, { store: false }); expect(n).toBe(2); expect(c.stats.size).toBe(0);
  });
  it('a throwing/rejecting loader does not leave a poisoned in-flight entry', async () => {
    const c = new FetchCache(); await expect(c.get('k', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await c.get('k', async () => okv(1))).toEqual(okv(1));
  });
  it('evicts the oldest entry beyond maxEntries', async () => {
    const c = new FetchCache(10_000, Date.now, 2); for (const k of ['a', 'b', 'c']) await c.get(k, async () => okv(1));
    expect(c.stats.size).toBe(2); let reloaded = false; await c.get('a', async () => { reloaded = true; return okv(1); }); expect(reloaded).toBe(true);
  });
  it('stableKey ignores property order', () => {
    expect(stableKey('p', { a: 1, b: { c: 2, d: [1, { e: 1, f: 2 }] } })).toBe(stableKey('p', { b: { d: [1, { f: 2, e: 1 }], c: 2 }, a: 1 }));
    expect(stableKey('p', { a: 1 })).not.toBe(stableKey('q', { a: 1 }));
  });
});

describe('FetchCache.getMany', () => {
  it('loads only the misses, dedups duplicate keys, preserves per-key results', async () => {
    const c = new FetchCache(); await c.get('a', async () => okv(1)); const seen: string[][] = [];
    const m = await c.getMany(['a', 'b', 'b', 'c'], async (miss) => { seen.push(miss); return miss.map((k) => okv(k.charCodeAt(0))); });
    expect(seen).toEqual([['b', 'c']]); expect(m.get('a')).toEqual(okv(1)); expect(m.get('b')).toEqual(okv(98)); expect(m.get('c')).toEqual(okv(99));
  });
  it('a partial failure keeps successes cached and failures uncached', async () => {
    const c = new FetchCache(); const m = await c.getMany(['a', 'b'], async () => [okv(1), { status: 'error', message: 'x' }]);
    expect(m.get('b')?.status).toBe('error'); let calls = 0;
    await c.getMany(['a', 'b'], async (miss) => { calls++; expect(miss).toEqual(['b']); return [okv(2)]; }); expect(calls).toBe(1);
  });
  it('a loader that throws yields error results for its keys and never rejects', async () => {
    const c = new FetchCache(); const m = await c.getMany(['a'], async () => { throw new Error('boom'); }); expect(m.get('a')?.status).toBe('error');
  });
  it('a short result array maps the missing tail to error (never undefined)', async () => {
    const c = new FetchCache(); const m = await c.getMany(['a', 'b'], async () => [okv(1)]); expect(m.get('b')?.status).toBe('error');
  });
  it('keys in flight from a concurrent call are awaited, not re-requested', async () => {
    const c = new FetchCache(); let release!: () => void; const gate = new Promise<void>((r) => (release = r)); let loads = 0;
    const p1 = c.getMany(['a'], async () => { loads++; await gate; return [okv(1)]; }); const p2 = c.getMany(['a'], async () => { loads++; return [okv(2)]; });
    release(); const [r1, r2] = await Promise.all([p1, p2]); expect(loads).toBe(1); expect(r1.get('a')).toEqual(r2.get('a'));
  });
});

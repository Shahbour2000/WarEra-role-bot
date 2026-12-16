/**
 * TTL cache + in-flight de-duplication for `Fetched` results.
 * Only `ok` and `not_found` are cached. Errors, rate limits and incomplete results are NEVER cached (a transient failure must not stick).
 * `fresh: true` bypasses the read (used by verification, which must see a company's current name) but still shares in-flight work.
 */
import type { Fetched } from '@aon/core';

export interface CacheStats { hits: number; dedup: number; misses: number; size: number }

export class FetchCache {
  private readonly store = new Map<string, { at: number; value: Fetched<unknown> }>();
  private readonly inflight = new Map<string, Promise<Fetched<unknown>>>();
  readonly stats: CacheStats = { hits: 0, dedup: 0, misses: 0, size: 0 };

  constructor(private readonly ttlMs = 30_000, private readonly now: () => number = Date.now, private readonly maxEntries = 5000) {}

  private read(key: string): Fetched<unknown> | undefined {
    const e = this.store.get(key);
    if (!e) return undefined;
    if (this.now() - e.at >= this.ttlMs) { this.store.delete(key); return undefined; }
    return e.value;
  }
  private write(key: string, v: Fetched<unknown>): void {
    if (v.status !== 'ok' && v.status !== 'not_found') return;
    if (this.store.size >= this.maxEntries) { const first = this.store.keys().next().value; if (first !== undefined) this.store.delete(first); }
    this.store.set(key, { at: this.now(), value: v });
    this.stats.size = this.store.size;
  }
  clear(): void { this.store.clear(); this.stats.size = 0; }

  async get<T>(key: string, load: () => Promise<Fetched<T>>, opts: { fresh?: boolean; store?: boolean } = {}): Promise<Fetched<T>> {
    if (!opts.fresh) { const hit = this.read(key); if (hit) { this.stats.hits++; return hit as Fetched<T>; } }
    const running = this.inflight.get(key);
    if (running) { this.stats.dedup++; return running as Promise<Fetched<T>>; }
    this.stats.misses++;
    const p = load().then((v) => { if (opts.store !== false) this.write(key, v); return v as Fetched<unknown>; }).finally(() => { this.inflight.delete(key); });
    this.inflight.set(key, p);
    return p as Promise<Fetched<T>>;
  }

  /**
   * Many keys, one loader for the misses (the loader receives the keys it must fetch and returns results in the same order).
   * Duplicate keys in one call are fetched once; keys already in flight elsewhere are awaited, not re-requested.
   */
  async getMany<T>(keys: readonly string[], loadMisses: (missing: string[]) => Promise<Fetched<T>[]>, opts: { fresh?: boolean } = {}): Promise<Map<string, Fetched<T>>> {
    const out = new Map<string, Fetched<T>>();
    const toLoad: string[] = [];
    const waiting: Array<[string, Promise<Fetched<unknown>>]> = [];
    const resolvers = new Map<string, (v: Fetched<unknown>) => void>();
    for (const key of new Set(keys)) {
      if (!opts.fresh) { const hit = this.read(key); if (hit) { this.stats.hits++; out.set(key, hit as Fetched<T>); continue; } }
      const running = this.inflight.get(key);
      if (running) { this.stats.dedup++; waiting.push([key, running]); continue; }
      this.stats.misses++;
      const p = new Promise<Fetched<unknown>>((res) => resolvers.set(key, res));
      this.inflight.set(key, p);
      toLoad.push(key);
    }
    if (toLoad.length) {
      let results: Fetched<T>[];
      try { results = await loadMisses(toLoad); } catch (e) { results = toLoad.map(() => ({ status: 'error', message: `loader_threw: ${(e as Error).message}` } as Fetched<T>)); }
      toLoad.forEach((key, i) => {
        const v: Fetched<T> = results[i] ?? { status: 'error', message: 'missing_result' };
        this.write(key, v);
        out.set(key, v);
        this.inflight.delete(key);
        resolvers.get(key)?.(v);
      });
    }
    for (const [key, p] of waiting) out.set(key, (await p) as Fetched<T>);
    return out;
  }
}

/** Stable key: property order never matters. */
export function stableKey(proc: string, input: unknown): string {
  return `${proc}:${stringify(input)}`;
}
function stringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stringify).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stringify((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

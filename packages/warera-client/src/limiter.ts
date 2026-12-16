/**
 * Process-wide request budget shared by every caller (all guilds, all jobs).
 * Evidence (probe v3): server reports `ratelimit-limit: 100`, `ratelimit-policy: 100;w=60`, `ratelimit-remaining`, `ratelimit-reset` (seconds).
 * One request = 1 unit, a batch of 5 or 10 procedures = 1 unit. We budget ~80/min (D6) and also honour the server's own counters.
 * NOT observed (never provoked): the 429 response shape. Retry-After handling is defensive and documented as UNVERIFIED.
 */
export interface LimiterOptions {
  budgetPerWindow?: number;
  windowMs?: number;
  /** When the server says this few units remain, wait for its reset instead of spending the last ones. */
  reserve?: number;
  /** Longest a 429-style BLOCK is waited out inside one call; longer => the caller gets `ok:false` and reports rate_limited. Own-budget pacing is not limited by this. */
  maxInlineWaitMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export type Acquire = { ok: true } | { ok: false; retryAfterMs: number };

export interface LimiterStats { sent: number; waits: number; blocks: number; refused: number; blockedUntil: number | null; serverRemaining: number | null }

export class RateLimiter {
  private readonly budget: number;
  private readonly windowMs: number;
  private readonly reserve: number;
  private readonly maxInlineWaitMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private stamps: number[] = [];
  private blockedUntil = 0;
  private serverRemaining: number | null = null;
  private serverResetAt = 0;
  private chain: Promise<unknown> = Promise.resolve();
  readonly stats: LimiterStats = { sent: 0, waits: 0, blocks: 0, refused: 0, blockedUntil: null, serverRemaining: null };

  constructor(o: LimiterOptions = {}) {
    this.budget = Math.max(1, Math.floor(o.budgetPerWindow ?? 80));
    this.windowMs = o.windowMs ?? 60_000;
    this.reserve = o.reserve ?? 3;
    this.maxInlineWaitMs = o.maxInlineWaitMs ?? 15_000;
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** FIFO: callers are served strictly in order so no request can starve. */
  acquire(): Promise<Acquire> {
    const run = this.chain.then(() => this.acquireNow());
    this.chain = run.catch(() => undefined);
    return run;
  }

  /**
   * Two kinds of waiting:
   *  - pacing (our own budget window, the server's counters): normal queueing, always waited out (at most one window);
   *  - a block (HTTP 429 instruction): waited out only if short; a long block is refused so a sync reports rate_limited instead of stalling.
   */
  private waits(): { pacing: number; block: number } {
    const t = this.now();
    this.stamps = this.stamps.filter((s) => t - s < this.windowMs);
    let pacing = 0;
    if (this.stamps.length >= this.budget) pacing = Math.max(pacing, (this.stamps[0] as number) + this.windowMs - t);
    if (this.serverRemaining !== null) {
      if (this.serverResetAt <= t) this.serverRemaining = null; // the server window has rolled over
      else if (this.serverRemaining <= this.reserve) pacing = Math.max(pacing, this.serverResetAt - t);
    }
    return { pacing, block: Math.max(0, this.blockedUntil - t) };
  }

  private async acquireNow(): Promise<Acquire> {
    for (;;) {
      const { pacing, block } = this.waits();
      const wait = Math.max(pacing, block);
      if (wait <= 0) break;
      if (block > this.maxInlineWaitMs || pacing > this.windowMs + 1000) { this.stats.refused++; return { ok: false, retryAfterMs: wait }; }
      this.stats.waits++;
      await this.sleep(wait);
    }
    this.stamps.push(this.now());
    if (this.serverRemaining !== null) this.serverRemaining = Math.max(0, this.serverRemaining - 1);
    this.stats.sent++;
    this.syncStats();
    return { ok: true };
  }

  /** Feed the server's own counters (headers of any response). Garbage values are ignored. */
  observe(headers: { get(name: string): string | null }): void {
    const rem = Number(headers.get('ratelimit-remaining'));
    const reset = Number(headers.get('ratelimit-reset'));
    if (headers.get('ratelimit-remaining') !== null && Number.isFinite(rem) && rem >= 0) {
      this.serverRemaining = rem;
      this.serverResetAt = this.now() + (Number.isFinite(reset) && reset >= 0 ? reset : 60) * 1000;
    }
    this.syncStats();
  }

  /** A 429 (or an explicit instruction) blocks every caller until the time has passed. */
  block(ms: number): void {
    this.blockedUntil = Math.max(this.blockedUntil, this.now() + Math.max(0, ms));
    this.stats.blocks++;
    this.syncStats();
  }

  private syncStats(): void {
    this.stats.blockedUntil = this.blockedUntil > this.now() ? this.blockedUntil : null;
    this.stats.serverRemaining = this.serverRemaining;
  }
}

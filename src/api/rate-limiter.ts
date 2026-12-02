export interface RateHeaders { limit?: number; remaining?: number; resetAtMs?: number; retryAfterMs?: number }
export interface LimiterClock { now(): number; sleep(ms: number): Promise<void> }
const systemClock: LimiterClock = { now: () => Date.now(), sleep: ms => new Promise(resolve => setTimeout(resolve, ms)) };

/** Process-wide FIFO sliding-window limiter; server headers can only tighten its local budget. */
export class SharedRateLimiter {
  private queue: Promise<void> = Promise.resolve();
  private readonly starts: number[] = [];
  private limit: number;
  private windowMs: number;
  private blockedUntil = 0;
  constructor(options: { limit?: number; windowMs?: number; clock?: LimiterClock } = {}) {
    this.limit = options.limit ?? 80;
    this.windowMs = options.windowMs ?? 60_000;
    this.clock = options.clock ?? systemClock;
  }
  private readonly clock: LimiterClock;

  async acquire(): Promise<void> {
    const run = this.queue.then(async () => {
      while (true) {
        const now = this.clock.now();
        while (this.starts.length && this.starts[0]! <= now - this.windowMs) this.starts.shift();
        const waitBlocked = this.blockedUntil - now;
        const waitWindow = this.starts.length >= this.limit ? this.starts[0]! + this.windowMs - now : 0;
        const wait = Math.max(waitBlocked, waitWindow);
        if (wait <= 0) { this.starts.push(now); return; }
        await this.clock.sleep(wait);
      }
    });
    this.queue = run.catch(() => undefined);
    await run;
  }

  observe(headers: Headers | Record<string, string | undefined>, now = this.clock.now()): void {
    const get = (key: string): string | undefined => headers instanceof Headers ? headers.get(key) ?? undefined : headers[key];
    const limit = Number(get('ratelimit-limit'));
    const remaining = Number(get('ratelimit-remaining'));
    const resetSeconds = Number(get('ratelimit-reset'));
    const retrySeconds = Number(get('retry-after'));
    if (Number.isFinite(limit) && limit > 0) this.limit = Math.min(this.limit, Math.floor(limit));
    if (Number.isFinite(resetSeconds) && resetSeconds > 0 && remaining === 0) this.blockedUntil = Math.max(this.blockedUntil, now + resetSeconds * 1000);
    if (Number.isFinite(retrySeconds) && retrySeconds > 0) this.blockedUntil = Math.max(this.blockedUntil, now + retrySeconds * 1000);
  }
}

export const warEraRateLimiter = new SharedRateLimiter({ limit: 80, windowMs: 60_000 });

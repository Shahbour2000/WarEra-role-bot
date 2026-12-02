import { describe, expect, it } from 'vitest';
import { LimiterClock, SharedRateLimiter } from '../src/api/rate-limiter.js';

class FakeClock implements LimiterClock {
  current = 1_000;
  now() { return this.current; }
  async sleep(ms: number) { this.current += ms; }
}
describe('shared rate limiter', () => {
  it('shares a rolling request budget and honors a response reset header', async () => {
    const clock = new FakeClock();
    const limiter = new SharedRateLimiter({ limit: 2, windowMs: 1000, clock });
    await limiter.acquire(); await limiter.acquire(); await limiter.acquire();
    expect(clock.current).toBe(2000);
    limiter.observe({ 'ratelimit-limit': '100', 'ratelimit-remaining': '0', 'ratelimit-reset': '5' });
    await limiter.acquire();
    expect(clock.current).toBe(7000);
  });
});

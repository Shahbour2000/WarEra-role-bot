/**
 * HTTP transport for the WarEra tRPC API (https://api2.warera.io/trpc), anonymous GET only.
 * Verified from probe v3 fixtures:
 *   single : GET /proc?input=<json>          -> 200 {"result":{"data":X}} | 404/400/500 {"error":{message,code,data:{code,httpStatus,path}}}
 *   batch  : GET /p1,p2?batch=1&input={"0":..,"1":..} -> 200/207 JSON array, one {"result"} or {"error"} per item (batch of 5/10 = 1 rate unit)
 *   missing entity           -> 404 NOT_FOUND ("... not found.")   BUT an unknown procedure is ALSO 404 ("No procedure found") => that is an error, never not_found
 *   malformed id             -> 400 (zod) or 500 (Cast to ObjectId): always an error
 *   manager.getByCompanyId / empty lists -> 200 with null / empty items
 * Every outcome is a `Fetched<T>`; nothing here throws on API behaviour.
 */
import type { Fetched } from '@aon/core';
import type { RateLimiter } from './limiter.js';

export interface TransportOptions {
  baseUrl: string;
  limiter: RateLimiter;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Retries for network errors, timeouts, 502/503/504 and unparseable 5xx. Deterministic API errors are never retried. */
  maxRetries?: number;
  backoffBaseMs?: number;
  /** A 429 is retried in-call only if its wait is at most this long; otherwise the caller gets rate_limited. */
  maxInlineWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  userAgent?: string;
}

export interface CallSpec { proc: string; input: unknown }

export interface TransportStats { requests: number; retries: number; rateLimited: number; errors: number; notFound: number }

type Raw =
  | { kind: 'http'; status: number; json: unknown; parsed: boolean }
  | { kind: 'rate_limited'; retryAfterMs: number }
  | { kind: 'fail'; message: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export class WareraTransport {
  private readonly o: Required<Omit<TransportOptions, 'fetchImpl'>> & { fetchImpl: typeof fetch };
  readonly stats: TransportStats = { requests: 0, retries: 0, rateLimited: 0, errors: 0, notFound: 0 };

  constructor(opts: TransportOptions) {
    this.o = {
      baseUrl: opts.baseUrl.replace(/\/+$/, ''),
      limiter: opts.limiter,
      fetchImpl: opts.fetchImpl ?? fetch,
      timeoutMs: opts.timeoutMs ?? 10_000,
      maxRetries: opts.maxRetries ?? 2,
      backoffBaseMs: opts.backoffBaseMs ?? 500,
      maxInlineWaitMs: opts.maxInlineWaitMs ?? 15_000,
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      random: opts.random ?? Math.random,
      userAgent: opts.userAgent ?? 'warera-role-bot/0.1 (+discord bot)',
    };
  }

  singleUrl(proc: string, input: unknown): string {
    return `${this.o.baseUrl}/${proc}?input=${encodeURIComponent(JSON.stringify(input))}`;
  }
  batchUrl(items: readonly CallSpec[]): string {
    const input = Object.fromEntries(items.map((it, i) => [String(i), it.input]));
    return `${this.o.baseUrl}/${items.map((i) => i.proc).join(',')}?batch=1&input=${encodeURIComponent(JSON.stringify(input))}`;
  }

  async call(proc: string, input: unknown): Promise<Fetched<unknown>> {
    const raw = await this.request(this.singleUrl(proc, input));
    return this.mapSingle(proc, raw);
  }

  /** One HTTP request for up to N procedures. Result i always corresponds to items[i]; a batch-level failure fails every item the same safe way. */
  async batch(items: readonly CallSpec[]): Promise<Fetched<unknown>[]> {
    if (items.length === 0) return [];
    const raw = await this.request(this.batchUrl(items));
    if (raw.kind === 'http' && raw.parsed && Array.isArray(raw.json) && (raw.status === 200 || raw.status === 207)) {
      if (raw.json.length !== items.length) return items.map(() => this.err(`batch_length_mismatch: sent ${items.length}, got ${(raw.json as unknown[]).length}`));
      return items.map((it, i) => this.mapEnvelope(it.proc, (raw.json as unknown[])[i], 200));
    }
    // batch-level failure (429 / 5xx / network / unexpected body): never "not_found" for the whole batch
    const whole = this.mapSingle(items[0]!.proc, raw);
    const safe: Fetched<unknown> = whole.status === 'ok' || whole.status === 'not_found' ? this.err('batch_unexpected_response') : whole;
    return items.map(() => safe);
  }

  // ---------------------------------------------------------------- internals
  private err(message: string): Fetched<never> { this.stats.errors++; return { status: 'error', message }; }

  private async request(url: string): Promise<Raw> {
    let lastFail = 'unknown';
    for (let attempt = 0; attempt <= this.o.maxRetries; attempt++) {
      const acq = await this.o.limiter.acquire();
      if (!acq.ok) return { kind: 'rate_limited', retryAfterMs: acq.retryAfterMs };
      this.stats.requests++;
      if (attempt > 0) this.stats.retries++;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), this.o.timeoutMs);
      try {
        const res = await this.o.fetchImpl(url, { method: 'GET', headers: { accept: 'application/json', 'user-agent': this.o.userAgent }, signal: ctl.signal });
        const text = await res.text();
        this.o.limiter.observe(res.headers);
        if (res.status === 429) {
          const ra = parseRetryAfterMs(res.headers.get('retry-after'), res.headers.get('ratelimit-reset'));
          this.o.limiter.block(ra);
          this.stats.rateLimited++;
          if (attempt < this.o.maxRetries && ra <= this.o.maxInlineWaitMs) { lastFail = 'http_429'; continue; }
          return { kind: 'rate_limited', retryAfterMs: ra };
        }
        let json: unknown; let parsed = true;
        try { json = text.length ? JSON.parse(text) : undefined; parsed = text.length > 0; } catch { parsed = false; }
        const trpcError = parsed && isObj(json) && isObj(json['error']);
        const transient = res.status === 502 || res.status === 503 || res.status === 504 || (res.status >= 500 && !trpcError);
        if (transient && attempt < this.o.maxRetries) { lastFail = `http_${res.status}`; await this.backoff(attempt); continue; }
        return { kind: 'http', status: res.status, json, parsed };
      } catch (e) {
        lastFail = ctl.signal.aborted ? 'timeout' : `network: ${(e as Error).message}`;
        if (attempt < this.o.maxRetries) { await this.backoff(attempt); continue; }
      } finally { clearTimeout(timer); }
    }
    return { kind: 'fail', message: lastFail };
  }

  private backoff(attempt: number): Promise<void> {
    return this.o.sleep(this.o.backoffBaseMs * 2 ** attempt * (0.75 + this.o.random() * 0.5));
  }

  private mapSingle(proc: string, raw: Raw): Fetched<unknown> {
    if (raw.kind === 'rate_limited') return { status: 'rate_limited', retryAfterMs: raw.retryAfterMs };
    if (raw.kind === 'fail') return this.err(raw.message);
    if (!raw.parsed) return this.err(`unparseable_body_http_${raw.status}`);
    return this.mapEnvelope(proc, raw.json, raw.status);
  }

  /** Maps one tRPC envelope (a single response or one batch element). */
  private mapEnvelope(proc: string, env: unknown, status: number): Fetched<unknown> {
    if (!isObj(env)) return this.err('unexpected_envelope');
    if (isObj(env['error'])) {
      const e = env['error'];
      const data = isObj(e['data']) ? e['data'] : {};
      const message = typeof e['message'] === 'string' ? e['message'] : '';
      const trpcCode = typeof data['code'] === 'string' ? data['code'] : undefined;
      const httpStatus = typeof data['httpStatus'] === 'number' ? data['httpStatus'] : status;
      if (trpcCode === 'NOT_FOUND' && httpStatus === 404 && !/^No procedure found/i.test(message)) { this.stats.notFound++; return { status: 'not_found' }; }
      return this.err(`${trpcCode ?? `http_${httpStatus}`} ${proc}: ${message.replace(/\s+/g, ' ').slice(0, 160)}`);
    }
    if (status >= 200 && status < 300 && isObj(env['result']) && 'data' in env['result']) return { status: 'ok', data: env['result']['data'] };
    return this.err(`unexpected_envelope_http_${status}`);
  }
}

/** Retry-After is UNVERIFIED for WarEra (no 429 was ever provoked): accept seconds or an HTTP date, fall back to ratelimit-reset, then 60 s. */
export function parseRetryAfterMs(retryAfter: string | null, reset: string | null, now: () => number = Date.now): number {
  const sec = (v: string | null): number | null => { if (v === null || v.trim() === '') return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n * 1000 : null; };
  const a = sec(retryAfter);
  if (a !== null) return Math.min(a, 3_600_000);
  if (retryAfter) { const d = Date.parse(retryAfter); if (Number.isFinite(d)) return Math.min(Math.max(0, d - now()), 3_600_000); }
  const r = sec(reset);
  return r !== null ? Math.min(r, 3_600_000) : 60_000;
}

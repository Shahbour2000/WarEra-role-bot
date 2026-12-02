import { z } from 'zod';
import { FetchResult } from './evidence.js';
import { ReadOnlyProcedure, procedureInputSchemas, unwrapData } from './schemas.js';
import { SharedRateLimiter, warEraRateLimiter } from './rate-limiter.js';

export interface WarEraClientConfig { baseUrl?: string; apiKey?: string; timeoutMs?: number }
export interface WarEraClientOptions { fetcher?: typeof fetch; limiter?: SharedRateLimiter; log?: (event: { procedure: ReadOnlyProcedure; status: number | null; durationMs: number }) => void }
export class WarEraClient {
  private readonly base: string;
  private readonly fetcher: typeof fetch;
  private readonly limiter: SharedRateLimiter;
  private readonly timeoutMs: number;
  private readonly logger?: WarEraClientOptions['log'];
  constructor(config: WarEraClientConfig = {}, options: WarEraClientOptions = {}) {
    this.base = (config.baseUrl ?? process.env.WARERA_API_BASE_URL ?? 'https://api2.warera.io/trpc').replace(/\/$/, '');
    this.fetcher = options.fetcher ?? fetch;
    this.limiter = options.limiter ?? warEraRateLimiter;
    this.timeoutMs = config.timeoutMs ?? 15_000;
    this.apiKey = config.apiKey ?? process.env.WARERA_API_KEY;
    this.logger = options.log;
  }
  private readonly apiKey: string | undefined;

  async query<T>(procedure: ReadOnlyProcedure, input: Record<string, unknown>, schema: z.ZodType<T>): Promise<FetchResult<T>> {
    const inputSchema = procedureInputSchemas[procedure];
    const inputResult = inputSchema.safeParse(input);
    if (!inputResult.success) return { status: 'incomplete', reason: 'invalid_request_input' };
    let url: URL;
    try { url = new URL(`${this.base}/${procedure}`); url.searchParams.set('input', JSON.stringify(inputResult.data)); }
    catch { return { status: 'error', message: 'invalid_api_configuration' }; }
    await this.limiter.acquire();
    const startedAt = Date.now();
    let status: number | null = null;
    try {
      const headers: Record<string, string> = { accept: 'application/json' };
      if (this.apiKey) headers['X-API-Key'] = this.apiKey;
      const response = await this.fetcher(url, { method: 'GET', headers, signal: AbortSignal.timeout(this.timeoutMs) });
      status = response.status;
      this.limiter.observe(response.headers);
      if (response.status === 404) return { status: 'not_found' };
      if (response.status === 429) {
        const retrySeconds = Number(response.headers.get('retry-after'));
        return Number.isFinite(retrySeconds) && retrySeconds > 0 ? { status: 'rate_limited', retryAfterMs: retrySeconds * 1000 } : { status: 'rate_limited' };
      }
      let body: unknown;
      try { body = await response.json(); } catch { return { status: 'incomplete', reason: 'invalid_json' }; }
      if (!response.ok) return { status: 'error', code: response.status, message: 'api_error' };
      let data: unknown;
      try { data = unwrapData(body); } catch { return { status: 'incomplete', reason: 'unexpected_trpc_envelope' }; }
      const parsed = schema.safeParse(data);
      return parsed.success ? { status: 'ok', data: parsed.data, complete: true } : { status: 'incomplete', reason: 'response_schema_mismatch' };
    } catch (error) {
      return { status: 'error', message: error instanceof Error && error.name === 'TimeoutError' ? 'request_timeout' : 'request_failed' };
    } finally { this.logger?.({ procedure, status, durationMs: Date.now() - startedAt }); }
  }
}


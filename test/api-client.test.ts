import { describe, expect, it, vi } from 'vitest';
import { WarEraClient } from '../src/api/client.js';
import { SharedRateLimiter } from '../src/api/rate-limiter.js';
import { userLiteSchema } from '../src/api/schemas.js';

describe('WarEra client', () => {
  it('uses GET with plain JSON input and never logs request secrets', async () => {
    let seenUrl = ''; let seenInit: RequestInit | undefined; const event = vi.fn();
    const client = new WarEraClient({ apiKey: 'secret-value' }, {
      limiter: new SharedRateLimiter({ limit: 1000 }), log: event,
      fetcher: async (url, init) => { seenUrl = String(url); seenInit = init; return Response.json({ result: { data: { _id: 'player1', username: 'test' } } }, { headers: { 'ratelimit-limit': '100', 'ratelimit-remaining': '99', 'ratelimit-reset': '60' } }); },
    });
    const result = await client.query('user.getUserLite', { userId: 'a'.repeat(24) }, userLiteSchema);
    expect(result.status).toBe('ok');
    expect(new URL(seenUrl).searchParams.get('input')).toBe(JSON.stringify({ userId: 'a'.repeat(24) }));
    expect(seenInit?.method).toBe('GET');
    expect((seenInit?.headers as Record<string, string>)['X-API-Key']).toBe('secret-value');
    expect(seenUrl).not.toContain('secret-value');
    expect(JSON.stringify(event.mock.calls)).not.toContain('secret-value');
  });
  it('maps malformed JSON, schema drift, 404, 429 and server errors safely', async () => {
    const responses = [new Response('not json'), Response.json({ result: { data: { _id: 1 } } }), new Response('', { status: 404 }), Response.json({}, { status: 429, headers: { 'retry-after': '2' } }), Response.json({ error: { message: 'failed' } }, { status: 503 }), Response.json({ error: { message: 'denied' } }, { status: 401 }), Response.json({ error: { message: 'forbidden' } }, { status: 403 })];
    const client = new WarEraClient({}, { limiter: new SharedRateLimiter({ limit: 1000 }), fetcher: async () => responses.shift()! });
    const input = { userId: 'b'.repeat(24) };
    expect(await client.query('user.getUserLite', input, userLiteSchema)).toMatchObject({ status: 'incomplete', reason: 'invalid_json' });
    expect(await client.query('user.getUserLite', input, userLiteSchema)).toMatchObject({ status: 'incomplete', reason: 'response_schema_mismatch' });
    expect(await client.query('user.getUserLite', input, userLiteSchema)).toEqual({ status: 'not_found' });
    expect(await client.query('user.getUserLite', input, userLiteSchema)).toEqual({ status: 'rate_limited', retryAfterMs: 2000 });
    expect(await client.query('user.getUserLite', input, userLiteSchema)).toMatchObject({ status: 'error', code: 503 });
    expect(await client.query('user.getUserLite', input, userLiteSchema)).toMatchObject({ status: 'error', code: 401, message: 'api_error' });
    expect(await client.query('user.getUserLite', input, userLiteSchema)).toMatchObject({ status: 'error', code: 403, message: 'api_error' });
  });
  it('rejects undocumented input shapes before issuing a request', async () => {
    const fetcher = vi.fn(async () => Response.json({ result: { data: {} } }));
    const client = new WarEraClient({}, { limiter: new SharedRateLimiter({ limit: 1000 }), fetcher });
    expect(await client.query('mu.getById', {}, userLiteSchema)).toEqual({ status: 'incomplete', reason: 'invalid_request_input' });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

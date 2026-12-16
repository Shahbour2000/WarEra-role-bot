import { describe, expect, it } from 'vitest';
import { createDiscordBotRest } from '../src/index.js';

const G = '100000000000000001', R = '300000000000000001';
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
interface Call { method: string; path: string; body: unknown; headers: Record<string, string> }
function rest(script: (c: Call, n: number) => Response | Error | Promise<Response | Error>) {
  const calls: Call[] = []; const logs: string[] = []; const sleeps: number[] = []; let t = 1_000_000;
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    calls.push({ method: init.method ?? 'GET', path: url.replace('https://discord.com/api/v10', ''), body: init.body ? JSON.parse(init.body as string) : undefined, headers: (init.headers ?? {}) as Record<string, string> });
    const r = await script(calls.at(-1)!, calls.length); if (r instanceof Error) throw r; return r;
  }) as unknown as typeof fetch;
  const api = createDiscordBotRest({ botToken: 'SECRET-BOT-TOKEN', clientId: '999', fetchImpl, log: (m) => logs.push(m), now: () => t, sleep: async (ms) => { sleeps.push(ms); t += ms; } });
  return { api, calls, logs, sleeps };
}
const ROLE = { id: R, name: 'Sports', position: 3, managed: false, color: 0, permissions: '0' };
const timeout = () => Object.assign(new Error('t'), { name: 'TimeoutError' });

describe('createRole', () => {
  it('POSTs a role with NO permissions, not hoisted / mentionable, with the audit reason; the token never reaches the log', async () => {
    const r = rest(() => json(200, ROLE));
    expect(await r.api.createRole!(G, { name: '  Minister   of Sports ', reason: 'custom position by admin 42' })).toEqual({ ok: true, role: ROLE });
    expect(r.calls).toHaveLength(1); const c = r.calls[0]!;
    expect([c.method, c.path]).toEqual(['POST', `/guilds/${G}/roles`]);
    expect(c.body).toEqual({ name: 'Minister of Sports', permissions: '0', hoist: false, mentionable: false });
    expect(c.headers['x-audit-log-reason']).toBe(encodeURIComponent('custom position by admin 42')); expect(c.headers['authorization']).toBe('Bot SECRET-BOT-TOKEN');
    expect(r.logs.join('\n')).not.toContain('SECRET');
  });
  it('refuses an empty / over-long name and a malformed guild id WITHOUT sending anything', async () => {
    const r = rest(() => json(200, ROLE));
    for (const a of [{ name: '   ' }, { name: 'x'.repeat(101) }]) expect(await r.api.createRole!(G, a)).toEqual({ ok: false, reason: 'invalid_input', status: null });
    expect(await r.api.createRole!('../x', { name: 'ok' })).toEqual({ ok: false, reason: 'invalid_input', status: null });
    expect(r.calls).toHaveLength(0);
  });
  it('a timeout / 5xx / network error is NOT retried (a retry could create a second role)', async () => {
    for (const bad of [() => timeout(), () => json(500, {}), () => new Error('ECONNRESET')]) {
      const r = rest(bad as never); const res = await r.api.createRole!(G, { name: 'x' });
      expect(res).toMatchObject({ ok: false }); expect(r.calls).toHaveLength(1); expect(r.sleeps).toEqual([]);
    }
  });
  it('429 IS retried once (Discord rejected it before acting), honouring Retry-After; a second 429 fails as rate_limited', async () => {
    const ok = rest((_c, n) => (n === 1 ? json(429, {}, { 'retry-after': '1' }) : json(200, ROLE)));
    expect(await ok.api.createRole!(G, { name: 'x' })).toMatchObject({ ok: true }); expect(ok.calls).toHaveLength(2); expect(ok.sleeps).toEqual([1000]);
    const bad = rest(() => json(429, {}, { 'retry-after': '1' }));
    expect(await bad.api.createRole!(G, { name: 'x' })).toEqual({ ok: false, reason: 'rate_limited', status: 429 }); expect(bad.calls).toHaveLength(2);
  });
  it('classifies 403 / 401 / 404', async () => {
    for (const [st, reason] of [[403, 'bot_no_access'], [401, 'bot_unauthorized'], [404, 'bot_not_in_server']] as const) {
      expect(await rest(() => json(st, {})).api.createRole!(G, { name: 'x' })).toEqual({ ok: false, reason, status: st });
    }
  });
  it('an answer without a usable role id is a FAILURE (never a made-up role id)', async () => {
    for (const body of [{}, { id: 5 }, { id: 'abc' }, null]) expect(await rest(() => json(200, body)).api.createRole!(G, { name: 'x' })).toMatchObject({ ok: false, reason: 'invalid_response' });
    expect(await rest(() => new Response('not json', { status: 200 })).api.createRole!(G, { name: 'x' })).toMatchObject({ ok: false, reason: 'invalid_response' });
  });
  it('drops the cached roles list of THAT server only (a created role shows up at once)', async () => {
    const G2 = '100000000000000002';
    const r = rest((c) => (c.method === 'POST' ? json(200, ROLE) : json(200, [ROLE])));
    const gets = () => r.calls.filter((c) => c.method === 'GET').length;
    await r.api.listRoles(G); await r.api.listRoles(G2); expect(gets()).toBe(2);
    await r.api.createRole!(G, { name: 'x' });
    await r.api.listRoles(G2); expect(gets()).toBe(2);        // the other server is still served from its cache
    await r.api.listRoles(G); expect(gets()).toBe(3);         // this server is re-read
  });
});

describe('deleteRole', () => {
  it('DELETEs the role (204) with the audit reason and drops the roles cache', async () => {
    const r = rest((c) => (c.method === 'DELETE' ? new Response(null, { status: 204 }) : json(200, [ROLE])));
    await r.api.listRoles(G);
    expect(await r.api.deleteRole!(G, R, 'custom position removed')).toEqual({ ok: true, alreadyGone: false });
    expect(r.calls.at(-1)).toMatchObject({ method: 'DELETE', path: `/guilds/${G}/roles/${R}` });
    await r.api.listRoles(G); expect(r.calls.filter((c) => c.method === 'GET')).toHaveLength(2);
  });
  it('404 => ok with alreadyGone (the role no longer exists)', async () => {
    expect(await rest(() => json(404, {})).api.deleteRole!(G, R)).toEqual({ ok: true, alreadyGone: true });
  });
  it('403 / hierarchy errors are reported as failures and NOT retried; transient errors ARE retried once (idempotent)', async () => {
    const a = rest(() => json(403, {})); expect(await a.api.deleteRole!(G, R)).toEqual({ ok: false, reason: 'bot_no_access', status: 403 }); expect(a.calls).toHaveLength(1);
    const b = rest((_c, n) => (n === 1 ? json(500, {}) : new Response(null, { status: 204 }))); expect(await b.api.deleteRole!(G, R)).toEqual({ ok: true, alreadyGone: false }); expect(b.calls).toHaveLength(2);
    const c = rest(() => timeout()); expect(await c.api.deleteRole!(G, R)).toMatchObject({ ok: false, reason: 'timeout' }); expect(c.calls).toHaveLength(2);
  });
  it('malformed ids are refused without a request', async () => {
    const r = rest(() => new Response(null, { status: 204 }));
    expect(await r.api.deleteRole!(G, '../../x')).toEqual({ ok: false, reason: 'invalid_input', status: null }); expect(r.calls).toHaveLength(0);
  });
});

describe('listRoleMemberIds (a failed / truncated read must never look like a short list)', () => {
  const member = (id: string, roles: string[]) => ({ user: { id }, roles });
  const page = (from: number, n: number, role?: string) => Array.from({ length: n }, (_, i) => member(String(100000 + from + i), role && (from + i) % 2 === 0 ? [role] : []));
  it('collects the holders across pages (limit=1000, after=<last id>)', async () => {
    const r = rest((c) => (c.path.endsWith('after=0') ? json(200, page(0, 1000, R)) : json(200, page(1000, 5, R))));
    const res = await r.api.listRoleMemberIds!(G, R);
    expect(res.status).toBe('ok'); if (res.status !== 'ok') return;
    expect(res.data.length).toBe(500 + 3); expect(r.calls.map((c) => c.path)).toEqual([`/guilds/${G}/members?limit=1000&after=0`, `/guilds/${G}/members?limit=1000&after=100999`]);
  });
  it('403 (no Server Members intent) / 500 / rate limit => NON-ok, never an empty list', async () => {
    expect((await rest(() => json(403, {})).api.listRoleMemberIds!(G, R)).status).toBe('error');
    expect((await rest(() => json(500, {})).api.listRoleMemberIds!(G, R)).status).toBe('error');
    expect((await rest(() => json(429, {}, { 'retry-after': '1' })).api.listRoleMemberIds!(G, R)).status).toBe('rate_limited');
  });
  it('a failure on a LATER page discards everything read so far', async () => {
    const r = rest((c) => (c.path.endsWith('after=0') ? json(200, page(0, 1000, R)) : json(500, {})));
    expect((await r.api.listRoleMemberIds!(G, R)).status).toBe('error');
  });
  it('a malformed member / non-array answer is an error (no member is skipped silently)', async () => {
    expect((await rest(() => json(200, [member('100001', []), { user: {}, roles: [] }])).api.listRoleMemberIds!(G, R)).status).toBe('error');
    expect((await rest(() => json(200, [{ user: { id: '100001' } }])).api.listRoleMemberIds!(G, R)).status).toBe('error');
    expect((await rest(() => json(200, { nope: 1 })).api.listRoleMemberIds!(G, R)).status).toBe('error');
  });
  it('a pagination that does not advance is an error; more than 200 pages is INCOMPLETE', async () => {
    expect((await rest(() => json(200, page(0, 1000))).api.listRoleMemberIds!(G, R)).status).toBe('error');          // the same last id again
    let n = 0; const big = rest(() => json(200, page(1000 * ++n, 1000)));
    expect(await big.api.listRoleMemberIds!(G, R)).toEqual({ status: 'incomplete', missing: ['members:page_limit'] });
  });
  it('malformed ids => error without a request', async () => {
    const r = rest(() => json(200, [])); expect((await r.api.listRoleMemberIds!(G, 'x')).status).toBe('error'); expect(r.calls).toHaveLength(0);
  });
});

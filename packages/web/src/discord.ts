/** Ports to Discord's HTTP API. The real implementations use fetch; tests inject fakes. */
import type { Fetched } from '@aon/core';
export interface DiscordUser { id: string; username: string; avatar: string | null }
export interface DiscordGuildInfo { id: string; name: string; icon: string | null; owner: boolean; permissions: string }
export interface DiscordRole { id: string; name: string; position: number; managed: boolean; color: number; permissions: string }

export class DiscordAuthError extends Error { constructor(readonly status: number) { super(`discord auth error ${status}`); } }

export interface DiscordOAuth {
  authorizeUrl(a: { state: string; challenge: string }): string;
  exchangeCode(code: string, verifier: string): Promise<{ accessToken: string }>;
  fetchUser(accessToken: string): Promise<DiscordUser>;
  fetchGuilds(accessToken: string): Promise<DiscordGuildInfo[]>;
}
export interface DiscordBotRest {
  /** Optional diagnostics: the most recent failed call (route, status, classified reason). Present on the real client. */
  lastFailure?(): DiscordFailure | null;
  /** null = could not be read (bot not in guild / missing access / API down). */
  listRoles(guildId: string): Promise<DiscordRole[] | null>;
  botTopRolePosition(guildId: string): Promise<number | null>;
  /** M5c diagnostics: the permissions the bot really has in the server (roles OR-ed, Administrator = everything). null = could not be read. Optional. */
  botPermissions?: ((guildId: string) => Promise<{ administrator: boolean; manageRoles: boolean; manageNicknames: boolean } | null>) | undefined;
  /** Text channels of the server (null = could not be read). Used to choose the verification channel. */
  listChannels(guildId: string): Promise<DiscordChannel[] | null>;
  /** Role ids of one member of the server, read by the bot (never supplied by the browser). null = unknown / not a member / API down: always treated as "no trusted role". */
  memberRoles(guildId: string, userId: string): Promise<string[] | null>;
  /** Names of one Discord user (server nickname when a member, otherwise the account's own names). Optional: absent => names fall back to "unknown user" in the dashboard. */
  userInfo?(guildId: string, userId: string): Promise<DiscordUserLookup>;
  /** Stage 5b WRITE calls (optional: absent => the dashboard offers no role creation / deletion). Never cached; the roles cache of the server is dropped after each. */
  /** Creates a role with NO permissions (not hoisted, not mentionable). Not retried after a timeout / 5xx (it is not idempotent: a retry could create a second role). */
  createRole?(guildId: string, a: { name: string; reason?: string }): Promise<{ ok: true; role: DiscordRole } | DiscordWriteFailure>;
  /** Deletes a role. `alreadyGone` = Discord answered 404 (the role no longer exists). */
  deleteRole?(guildId: string, roleId: string, reason?: string): Promise<{ ok: true; alreadyGone: boolean } | DiscordWriteFailure>;
  /** Ids of ALL members that hold the role. A failed, rate-limited, malformed or truncated read is a NON-ok result, NEVER a short list (needs the Server Members intent). */
  listRoleMemberIds?(guildId: string, roleId: string): Promise<Fetched<string[]>>;
}
export interface DiscordWriteFailure { ok: false; reason: DiscordFailureReason | 'invalid_input' | 'invalid_response'; status: number | null }
/** Result of looking one Discord user up. `missing` = Discord answered "no such user / member"; `unavailable` = could not be read right now (rate limit, outage, no access). */
export interface DiscordUserLookup { state: 'ok' | 'missing' | 'unavailable'; username?: string; globalName?: string | null; nick?: string | null; /** false = not (or no longer) a member of this server */ inGuild?: boolean }
export interface DiscordChannel { id: string; name: string; type: number; position: number }

const API = 'https://discord.com/api/v10';

export function createDiscordOAuth(o: { clientId: string; clientSecret: string; redirectUri: string; fetchImpl?: typeof fetch }): DiscordOAuth {
  const f = o.fetchImpl ?? fetch;
  const get = async <T>(path: string, token: string): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      let status = 0;
      try {
        const r = await f(`${API}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
        if (r.status === 401 || r.status === 403) throw new DiscordAuthError(r.status);
        if (r.ok) return (await r.json()) as T;
        status = r.status;
        if (attempt < 2 && (status === 429 || status >= 500)) { const ra = Number(r.headers?.get?.('retry-after')); await new Promise<void>((res) => setTimeout(res, Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 2000) : 500)); continue; }   // ONE bounded retry
        throw new Error(`discord http ${status}`);
      } catch (e) {
        if (e instanceof DiscordAuthError || attempt >= 2 || status !== 0) throw e;
        await new Promise<void>((res) => setTimeout(res, 300));        // timeout / network error: one retry
      }
    }
  };
  return {
    // No prompt=none: with it Discord answers error=consent_required (no code) for anyone who has not authorized the app
    // yet, so every first-time user would land on /?error=login_failed instead of a consent screen.
    authorizeUrl: ({ state, challenge }) => `https://discord.com/oauth2/authorize?${new URLSearchParams({
      client_id: o.clientId, response_type: 'code', redirect_uri: o.redirectUri, scope: 'identify guilds', state, code_challenge: challenge, code_challenge_method: 'S256',
    })}`,
    async exchangeCode(code, verifier) {
      const r = await f(`${API}/oauth2/token`, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10_000),
        body: new URLSearchParams({ client_id: o.clientId, client_secret: o.clientSecret, grant_type: 'authorization_code', code, redirect_uri: o.redirectUri, code_verifier: verifier }),
      });
      if (!r.ok) throw new DiscordAuthError(r.status);
      const j = (await r.json()) as { access_token?: unknown };
      if (typeof j.access_token !== 'string') throw new DiscordAuthError(502);
      return { accessToken: j.access_token };
    },
    fetchUser: (t) => get<DiscordUser>('/users/@me', t),
    fetchGuilds: (t) => get<DiscordGuildInfo[]>('/users/@me/guilds', t),
  };
}

/** Why a bot REST call produced no data. Logged and exposed to the dashboard so a generic "Discord unavailable" is never the only clue. */
export type DiscordFailureReason = 'rate_limited' | 'bot_unauthorized' | 'bot_no_access' | 'bot_not_in_server' | 'discord_error' | 'timeout' | 'network';
export interface DiscordFailure { path: string; status: number | null; reason: DiscordFailureReason; at: number; attempts: number; retryAfterMs?: number }

/**
 * Bot-token REST client used by the dashboard (roles, channels, member roles). Same contract as before (`null` = could not be read), plus:
 *  - one shared in-flight request per path (a page that asks for the same roles three times in a burst sends ONE request),
 *  - a short fresh cache (10 s) and a last-known-good copy (5 min) served ONLY when a refresh fails,
 *  - one bounded retry for 429 (honouring Retry-After, max 2 s) and for 5xx / timeouts / network errors,
 *  - every failure is classified, logged once (route, status, reason; never the token) and available through `lastFailure()`.
 */
export function createDiscordBotRest(o: { botToken: string; clientId: string; fetchImpl?: typeof fetch; log?: (m: string) => void; now?: () => number; sleep?: (ms: number) => Promise<void>; freshMs?: number; staleMs?: number }): DiscordBotRest & { lastFailure(): DiscordFailure | null } {
  const f = o.fetchImpl ?? fetch; const now = o.now ?? Date.now; const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const freshMs = o.freshMs ?? 3_000; const staleMs = o.staleMs ?? 300_000;
  const cache = new Map<string, { at: number; data: unknown }>(); const inflight = new Map<string, Promise<unknown | null>>();
  let last: DiscordFailure | null = null;
  const classify = (status: number): DiscordFailureReason => (status === 429 ? 'rate_limited' : status === 401 ? 'bot_unauthorized' : status === 404 ? 'bot_not_in_server' : status === 403 ? 'bot_no_access' : 'discord_error');
  const retryAfter = async (r: Response): Promise<number> => {
    const h = Number(r.headers?.get?.('retry-after')); if (Number.isFinite(h) && h > 0) return Math.min(h * 1000, 2000);
    try { const j = (await r.clone().json()) as { retry_after?: unknown }; if (typeof j.retry_after === 'number') return Math.min(j.retry_after * 1000, 2000); } catch { /* no body */ }
    return 1000;
  };
  async function fetchOnce<T>(path: string): Promise<{ data: T } | { fail: DiscordFailure }> {
    let attempts = 0;
    for (;;) {
      attempts++;
      let status: number | null = null; let reason: DiscordFailureReason; let wait = 300;
      try {
        const r = await f(`${API}${path}`, { headers: { authorization: `Bot ${o.botToken}` }, signal: AbortSignal.timeout(10_000) });
        if (r.ok) return { data: (await r.json()) as T };
        status = r.status; reason = classify(r.status); if (r.status === 429) wait = await retryAfter(r);
      } catch (e) { reason = (e as { name?: string })?.name === 'TimeoutError' || (e as { name?: string })?.name === 'AbortError' ? 'timeout' : 'network'; }
      const retryable = reason === 'rate_limited' || reason === 'discord_error' || reason === 'timeout' || reason === 'network';
      if (retryable && attempts < 2) { await sleep(wait); continue; }
      return { fail: { path, status, reason, at: now(), attempts, ...(reason === 'rate_limited' ? { retryAfterMs: wait } : {}) } };
    }
  }
  const SNOWFLAKE = /^\d{5,25}$/;
  const invalidateRoles = (g: string) => { const k = `/guilds/${g}/roles`; cache.delete(k); inflight.delete(k); };
  /** A mutating call. Retried ONCE, and only when that is safe: HTTP 429 (Discord rejected it before acting) always; timeout / network / 5xx only for idempotent calls. Never touches `lastFailure()`. */
  async function writeOnce(method: 'POST' | 'DELETE', path: string, body: unknown, reason: string | undefined, idempotent: boolean): Promise<{ ok: true; status: number; data: unknown } | DiscordWriteFailure> {
    let attempts = 0;
    for (;;) {
      attempts++;
      let status: number | null = null; let why: DiscordFailureReason; let wait = 300;
      try {
        const headers: Record<string, string> = { authorization: `Bot ${o.botToken}` };
        if (body !== undefined) headers['content-type'] = 'application/json';
        if (reason) headers['x-audit-log-reason'] = encodeURIComponent(reason.slice(0, 400));
        const r = await f(`${API}${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10_000) });
        if (r.ok) { let data: unknown = null; if (r.status !== 204) { try { data = await r.json(); } catch { return { ok: false, reason: 'invalid_response', status: r.status }; } } return { ok: true, status: r.status, data }; }
        status = r.status; why = classify(r.status); if (r.status === 429) wait = await retryAfter(r);
        if (r.status === 404 && method === 'DELETE') return { ok: true, status: 404, data: null };
      } catch (e) { why = (e as { name?: string })?.name === 'TimeoutError' || (e as { name?: string })?.name === 'AbortError' ? 'timeout' : 'network'; }
      const safe = why === 'rate_limited' || (idempotent && (why === 'discord_error' || why === 'timeout' || why === 'network'));
      if (safe && attempts < 2) { await sleep(wait); continue; }
      o.log?.(`discord bot REST failed: ${method} ${path.replace(/\/roles\/\d+/, '/roles/:id')} reason=${why} status=${status ?? '-'} attempts=${attempts}`);
      return { ok: false, reason: why, status };
    }
  }
  const get = <T,>(path: string): Promise<T | null> => {
    const hit = cache.get(path);
    if (hit && now() - hit.at < freshMs) return Promise.resolve(hit.data as T);
    const running = inflight.get(path); if (running) return running as Promise<T | null>;
    const p = (async (): Promise<T | null> => {
      const res = await fetchOnce<T>(path);
      if ('data' in res) { cache.set(path, { at: now(), data: res.data }); if (cache.size > 500) for (const [k, v] of cache) if (now() - v.at > staleMs) cache.delete(k); return res.data; }
      last = res.fail;
      o.log?.(`discord bot REST failed: GET ${path.replace(/\/members\/\d+/, '/members/:id')} reason=${res.fail.reason} status=${res.fail.status ?? '-'} attempts=${res.fail.attempts}${res.fail.retryAfterMs ? ` retryAfterMs=${res.fail.retryAfterMs}` : ''}`);
      const stale = cache.get(path);
      if (stale && now() - stale.at < staleMs && res.fail.reason !== 'bot_not_in_server' && res.fail.reason !== 'bot_unauthorized') return stale.data as T;   // last-known-good, only when a refresh failed transiently
      return null;
    })().finally(() => { inflight.delete(path); });
    inflight.set(path, p); return p;
  };
  return {
    lastFailure: () => last,
    listRoles: (g) => get<DiscordRole[]>(`/guilds/${g}/roles`),
    async createRole(g, a) {
      const name = a.name.replace(/\s+/g, ' ').trim();
      if (!SNOWFLAKE.test(g) || name.length < 1 || name.length > 100) return { ok: false, reason: 'invalid_input', status: null };
      const res = await writeOnce('POST', `/guilds/${g}/roles`, { name, permissions: '0', hoist: false, mentionable: false }, a.reason, false);
      invalidateRoles(g);
      if (!res.ok) return res;
      const r = res.data as Partial<DiscordRole> | null;
      if (!r || typeof r.id !== 'string' || !SNOWFLAKE.test(r.id)) { o.log?.(`discord bot REST: createRole answered without a usable role id (guild ${g})`); return { ok: false, reason: 'invalid_response', status: res.status }; }
      return { ok: true, role: { id: r.id, name: typeof r.name === 'string' ? r.name : name, position: typeof r.position === 'number' ? r.position : 0, managed: r.managed === true, color: typeof r.color === 'number' ? r.color : 0, permissions: typeof r.permissions === 'string' ? r.permissions : '0' } };
    },
    async deleteRole(g, roleId, reason) {
      if (!SNOWFLAKE.test(g) || !SNOWFLAKE.test(roleId)) return { ok: false, reason: 'invalid_input', status: null };
      const res = await writeOnce('DELETE', `/guilds/${g}/roles/${roleId}`, undefined, reason, true);
      invalidateRoles(g);
      return res.ok ? { ok: true, alreadyGone: res.status === 404 } : res;
    },
    async listRoleMemberIds(g, roleId): Promise<Fetched<string[]>> {
      if (!SNOWFLAKE.test(g) || !SNOWFLAKE.test(roleId)) return { status: 'error', message: 'invalid id' };
      const ids: string[] = []; let after = '0';
      for (let page = 0; page < 200; page++) {                                         // 200 x 1000 members; beyond that the read is declared incomplete
        const res = await fetchOnce<unknown>(`/guilds/${g}/members?limit=1000&after=${after}`);
        if ('fail' in res) return res.fail.reason === 'rate_limited' ? { status: 'rate_limited', ...(res.fail.retryAfterMs ? { retryAfterMs: res.fail.retryAfterMs } : {}) } : { status: 'error', message: `members read failed: ${res.fail.reason} (${res.fail.status ?? '-'})` };
        if (!Array.isArray(res.data)) return { status: 'error', message: 'members read: unexpected response' };
        let lastId = after;
        for (const m of res.data as { user?: { id?: unknown }; roles?: unknown }[]) {
          const id = m?.user?.id;
          if (typeof id !== 'string' || !SNOWFLAKE.test(id) || !Array.isArray(m.roles)) return { status: 'error', message: 'members read: malformed member' };   // never skip a member silently
          if ((m.roles as unknown[]).includes(roleId)) ids.push(id);
          lastId = id;
        }
        if (res.data.length < 1000) return { status: 'ok', data: ids };
        if (lastId === after) return { status: 'error', message: 'members read: pagination did not advance' };
        after = lastId;
      }
      return { status: 'incomplete', missing: ['members:page_limit'] };
    },
    /** Quiet by design: a user who left the server (404) is an ordinary answer here, so it must NOT touch `lastFailure()` (which would make the dashboard report "bot not in server"). */
    async userInfo(g, u): Promise<DiscordUserLookup> {
      if (!/^\d{5,25}$/.test(g) || !/^\d{5,25}$/.test(u)) return { state: 'missing' };
      const m = await fetchOnce<{ nick?: string | null; user?: { username?: string; global_name?: string | null } }>(`/guilds/${g}/members/${u}`);
      if ('data' in m && typeof m.data.user?.username === 'string') return { state: 'ok', username: m.data.user.username, globalName: m.data.user.global_name ?? null, nick: m.data.nick ?? null, inGuild: true };
      if ('fail' in m && m.fail.status !== 404) return { state: 'unavailable' };
      const us = await fetchOnce<{ username?: string; global_name?: string | null }>(`/users/${u}`);
      if ('data' in us) return typeof us.data.username === 'string' ? { state: 'ok', username: us.data.username, globalName: us.data.global_name ?? null, nick: null, inGuild: false } : { state: 'missing' };
      return us.fail.status === 404 ? { state: 'missing' } : { state: 'unavailable' };
    },
    async memberRoles(g, u) { const m = await get<{ roles?: unknown }>(`/guilds/${g}/members/${u}`); return m && Array.isArray(m.roles) ? m.roles.filter((x): x is string => typeof x === 'string') : null; },
    async listChannels(g) { const r = await get<{ id: string; name: string; type: number; position?: number }[]>(`/guilds/${g}/channels`); return r ? r.map((c) => ({ id: c.id, name: c.name, type: c.type, position: c.position ?? 0 })) : null; },
    async botPermissions(g) {
      const [roles, me] = await Promise.all([get<DiscordRole[]>(`/guilds/${g}/roles`), get<{ roles: string[] }>(`/guilds/${g}/members/${o.clientId}`)]);
      if (!roles || !me) return null;
      const mine = new Set([g, ...me.roles]);               // @everyone (its id equals the server id) plus the bot's roles
      let bits = 0n; for (const r of roles) if (mine.has(r.id)) { try { bits |= BigInt(r.permissions); } catch { /* unreadable bitfield: ignore */ } }
      const admin = (bits & 0x8n) !== 0n;
      return { administrator: admin, manageRoles: admin || (bits & 0x10000000n) !== 0n, manageNicknames: admin || (bits & 0x8000000n) !== 0n };
    },
    async botTopRolePosition(g) {
      const [roles, me] = await Promise.all([get<DiscordRole[]>(`/guilds/${g}/roles`), get<{ roles: string[] }>(`/guilds/${g}/members/${o.clientId}`)]);   // the roles request is shared with listRoles (single flight)
      if (!roles || !me) return null;
      const mine = new Set(me.roles);
      return roles.filter((r) => mine.has(r.id)).reduce((hi, r) => Math.max(hi, r.position), 0);
    },
  };
}

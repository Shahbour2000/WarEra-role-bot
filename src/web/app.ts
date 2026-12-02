import Fastify, { FastifyInstance, FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { DashboardSession, GuildAccess, SessionStore } from './sessions.js';

export interface DashboardConfig {
  clientId: string; clientSecret: string; redirectUri: string; sessionSecret: string; appBaseUrl: string;
  botToken: string; secureCookies: boolean; sessionTtlMs?: number;
}
export interface GuildConfigStore { get(guildId: string): Promise<{ locale: 'en' | 'ar' }>; setLocale(guildId: string, locale: 'en' | 'ar', actorId: string): Promise<void> }
export interface DashboardDeps { config: DashboardConfig; sessions: SessionStore; guildConfig: GuildConfigStore; fetcher?: typeof fetch; authorizeGuild?: (session: DashboardSession, guildId: string) => Promise<boolean> }
const tokenSchema = z.object({ access_token: z.string(), token_type: z.string() });
const discordUserSchema = z.object({ id: z.string(), username: z.string() }).passthrough();
const guildListSchema = z.array(z.object({ id: z.string(), name: z.string(), owner: z.boolean().optional(), permissions: z.string() }).passthrough());
const MANAGE_GUILD = 1n << 5n;
const ADMINISTRATOR = 1n << 3n;
const cookieName = 'warera_session';
const stateCookie = 'warera_oauth_state';

export function createDashboardApp(deps: DashboardDeps): FastifyInstance {
  const app = Fastify({ logger: false, trustProxy: false });
  const fetcher = deps.fetcher ?? fetch;
  const authorizationCache = new Map<string, { allowed: boolean; expiresAt: number }>();
  const authorizeGuild = deps.authorizeGuild ?? (async (session: DashboardSession, guildId: string) => {
    const key = `${session.discordUserId}:${guildId}`; const cached = authorizationCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.allowed;
    const allowed = await liveCanManageGuild(deps.config, session.discordUserId, guildId, fetcher);
    authorizationCache.set(key, { allowed, expiresAt: Date.now() + 30_000 });
    return allowed;
  });
  const ttl = deps.config.sessionTtlMs ?? 6 * 60 * 60 * 1000;
  app.register(cookie, { secret: deps.config.sessionSecret, hook: 'onRequest' });

  app.get('/', async (_req, reply) => reply.type('text/html; charset=utf-8').send(homeHtml()));
  app.get('/auth/login', async (_req, reply) => {
    const state = randomBytes(24).toString('base64url');
    reply.setCookie(stateCookie, state, { httpOnly: true, sameSite: 'lax', secure: deps.config.secureCookies, path: '/', signed: true, maxAge: 600 });
    const url = new URL('https://discord.com/oauth2/authorize');
    url.searchParams.set('client_id', deps.config.clientId); url.searchParams.set('redirect_uri', deps.config.redirectUri);
    url.searchParams.set('response_type', 'code'); url.searchParams.set('scope', 'identify guilds'); url.searchParams.set('state', state);
    return reply.redirect(url.toString());
  });
  app.get<{ Querystring: { code?: string; state?: string } }>('/auth/callback', async (req, reply) => {
    const cookie = req.unsignCookie(req.cookies[stateCookie] ?? '');
    reply.clearCookie(stateCookie, { path: '/' });
    if (!cookie.valid || !req.query.code || !req.query.state || !safeEqual(cookie.value, req.query.state)) return reply.code(400).send({ error: 'oauth_state_invalid' });
    try {
      const tokenResponse = await fetcher('https://discord.com/api/v10/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: deps.config.clientId, client_secret: deps.config.clientSecret, grant_type: 'authorization_code', code: req.query.code, redirect_uri: deps.config.redirectUri }) });
      if (!tokenResponse.ok) return reply.code(502).send({ error: 'oauth_exchange_failed' });
      const token = tokenSchema.safeParse(await tokenResponse.json());
      if (!token.success) return reply.code(502).send({ error: 'oauth_token_invalid' });
      const headers = { authorization: `${token.data.token_type} ${token.data.access_token}` };
      const userResponse = await fetcher('https://discord.com/api/v10/users/@me', { headers });
      const user = discordUserSchema.safeParse(await userResponse.json());
      const guildResponse = await fetcher('https://discord.com/api/v10/users/@me/guilds', { headers });
      const guilds = guildListSchema.safeParse(await guildResponse.json());
      if (!userResponse.ok || !guildResponse.ok || !user.success || !guilds.success) return reply.code(502).send({ error: 'oauth_profile_unavailable' });
      const access: GuildAccess[] = guilds.data.filter(g => canManageGuild(g)).map(g => ({ id: g.id, name: g.name, owner: g.owner ?? false, permissions: g.permissions }));
      const sessionToken = randomBytes(32).toString('base64url');
      const session: DashboardSession = { discordUserId: user.data.id, username: user.data.username, csrfToken: randomBytes(24).toString('base64url'), guilds: access, expiresAt: Date.now() + ttl };
      await deps.sessions.put(sessionToken, session);
      reply.setCookie(cookieName, sessionToken, { httpOnly: true, sameSite: 'lax', secure: deps.config.secureCookies, path: '/', signed: true, maxAge: Math.floor(ttl / 1000) });
      return reply.redirect('/dashboard');
    } catch { return reply.code(502).send({ error: 'oauth_provider_unavailable' }); }
  });
  app.get('/dashboard', async (req, reply) => {
    const session = await readSession(req, deps.sessions);
    if (!session) return reply.redirect('/auth/login');
    return reply.type('text/html; charset=utf-8').send(dashboardHtml());
  });
  app.get('/api/csrf', async (req, reply) => {
    const session = await readSession(req, deps.sessions);
    return session ? { csrfToken: session.csrfToken } : reply.code(401).send({ error: 'unauthorized' });
  });
  app.get('/api/guilds', async (req, reply) => {
    const session = await readSession(req, deps.sessions);
    if (!session) return reply.code(401).send({ error: 'unauthorized' });
    const accessible = await Promise.all(session.guilds.map(async g => await authorizeGuild(session, g.id) ? { id: g.id, name: g.name, owner: g.owner } : null));
    return { guilds: accessible.filter((g): g is { id: string; name: string; owner: boolean } => g !== null) };
  });
  app.get<{ Params: { guildId: string } }>('/api/guilds/:guildId/config', async (req, reply) => {
    const session = await readSession(req, deps.sessions);
    if (!session) return reply.code(401).send({ error: 'unauthorized' });
    if (!session.guilds.some(g => g.id === req.params.guildId) || !await authorizeGuild(session, req.params.guildId)) return reply.code(404).send({ error: 'guild_not_available' });
    return { guildId: req.params.guildId, ...(await deps.guildConfig.get(req.params.guildId)) };
  });
  app.put<{ Params: { guildId: string }; Body: { locale?: unknown } }>('/api/guilds/:guildId/config', async (req, reply) => {
    const session = await readSession(req, deps.sessions);
    if (!session) return reply.code(401).send({ error: 'unauthorized' });
    if (!safeEqual(req.headers['x-csrf-token'] ?? '', session.csrfToken)) return reply.code(403).send({ error: 'csrf_invalid' });
    if (!session.guilds.some(g => g.id === req.params.guildId) || !await authorizeGuild(session, req.params.guildId)) return reply.code(404).send({ error: 'guild_not_available' });
    const body = z.object({ locale: z.enum(['en', 'ar']) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'invalid_config' });
    await deps.guildConfig.setLocale(req.params.guildId, body.data.locale, session.discordUserId);
    return { guildId: req.params.guildId, locale: body.data.locale };
  });
  app.post('/auth/logout', async (req, reply) => {
    const session = await readSession(req, deps.sessions);
    if (!session) return reply.code(204).send();
    if (!safeEqual(req.headers['x-csrf-token'] ?? '', session.csrfToken)) return reply.code(403).send({ error: 'csrf_invalid' });
    const raw = req.unsignCookie(req.cookies[cookieName] ?? '');
    if (raw.valid) await deps.sessions.delete(raw.value);
    reply.clearCookie(cookieName, { path: '/' }); return reply.code(204).send();
  });
  return app;
}

async function readSession(req: FastifyRequest, sessions: SessionStore): Promise<DashboardSession | undefined> {
  const parsed = req.unsignCookie(req.cookies[cookieName] ?? '');
  if (!parsed.valid) return undefined;
  const session = await sessions.get(parsed.value);
  return session && session.expiresAt > Date.now() ? session : undefined;
}
function safeEqual(a: string | string[] | undefined, b: string): boolean {
  if (typeof a !== 'string') return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function canManageGuild(guild: z.infer<typeof guildListSchema>[number]): boolean {
  if (guild.owner) return true;
  try { const bits = BigInt(guild.permissions); return (bits & (MANAGE_GUILD | ADMINISTRATOR)) !== 0n; } catch { return false; }
}
export async function liveCanManageGuild(config: DashboardConfig, userId: string, guildId: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const auth = { authorization: `Bot ${config.botToken}` };
  try {
    const guildResponse = await fetcher(`https://discord.com/api/v10/guilds/${guildId}`, { headers: auth });
    if (!guildResponse.ok) return false;
    const guild = z.object({ id: z.string(), owner_id: z.string() }).safeParse(await guildResponse.json());
    if (!guild.success || guild.data.id !== guildId) return false;
    if (guild.data.owner_id === userId) return true;
    const [memberResponse, rolesResponse] = await Promise.all([
      fetcher(`https://discord.com/api/v10/guilds/${guildId}/members/${userId}`, { headers: auth }),
      fetcher(`https://discord.com/api/v10/guilds/${guildId}/roles`, { headers: auth }),
    ]);
    if (!memberResponse.ok || !rolesResponse.ok) return false;
    const member = z.object({ roles: z.array(z.string()) }).safeParse(await memberResponse.json());
    const roles = z.array(z.object({ id: z.string(), permissions: z.string() })).safeParse(await rolesResponse.json());
    if (!member.success || !roles.success) return false;
    const assigned = new Set([guildId, ...member.data.roles]);
    let permissions = 0n;
    for (const role of roles.data) if (assigned.has(role.id)) { try { permissions |= BigInt(role.permissions); } catch { return false; } }
    return (permissions & (MANAGE_GUILD | ADMINISTRATOR)) !== 0n;
  } catch { return false; }
}
function homeHtml(): string { return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>WarEra Role Bot</title><body><main><h1>WarEra Role Bot</h1><p>Manage your WarEra community roles.</p><a href="/auth/login">Continue with Discord</a><button id="lang" type="button">العربية</button></main><script>let lang='en';document.querySelector('#lang').onclick=()=>{lang=lang==='en'?'ar':'en';document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';document.querySelector('h1').textContent=lang==='ar'?'بوت رتب WarEra':'WarEra Role Bot';document.querySelector('p').textContent=lang==='ar'?'إدارة رتب مجتمع WarEra':'Manage your WarEra community roles.';document.querySelector('a').textContent=lang==='ar'?'المتابعة باستخدام Discord':'Continue with Discord';document.querySelector('#lang').textContent=lang==='ar'?'English':'العربية';}</script></body></html>`; }
function dashboardHtml(): string { return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>WarEra dashboard</title><body><main><h1>WarEra Role Bot</h1><button id="lang" type="button">العربية</button><p id="status">Loading your servers…</p><ul id="guilds"></ul><button id="logout" type="button">Log out</button></main><script>let csrf='',lang='en',guildCount=null;const copy={en:{title:'WarEra Role Bot',loading:'Loading your servers…',select:'Select a server you manage.',none:'No manageable servers found.',logout:'Log out',language:'العربية'},ar:{title:'بوت رتب WarEra',loading:'جارٍ تحميل خوادمك…',select:'اختر خادمًا تديره.',none:'لم يتم العثور على خوادم يمكنك إدارتها.',logout:'تسجيل الخروج',language:'English'}};function render(){const t=copy[lang];document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';document.querySelector('h1').textContent=t.title;document.querySelector('#lang').textContent=t.language;document.querySelector('#logout').textContent=t.logout;document.querySelector('#status').textContent=guildCount===null?t.loading:(guildCount?t.select:t.none)}async function load(){const c=await fetch('/api/csrf');if(!c.ok){location.href='/auth/login';return}csrf=(await c.json()).csrfToken;const r=await fetch('/api/guilds');if(!r.ok){location.href='/auth/login';return}const d=await r.json();guildCount=d.guilds.length;for(const g of d.guilds){const li=document.createElement('li');li.textContent=g.name;document.querySelector('#guilds').append(li)}render()}document.querySelector('#lang').onclick=()=>{lang=lang==='en'?'ar':'en';render()};document.querySelector('#logout').onclick=async()=>{await fetch('/auth/logout',{method:'POST',headers:{'x-csrf-token':csrf}});location.href='/'};render();load();</script></body></html>`; }

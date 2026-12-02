import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDashboardApp } from '../src/web/app.js';
import { MemorySessionStore } from '../src/web/sessions.js';

const config = { clientId: 'client', clientSecret: 'secret', redirectUri: 'http://localhost:3000/auth/callback', sessionSecret: 'a'.repeat(48), appBaseUrl: 'http://localhost:3000', botToken: 'bot-token', secureCookies: false };
describe('dashboard authentication and guild isolation', () => {
  const apps: Array<Awaited<ReturnType<typeof createDashboardApp>>> = [];
  afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });
  it('checks OAuth state, guild permissions, CSRF and guild scope', async () => {
    const store = new MemorySessionStore(); const setLocale = vi.fn(async () => undefined);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'access', token_type: 'Bearer' }))
      .mockResolvedValueOnce(Response.json({ id: 'discord-user', username: 'tester' }))
      .mockResolvedValueOnce(Response.json([
        { id: 'g1', name: 'Allowed', owner: false, permissions: '32' },
        { id: 'g2', name: 'Denied', owner: false, permissions: '0' },
      ]));
    const app = createDashboardApp({ config, sessions: store, fetcher, authorizeGuild: async (_session, id) => id === 'g1', guildConfig: { get: async () => ({ locale: 'en' }), setLocale } }); apps.push(app);
    const login = await app.inject({ method: 'GET', url: '/auth/login' });
    const location = new URL(login.headers.location!);
    const state = location.searchParams.get('state')!;
    const stateSetCookie = login.headers['set-cookie']!;
    const stateCookie = (Array.isArray(stateSetCookie) ? stateSetCookie[0]! : stateSetCookie).split(';')[0]!;
    const callback = await app.inject({ method: 'GET', url: `/auth/callback?code=authcode&state=${state}`, headers: { cookie: stateCookie } });
    expect(callback.statusCode).toBe(302);
    const sessionSetCookie = callback.headers['set-cookie']!;
    const sessionCookie = (Array.isArray(sessionSetCookie) ? sessionSetCookie.find(x => x.startsWith('warera_session='))! : sessionSetCookie).split(';')[0]!;
    const guilds = await app.inject({ method: 'GET', url: '/api/guilds', headers: { cookie: sessionCookie } });
    expect(guilds.json().guilds.map((g: { id: string }) => g.id)).toEqual(['g1']);
    const csrf = (await app.inject({ method: 'GET', url: '/api/csrf', headers: { cookie: sessionCookie } })).json().csrfToken;
    expect((await app.inject({ method: 'PUT', url: '/api/guilds/g1/config', headers: { cookie: sessionCookie }, payload: { locale: 'ar' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: '/api/guilds/g2/config', headers: { cookie: sessionCookie, 'x-csrf-token': csrf }, payload: { locale: 'ar' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: '/api/guilds/g1/config', headers: { cookie: sessionCookie, 'x-csrf-token': csrf }, payload: { locale: 'ar' } })).statusCode).toBe(200);
    expect(setLocale).toHaveBeenCalledWith('g1', 'ar', 'discord-user');
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' });
  });
  it('rejects an invalid OAuth state', async () => {
    const app = createDashboardApp({ config, sessions: new MemorySessionStore(), fetcher: fetch, guildConfig: { get: async () => ({ locale: 'en' }), setLocale: async () => undefined } }); apps.push(app);
    expect((await app.inject({ method: 'GET', url: '/auth/callback?code=bad&state=bad' })).statusCode).toBe(400);
  });
});

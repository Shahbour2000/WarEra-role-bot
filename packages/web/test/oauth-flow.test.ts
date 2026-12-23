/** The REAL Discord OAuth adapter driven through the real routes; only Discord's HTTP endpoints are simulated. */
import { describe, expect, it } from 'vitest';
import { createDiscordOAuth } from '../src/discord.js';
import { ADMIN, guildInfo, makeApp } from './harness.js';

describe('login through the real OAuth adapter', () => {
  it.each([['an administrator', ADMIN, ['100000001'], 200], ['an ordinary member', '0', [], 403]] as const)('%s', async (_who, permissions, visible, settingsStatus) => {
    const calls: Array<{ url: string; body?: string | undefined; auth?: string | undefined }> = [];
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
    const fetchImpl = (async (url: string, init: RequestInit = {}) => {
      calls.push({ url: String(url), body: init.body?.toString(), auth: (init.headers as Record<string, string> | undefined)?.['authorization'] });
      if (String(url).endsWith('/oauth2/token')) return json({ access_token: 'tok' });
      if (String(url).endsWith('/users/@me')) return json({ id: '42', username: 'u' });
      return json([guildInfo('100000001', permissions)]);
    }) as typeof fetch;
    const c = await makeApp({ guilds: ['100000001'], deps: { oauth: createDiscordOAuth({ clientId: 'cid', clientSecret: 'sec', redirectUri: 'https://x.example/auth/callback', fetchImpl }) } });

    const start = await c.app.inject({ method: 'GET', url: '/auth/login' });
    const to = new URL(start.headers['location'] as string);
    expect(to.searchParams.get('scope')).toBe('identify guilds');
    const back = await c.app.inject({ method: 'GET', url: `/auth/callback?code=abc&state=${to.searchParams.get('state')}`, cookies: { aon_oauth: start.cookies.find((x) => x.name === 'aon_oauth')!.value } });
    const session = back.cookies.find((x) => x.name === 'aon_session')!.value;
    expect(calls[0]!.url).toBe('https://discord.com/api/v10/oauth2/token');
    expect(new URLSearchParams(calls[0]!.body).get('code_verifier')).toBeTruthy();

    const guilds = await c.app.inject({ method: 'GET', url: '/api/guilds', cookies: { aon_session: session } });
    expect(guilds.json().guilds.map((g: { id: string }) => g.id)).toEqual(visible);
    const settings = await c.app.inject({ method: 'GET', url: '/api/guilds/100000001/entities/country', cookies: { aon_session: session } });
    expect(settings.statusCode).toBe(settingsStatus);
  });
});

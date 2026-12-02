import { describe, expect, it } from 'vitest';
import { liveCanManageGuild } from '../src/web/app.js';

const config = { clientId: 'c', clientSecret: 's', redirectUri: 'http://localhost/callback', sessionSecret: 'x'.repeat(32), appBaseUrl: 'http://localhost', botToken: 'bot-secret', secureCookies: false };
describe('live Discord guild permission check', () => {
  it('allows guild owner and permission-bearing roles only', async () => {
    const ownerFetch = async (url: string | URL | Request) => Response.json({ id: 'g', owner_id: 'u' });
    expect(await liveCanManageGuild(config, 'u', 'g', ownerFetch)).toBe(true);
    const fetcher = async (url: string | URL | Request) => {
      const target = String(url);
      if (target.endsWith('/guilds/g')) return Response.json({ id: 'g', owner_id: 'someone-else' });
      if (target.endsWith('/members/u')) return Response.json({ roles: ['role-manage'] });
      return Response.json([{ id: 'g', permissions: '0' }, { id: 'role-manage', permissions: '32' }, { id: 'role-deny', permissions: '0' }]);
    };
    expect(await liveCanManageGuild(config, 'u', 'g', fetcher)).toBe(true);
    const denied = async (url: string | URL | Request) => {
      const target = String(url);
      if (target.endsWith('/guilds/g')) return Response.json({ id: 'g', owner_id: 'someone-else' });
      if (target.endsWith('/members/u')) return Response.json({ roles: ['role-deny'] });
      return Response.json([{ id: 'g', permissions: '0' }, { id: 'role-deny', permissions: '0' }]);
    };
    expect(await liveCanManageGuild(config, 'u', 'g', denied)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { WarEraClient } from '../src/api/client.js';
import { SharedRateLimiter } from '../src/api/rate-limiter.js';
import { createInteractionHandler, type BotDatabase, type ReplyPort } from '../src/bot/interaction-handler.js';
import { DiscordRest } from '../src/bot/discord-rest.js';
import type { PlayerProfileRecord } from '../src/db/player-profiles.js';
import type { OrganizationSnapshot } from '../src/domain/organizations.js';
import type { DiscordInteraction } from '../src/bot/commands.js';

const interaction = (name: string, sub: string, option: string, value: string): DiscordInteraction => ({
  id: 'interaction-1', application_id: 'application-1', type: 2, token: 'interaction-token', guild_id: 'guild-1',
  member: { permissions: '32', user: { id: 'reviewer-1' } },
  data: { name, options: [{ name: sub, options: [{ name: option, value }] }] },
});
function harness(route: (procedure: string) => unknown) {
  const order: string[] = []; const replies: string[] = []; const dbWrites: string[] = [];
  const api = new WarEraClient({}, { limiter: new SharedRateLimiter({ limit: 1000 }), fetcher: async input => {
    const url = new URL(String(input)); const procedure = url.pathname.split('/').at(-1)!; order.push(`api:${procedure}`);
    return Response.json({ result: { data: route(procedure) } });
  } });
  const db: BotDatabase = {
    query: async <T>(sql: string) => {
      dbWrites.push(sql);
      const rows = sql.includes('SELECT config') ? [{ config: { community: { kind: 'country', entityId: 'country-a', name: 'Egypt' }, roleMappings: {} } }]
        : sql.includes('SELECT locale') ? [{ locale: 'ar' }] : [];
      return { rows: rows as T[] };
    },
    playerProfiles: { upsert: async (record: PlayerProfileRecord) => { order.push(`saved-profile:${record.player.playerId}`); } } as never,
    organizations: { save: async (snapshot: OrganizationSnapshot) => { order.push(`saved-${snapshot.kind}:${snapshot.id}`); return 1; } } as never,
  };
  const discord: ReplyPort = {
    defer: async () => { order.push('deferred'); },
    reply: async (_interaction, content) => { replies.push(content); },
    editReply: async (_interaction, content) => { replies.push(typeof content==='string'?content:content.content); },
    validateAssignableRole: async () => 'ok',
  };
  return { handler: createInteractionHandler({ api, db, discord }), order, replies, dbWrites };
}

describe('WarEra Discord runtime interactions', () => {
  it('defers, reads and stores a real normalized player profile before replying in Arabic', async () => {
    const h = harness(procedure => procedure === 'user.getUserById'
      ? { _id: 'player-a', username: 'Nile', country: 'country-a', leveling: { level: 7, xp: 90 }, party: null }
      : {});
    await h.handler(interaction('player', 'profile', 'player_id', 'player-a'));
    expect(h.order).toEqual(['deferred', 'api:user.getUserById', 'saved-profile:player-a']);
    expect(h.replies[0]).toContain('Nile'); expect(h.replies[0]).toContain('الدولة: country-a');
    expect(h.replies[0]).toContain('الحزب: لا يوجد');
  });

  it('uses the evidenced search result IDs then fetches the corresponding player profiles', async () => {
    const h = harness(procedure => procedure === 'search.searchAnything'
      ? { userIds: ['player-b'], muIds: [], countryIds: [], regionIds: [], partyIds: [], allianceIds: [], hasData: true }
      : { _id: 'player-b', username: 'Amina' });
    await h.handler(interaction('player', 'search', 'query', 'Amina'));
    expect(h.order).toEqual(['deferred', 'api:search.searchAnything', 'api:user.getUserById', 'saved-profile:player-b']);
    expect(h.replies[0]).toContain('Amina');
  });

  it('shows the WarEra MU owner independently from commanders and managers', async () => {
    const h = harness(procedure => procedure === 'mu.getById'
      ? { _id: 'mu-a', country: 'country-a', user: 'owner-a', members: ['member-a'], roles: { commanders: ['commander-a'], managers: ['manager-a'] } }
      : []);
    await h.handler(interaction('unit', 'info', 'mu_id', 'mu-a'));
    expect(h.order).toContain('saved-mu:mu-a');
    expect(h.replies[0]).toContain('المالك: owner-a'); expect(h.replies[0]).toContain('القادة: commander-a'); expect(h.replies[0]).toContain('المديرون: manager-a');
  });

  it('resolves the selected community and validates/stores a country entity role mapping', async () => {
    const h = harness(procedure => procedure === 'country.getCountryById' ? { _id: 'country-a', name: 'Egypt', code: 'eg' }
      : procedure === 'party.getById' ? { _id: 'party-a', country: 'country-a', name: 'Party' } : {});
    await h.handler({ ...interaction('server', 'community', 'type', 'country'), data: { name: 'server', options: [{ type: 1, name: 'community', options: [{ name: 'type', value: 'country' }, { name: 'entity_id', value: 'country-a' }] }] } });
    expect(h.order).toContain('api:country.getCountryById');
    expect(h.dbWrites.some(sql => sql.includes("'community'"))).toBe(true);
    await h.handler({ ...interaction('role-map', 'set', 'kind', 'party_member'), data: { name: 'role-map', options: [{ type: 1, name: 'set', options: [{ name: 'kind', value: 'party_member' }, { name: 'role', value: 'role-a' }, { name: 'entity_id', value: 'party-a' }] }] } });
    expect(h.order).toContain('api:party.getById');
    expect(h.dbWrites.some(sql => sql.includes("'roleMappings'"))).toBe(true);
    expect(h.replies.at(-1)).toContain('تم حفظ ربط الرول');
  });

  it('registers application commands via a token-authenticated REST request without logging secrets', async () => {
    let capturedUrl = ''; let capturedAuth = ''; let capturedBody = '';
    const rest = new DiscordRest('never-log-this-secret', async (input, init) => {
      capturedUrl = String(input); capturedAuth = new Headers(init?.headers).get('authorization') ?? ''; capturedBody = String(init?.body);
      return Response.json([]);
    });
    await rest.registerCommands('app-1');
    expect(capturedUrl).toContain('/applications/app-1/commands'); expect(capturedAuth).toBe('Bot never-log-this-secret');
    expect(capturedBody).toContain('government'); expect(capturedBody).not.toContain('never-log-this-secret');
  });
});

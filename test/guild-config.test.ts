import { describe, expect, it } from 'vitest';
import { mappingAllowed, mappingKey, parseGuildBotConfig, removeGuildRoleMapping, setGuildCommunity, setGuildRoleMapping } from '../src/bot/guild-config.js';
import { DiscordRest } from '../src/bot/discord-rest.js';

describe('guild community and role mapping configuration', () => {
  it('restricts mapping kinds to their community scope and requires entity scope on country entity roles', () => {
    expect(mappingAllowed('party', 'party_member')).toBe(true);
    expect(mappingAllowed('party', 'unit_owner')).toBe(false);
    expect(mappingAllowed('military_unit', 'unit_owner')).toBe(true);
    expect(mappingAllowed('country', 'party_member')).toBe(false);
    expect(mappingAllowed('country', 'party_member', 'party-1')).toBe(true);
    expect(mappingKey('party_member', 'party-1')).toBe('party_member:party-1');
  });

  it('fails to empty safe config if stored JSON has an invalid community value', () => {
    expect(parseGuildBotConfig({ community: { kind: 'unknown', entityId: 'x', name: 'x' }, roleMappings: { citizen: 'role' } })).toEqual({ roleMappings: {} });
  });

  it('persists community/mapping changes through guild config and writes audit events', async () => {
    const statements: string[] = [];
    const db = { query: async (sql: string) => { statements.push(sql); return {}; } };
    await setGuildCommunity(db, 'guild-1', { kind: 'country', entityId: 'country-1', name: 'Egypt' }, 'admin-1');
    await setGuildRoleMapping(db, 'guild-1', 'citizen:guild', 'role-1', 'admin-1');
    await removeGuildRoleMapping(db, 'guild-1', 'citizen:guild', 'admin-1');
    expect(statements.filter(sql => sql.includes('warera_guilds'))).toHaveLength(3);
    expect(statements.filter(sql => sql.includes('warera_audit_events'))).toHaveLength(3);
  });

  it('rejects managed, privileged and above-bot roles', async () => {
    const validate = async (permissions: string, position: number) => {
      const rest = new DiscordRest('token', async input => {
        const path = new URL(String(input)).pathname;
        if (path === '/api/v10/users/@me') return Response.json({ id: 'bot' });
        if (path.endsWith('/roles')) return Response.json([{ id: 'role', managed: false, permissions, position }, { id: 'bot-role', managed: false, permissions: '0', position: 10 }]);
        return Response.json({ roles: ['bot-role'] });
      });
      return rest.validateAssignableRole('guild', 'role');
    };
    expect(await validate('0', 2)).toBe('ok');
    expect(await validate('8', 2)).toBe('unsafe');
    expect(await validate('0', 11)).toBe('hierarchy');
  });
});

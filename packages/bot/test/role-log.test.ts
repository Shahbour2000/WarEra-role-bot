import { describe, expect, it } from 'vitest';
import { audit, setRoleLog, type Db } from '@aon/db';
import { deliverRoleLogs, type RoleLogPost } from '../src/role-log.js';
import { setup } from '../../sync/test/harness.js';

const later = () => new Date(Date.now() + 60_000);
const change = (db: Db, guildId: string, user: string, added: string[], removed: string[] = []) => audit(db, { guildId, actor: null, action: 'sync.roles_changed', target: user, details: { added, removed } });
const on = (db: Db, guildId: string, enabled = true) => setRoleLog(db, { guildId, enabled, channelId: guildId === 'A' ? '111111' : '222222', actor: '9' });
async function world() {
  const { db } = await setup({ guilds: ['A', 'B'] }); const posts: Parameters<RoleLogPost>[0][] = [];
  const post: RoleLogPost = async (p) => { posts.push(p); };
  return { db, posts, post };
}

describe('role change log delivery', () => {
  it('posts user, role, actor and direction to that server only, once', async () => {
    const { db, posts, post } = await world(); await on(db, 'A');
    await change(db, 'A', '7', ['50'], ['60']); await change(db, 'B', '8', ['70']);
    await deliverRoleLogs(db, post, later()); await deliverRoleLogs(db, post, later());
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ guildId: 'A', channelId: '111111' });
    expect(posts[0]!.embed.description).toContain('<@7> +<@&50> −<@&60> · ');
    expect(posts[0]!.embed.description).not.toContain('<@8>');
  });
  it('a broken channel keeps its changes for the next round and does not stop another server', async () => {
    const { db, posts, post } = await world(); await on(db, 'A'); await on(db, 'B');
    await change(db, 'A', '7', ['50']); await change(db, 'B', '8', ['70']);
    await deliverRoleLogs(db, async (p) => { if (p.guildId === 'A') throw new Error('missing_permissions'); await post(p); }, later());
    expect(posts.map((p) => p.guildId)).toEqual(['B']);
    await deliverRoleLogs(db, post, later());
    expect(posts.map((p) => p.guildId)).toEqual(['B', 'A']);
  });
  it('sends in groups, waits for very fresh rows, and stays silent once switched off', async () => {
    const { db, posts, post } = await world(); await on(db, 'A');
    for (let i = 100; i < 120; i++) await change(db, 'A', String(i), ['50']);
    await deliverRoleLogs(db, post, new Date(Date.now() - 60_000));
    expect(posts).toHaveLength(0);
    await deliverRoleLogs(db, post, later()); await deliverRoleLogs(db, post, later());
    expect(posts.map((p) => p.embed.description!.split('\n').length)).toEqual([15, 5]);
    await on(db, 'A', false); await change(db, 'A', '7', ['50']); await on(db, 'A'); await deliverRoleLogs(db, post, later());
    expect(posts).toHaveLength(2);
  });
});

describe('embassy log delivery', () => {
  it('posts embassy events of that server to its own channel, skipping internal ones, without the role log', async () => {
    const { db, posts, post } = await world();
    await setRoleLog(db, { guildId: 'A', enabled: true, channelId: '333333', actor: '9' }, 'embassies');
    const add = (guildId: string, action: string, target: string, details: Record<string, unknown>) => audit(db, { guildId, actor: action === 'embassy.revoked' ? null : '9', action, target, details });
    await add('A', 'embassy.registered', 'e1', { roleId: '50', channelId: '60' });
    await add('A', 'embassy.panel_updated', 'e1', {}); await add('A', 'embassy.revoked', '7', {}); await add('B', 'embassy.authorized', '8', {});
    await deliverRoleLogs(db, post, later()); await deliverRoleLogs(db, post, later());
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ guildId: 'A', channelId: '333333' });
    const lines = posts[0]!.embed.description!.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('<#60> <@&50> · <@9>');
    expect(lines[1]).toContain('<@7> · ');
  });
});

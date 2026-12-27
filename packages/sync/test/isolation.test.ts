import { describe, expect, it } from 'vitest';
import { syncGuild, syncOneUser } from '../src/index.js';
import { ROLE, link, map, rosterOf, setup } from './harness.js';

describe('server isolation: a manual sync stays in its server', () => {
  it('sync all and sync member change no role, job or link state anywhere else', async () => {
    const h = await setup({ guilds: ['A', 'B'] });
    for (const g of ['A', 'B']) { await map(h.db, g, 'president', ROLE.pres); await link(h.db, g, 'd1', 'p1'); h.discord.give(g, 'd1'); }
    h.game.roster = rosterOf('eg', [{ userId: 'p1', role: 'president' }]);
    const deps = { db: h.db, game: h.game, discord: h.discord };
    const state = async () => (await h.db.query(`SELECT managed_role_ids, last_synced_at FROM account_links WHERE guild_id='B'`)).rows;
    const before = await state();
    await syncGuild(deps, { guildId: 'A', kind: 'all', requestedBy: 'adm' });
    await syncOneUser(deps, 'A', 'd1');
    expect(h.discord.has('A', 'd1').has(ROLE.pres)).toBe(true);
    expect(h.discord.has('B', 'd1').has(ROLE.pres)).toBe(false);
    expect(await state()).toEqual(before);
    expect((await h.db.query(`SELECT 1 FROM sync_jobs WHERE guild_id<>'A'`)).rows).toEqual([]);
  });
});

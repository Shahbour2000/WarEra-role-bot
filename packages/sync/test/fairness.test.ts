import { describe, expect, it } from 'vitest';
import { syncGuild } from '../src/index.js';
import { ROLE, link, profileOf, setup } from './harness.js';

describe('a rate-limited sync never leaves the same members behind (plan section 6, stage 3)', () => {
  it('each run starts with whoever has waited longest, so everyone is reached', async () => {
    const h = await setup();
    // decided from each member's own profile (a proxy citizenship role), so a refused profile means an unsynced member
    await h.db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ('A','proxy_citizen','fr',$1)`, [ROLE.citizen]);
    const ids = Array.from({ length: 8 }, (_, i) => i + 1);
    for (const i of ids) { await link(h.db, 'A', `d${i}`, `p${i}`); h.discord.give('A', `d${i}`); h.game.profiles.set(`p${i}`, profileOf(`p${i}`)); }
    let left = 0;
    const answer = h.game.playerProfile.bind(h.game);
    h.game.playerProfile = async (id: string) => (left-- > 0 ? answer(id) : { status: 'rate_limited' as const });
    for (let run = 0; run < 4; run++) { left = 2; await syncGuild({ db: h.db, game: h.game, discord: h.discord }, { guildId: 'A', kind: 'all', requestedBy: 'adm' }); }
    const missing = (await h.db.query<{ discord_user_id: string }>(`SELECT discord_user_id FROM account_links WHERE last_synced_at IS NULL`)).rows;
    expect(missing).toEqual([]);
  });
});

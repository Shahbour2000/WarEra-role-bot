import { describe, expect, it } from 'vitest';
import { cancelSyncJob, listSyncJobs, updateGuildSettings } from '@aon/db';
import { syncGuild } from '@aon/sync';
import { createRotation, schedulerTick } from '../src/scheduler.js';
import { ROLE, link, profileOf, setup } from '../../sync/test/harness.js';

const T0 = new Date(); const DUE = new Date(T0.getTime() + 6 * 3_600_000);

/** Two due servers: A is large, B is small and has the later id, so without turns it would wait for all of A. */
async function world(a = 35, b = 3) {
  const h = await setup({ guilds: ['A', 'B'] }); const reads: string[] = [];
  for (const [g, n] of [['A', a], ['B', b]] as const) {
    await h.db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ($1,'proxy_citizen','fr',$2)`, [g, ROLE.citizen]);
    for (let i = 1; i <= n; i++) { const p = `${g}${i}`; await link(h.db, g, `${g}-d${i}`, p); h.discord.give(g, `${g}-d${i}`); h.game.profiles.set(p, profileOf(p)); }
    await updateGuildSettings(h.db, g, { auto_sync_enabled: true, sync_interval_minutes: 360 }, 'adm', T0);
  }
  const answer = h.game.playerProfile.bind(h.game);
  h.game.playerProfile = async (id: string) => { reads.push(id); return answer(id); };
  const run = (guildId: string, yieldTurn: () => Promise<void>) => syncGuild({ db: h.db, game: h.game, discord: h.discord }, { guildId, kind: 'scheduled', requestedBy: null, yieldTurn });
  const job = async (g: string) => (await listSyncJobs(h.db, g, 5))[0]!;
  return { h, reads, run, job };
}

describe('servers take turns (plan section 6, stage 3)', () => {
  it('a small server finishes while a large one is still running, and both finish completely', async () => {
    const { h, reads, run, job } = await world();
    expect(await schedulerTick(h.db, DUE, run)).toEqual(['A', 'B']);
    expect(reads.indexOf('B3')).toBeLessThan(reads.indexOf('A35'));
    expect(reads.filter((p) => p.startsWith('B')).length).toBeGreaterThanOrEqual(3);
    for (const [g, n] of [['A', 35], ['B', 3]] as const) expect(await job(g)).toMatchObject({ status: 'succeeded', counts: { processed: n, notProcessed: 0 } });
  });
  it('a run cancelled while waiting for its turn stops there; the other server is not touched', async () => {
    const { h, run, job } = await world(25, 25);
    let turns = 0;
    await schedulerTick(h.db, DUE, (g, yieldTurn) => run(g, async () => { if (g === 'A' && ++turns === 2) await cancelSyncJob(h.db, 'A', 'adm'); await yieldTurn(); }));
    expect((await job('A')).status).toBe('cancelled');
    expect(await job('B')).toMatchObject({ status: 'succeeded', counts: { processed: 25 } });
  });
  it('a server that falls due during a long run joins the line; one already in the line is not added twice', async () => {
    const rotation = createRotation(); const order: string[] = [];
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    const work = (id: string, turns: number) => async (next: () => Promise<void>) => { for (let t = 1; t <= turns; t++) { order.push(`${id}${t}`); if (id === 'A' && t === 1) await gate; if (t < turns) await next(); } };
    const a = rotation.join('A', work('A', 4));
    const b = rotation.join('B', work('B', 2));
    await rotation.join('A', work('A', 4));
    release(); await Promise.all([a, b]);
    expect(order).toEqual(['A1', 'B1', 'A2', 'B2', 'A3', 'A4']);
  });
  it('a failing server gives up its turn', async () => {
    const rotation = createRotation(); let ran = false;
    const bad = rotation.join('A', async () => { throw new Error('boom'); });
    const good = rotation.join('B', async () => { ran = true; });
    await expect(bad).rejects.toThrow('boom'); await good;
    expect(ran).toBe(true);
  });
});

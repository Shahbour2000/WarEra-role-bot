/** Plan section 6, stage 3, acceptance: 1000 members stay under 80 game requests a minute and nobody is forgotten.
 *  Real engine + WarEra client + its limiter, against a fake WarEra server on a fake clock. */
import { describe, expect, it } from 'vitest';
import { updateGuildSettings } from '@aon/db';
import { syncGuild } from '@aon/sync';
import { link, map, setup, ROLE } from '../../sync/test/harness.js';
import { WareraClient } from '../src/client.js';
import { WareraGame } from '../src/warera-game.js';
import { ID, body, fakeClock, fixture, json, ok, server, trpcError } from './helpers.js';

const userLite = fixture('001').response.body as any;
const sample = json('skills_sample.json').items[0] as { leveling: unknown; skills: unknown };
const PROXY = ID(5000), MU = [ID(9000), ID(9001)];
const members = Array.from({ length: 1000 }, (_, i) => i + 1);
const holdsRole = (i: number) => i % 2 === 1;                 // odd players have the proxy nationality

/** `allow`: requests the game answers before it starts refusing with a long Retry-After (a cut-off run). */
async function world() {
  const h = await setup(); await updateGuildSettings(h.db, 'A', { country_id: ID(4000), unit_id: MU[0]!, modules: { government: true, party: false, unit: true, alliance: false, ranks: false } }, null);
  await h.db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ('A','proxy_citizen',$1,$2)`, [PROXY, ROLE.citizen]);
  await map(h.db, 'A', 'build_war', ROLE.pres); await map(h.db, 'A', 'build_eco', ROLE.vice); await map(h.db, 'A', 'unit_member', ROLE.econ, MU[0]!);
  for (const i of members) { await link(h.db, 'A', `d${i}`, ID(i)); h.discord.give('A', `d${i}`); }
  const k = fakeClock(); const muOf = (id: string) => MU[parseInt(id, 16) % 2]!;
  const s = server({
    'user.getUserLite': (i) => ok({ ...userLite.result.data, _id: i.userId, username: 'Somebody', mu: muOf(i.userId), country: holdsRole(parseInt(i.userId, 16)) ? PROXY : ID(4000) }),
    'user.getUserSkills': (i) => ok({ _id: i.userId, leveling: sample.leveling, skills: sample.skills }),
    'party.getManyPaginated': () => ok({ items: [] }),
    'mu.getById': (i) => ok({ _id: i.muId, name: 'Unit', user: ID(9999), members: members.map((n) => ID(n)).filter((id) => muOf(id) === i.muId), roles: { commanders: [], managers: [] } }),
  }); s.setClock(k.now);
  const gate = { allow: Infinity };
  const fetchImpl = (async (url: string | URL | Request) => (gate.allow-- > 0 ? s.fn(url) : body(trpcError(429, 'TOO_MANY_REQUESTS', 'slow down'), 429, { 'retry-after': '120' }))) as typeof fetch;
  const game = new WareraGame(new WareraClient({ fetchImpl, now: k.now, sleep: k.sleep, random: () => 0.5, maxRetries: 0 }));
  const run = () => syncGuild({ db: h.db, game, discord: h.discord }, { guildId: 'A', kind: 'scheduled', requestedBy: null });
  /** The most requests sent inside any 60-second window. */
  const peak = () => s.log.reduce((max, x, i) => { let n = i; while (n < s.log.length && s.log[n]!.at - x.at < 60_000) n++; return Math.max(max, n - i); }, 0);
  const without = () => members.filter((i) => h.discord.has('A', `d${i}`).has(ROLE.citizen) !== holdsRole(i));
  const seen = () => new Set(s.log.filter((x) => x.procs[0] === 'user.getUserLite').flatMap((x) => x.inputs.map((input) => input.userId as string)));
  return { h, k, s, gate, run, peak, without, seen };
}

describe('acceptance: 1000 members', () => {
  it('a first run and a later run process everyone, under 80 requests in any minute', async () => {
    const w = await world();
    for (const label of ['first', 'later']) {
      w.k.c.t += 6 * 3_600_000; w.s.log.length = 0;
      const r = await w.run();
      expect(r.ok && r.status, label).toBe('succeeded');
      expect(r.ok && r.counts, label).toMatchObject({ processed: 1000, notProcessed: 0, failed: 0 });
      expect(w.peak(), label).toBeLessThanOrEqual(80);
      expect(w.seen().size, label).toBe(1000);
      expect(w.without(), label).toEqual([]);
    }
  }, 240_000);

  it('runs that are cut off by the game still reach every member', async () => {
    const w = await world(); let runs = 0;
    while (w.without().length > 0 && runs < 20) {
      runs++; w.k.c.t += 30 * 60_000; w.gate.allow = 150;
      const before = w.without().length; const r = await w.run();
      expect(w.without().length).toBeLessThan(before);               // each run moves on instead of starting over
    }
    expect(w.without()).toEqual([]);
    expect(runs).toBeGreaterThan(1);                                  // the cut did happen
    expect(w.peak()).toBeLessThanOrEqual(80);
  }, 240_000);
});

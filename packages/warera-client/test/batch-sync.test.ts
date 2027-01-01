/** Plan section 6, stage 3: after the first member, a guild sync reads players 10 per request. Real engine + WarEra client against a fake WarEra server. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { updateGuildSettings } from '@aon/db';
import { syncGuild } from '@aon/sync';
import { link, map, setup, ROLE } from '../../sync/test/harness.js';
import { WareraClient } from '../src/client.js';
import { WareraGame } from '../src/warera-game.js';
import { ID, fakeClock, fixture, ok, server } from './helpers.js';

const userLite = fixture('001').response.body as any;
const PROXY = ID(500);
const users = Array.from({ length: 25 }, (_, i) => i + 1);

async function env(o: { batched?: boolean; refuseBatches?: boolean } = {}) {
  const h = await setup(); await updateGuildSettings(h.db, 'A', { country_id: ID(400), modules: { government: true, party: false, unit: false, alliance: false, ranks: false } }, null);
  // inserted directly: proxy mappings have their own write path, not `addRoleMapping`
  await h.db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ('A','proxy_citizen',$1,$2)`, [PROXY, ROLE.citizen]);
  for (const i of users) { await link(h.db, 'A', `d${i}`, ID(i)); h.discord.give('A', `d${i}`); }
  const k = fakeClock();
  // odd players hold the proxy nationality, even ones do not: the roles must come out the same with and without batching
  const s = server({ 'party.getManyPaginated': () => ok({ items: [] }), 'user.getUserLite': (i) => ok({ ...userLite.result.data, _id: i.userId, username: 'Somebody', country: parseInt(i.userId, 16) % 2 ? PROXY : ID(400) }) }); s.setClock(k.now);
  let refused = 0;
  const fetchImpl = (async (url: string | URL | Request) => {
    if (o.refuseBatches && String(url).includes('batch=1')) { refused++; return new Response('', { status: 429, headers: { 'retry-after': '20' } }); }
    return s.fn(url);
  }) as typeof fetch;
  const client = new WareraClient({ fetchImpl, now: k.now, sleep: k.sleep, random: () => 0.5, maxRetries: 0 });
  const game = new WareraGame(client);
  if (o.batched === false) (game as { prefetchPlayers?: unknown }).prefetchPlayers = undefined;
  // after a refusal the block passes before the next member is read, so the run can finish
  const discord = h.discord; const read = discord.getMemberRoles.bind(discord);
  discord.getMemberRoles = async (g, u) => { if (refused) k.c.t += 30_000; return read(g, u); };
  const run = () => syncGuild({ db: h.db, game, discord }, { guildId: 'A', kind: 'all', requestedBy: 'adm' });
  const roles = () => users.map((i) => [...discord.has('A', `d${i}`)].join());
  const playerReads = () => s.log.filter((x) => x.procs[0] === 'user.getUserLite').map((x) => x.procs.length);
  return { run, roles, playerReads, refused: () => refused };
}

describe('player reads in a guild sync', () => {
  it('25 members: 4 requests instead of 25, the same roles', async () => {
    const before = await env({ batched: false }); await before.run();
    const after = await env(); const r = await after.run();
    expect(before.playerReads()).toEqual(Array(25).fill(1));
    expect(after.playerReads()).toEqual([1, 10, 10, 4]);
    expect(after.roles()).toEqual(before.roles());
    expect(after.roles().filter((x) => x === ROLE.citizen).length).toBe(13);
    expect(r.ok && r.counts.processed).toBe(25);
  });
  it('a batch refused for the request limit: no more batches in this run, one member at a time', async () => {
    const e = await env({ refuseBatches: true }); const r = await e.run();
    expect(e.refused()).toBe(1);
    expect(e.playerReads()).toEqual(Array(25).fill(1));
    expect(e.roles().filter((x) => x === ROLE.citizen).length).toBe(13);
    expect(r.ok && r.status).toBe('succeeded');
  });
});

const MU = [ID(900), ID(901)];
const skills = (fixtureSkills() as { leveling: unknown; skills: unknown });
function fixtureSkills() { return JSON.parse(readFileSync(new URL('./fixtures/skills_sample.json', import.meta.url), 'utf8')).items[0]; }

/** Build roles and unit membership: 25 members spread over two military units. */
async function richEnv(o: { batched?: boolean; rules?: boolean } = {}) {
  const h = await setup(); await updateGuildSettings(h.db, 'A', { country_id: ID(400), unit_id: MU[0]!, modules: { government: false, party: false, unit: true, alliance: false, ranks: false } }, null);
  if (o.rules !== false) { await map(h.db, 'A', 'build_war', ROLE.pres); await map(h.db, 'A', 'build_eco', ROLE.vice); }
  await map(h.db, 'A', 'unit_member', ROLE.citizen, MU[0]!);
  for (const i of users) { await link(h.db, 'A', `d${i}`, ID(i)); h.discord.give('A', `d${i}`); }
  const k = fakeClock(); const muOf = (id: string) => MU[parseInt(id, 16) % 2]!;
  const s = server({
    'user.getUserLite': (i) => ok({ ...userLite.result.data, _id: i.userId, username: 'Somebody', mu: muOf(i.userId) }),
    'user.getUserSkills': (i) => ok({ _id: i.userId, leveling: skills.leveling, skills: skills.skills }),
    'party.getManyPaginated': () => ok({ items: [] }),
    'mu.getById': (i) => ok({ _id: i.muId, name: 'Unit', user: ID(999), members: users.map((n) => ID(n)).filter((id) => muOf(id) === i.muId), roles: { commanders: [], managers: [] } }),
  }); s.setClock(k.now);
  const game = new WareraGame(new WareraClient({ fetchImpl: s.fn, now: k.now, sleep: k.sleep, random: () => 0.5, maxRetries: 0 }));
  if (o.batched === false) (game as { prefetchPlayers?: unknown }).prefetchPlayers = undefined;
  const run = () => syncGuild({ db: h.db, game, discord: h.discord }, { guildId: 'A', kind: 'all', requestedBy: 'adm' });
  // counted on a second run, caches expired: the roles are in place, so no member needs the fresh re-read before a write
  await run(); k.c.t += 300_000; s.log.length = 0;
  const r = await run();
  const reads = (proc: string) => s.log.filter((x) => x.procs[0] === proc).map((x) => x.procs.length);
  return { r, reads, total: s.log.length, roles: users.map((i) => [...h.discord.has('A', `d${i}`)].sort().join()) };
}

describe('skill and unit reads in a guild sync', () => {
  it('skills are read 10 per request and each unit once, with the same roles', async () => {
    const before = await richEnv({ batched: false }); const after = await richEnv();
    expect(after.roles).toEqual(before.roles);
    expect(after.roles.some((x) => x.includes(ROLE.citizen))).toBe(true);
    expect(before.reads('user.getUserSkills')).toEqual(Array(25).fill(1));
    expect(after.reads('user.getUserSkills')).toEqual([1, 10, 10, 4]);
    expect(before.reads('mu.getById').length).toBeGreaterThanOrEqual(2);
    expect(after.reads('mu.getById')).toEqual([1, 1]);                      // two units, each read once
    expect(after.total).toBeLessThan(before.total / 3);
    expect(after.r.ok && after.r.counts).toMatchObject({ processed: 25, failed: 0 });
  });
  it('a server without build roles reads no skills', async () => {
    const e = await richEnv({ rules: false });
    expect(e.reads('user.getUserSkills')).toEqual([]);
    expect(e.reads('user.getUserLite')).toEqual([1, 10, 10, 4]);
  });
});

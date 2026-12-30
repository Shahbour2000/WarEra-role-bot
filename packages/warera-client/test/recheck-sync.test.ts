/** Plan section 6, stage 3: the re-read before a membership write must reach the game, not the client's caches. Real engine + WarEra client, real cache TTLs. */
import { describe, expect, it } from 'vitest';
import { updateGuildSettings } from '@aon/db';
import { previewOneUser, syncOneUser } from '@aon/sync';
import { link, setup } from '../../sync/test/harness.js';
import { WareraClient } from '../src/client.js';
import { WareraGame } from '../src/warera-game.js';
import { ID, fakeClock, fixture, ok, server } from './helpers.js';

const userLite = fixture('001').response.body as any;
const COUNTRY = ID(400); const PLAYER = ID(1); const UNIT = ID(600); const PARTY = ID(700);
const MEMBER = '300001'; const LEADER = '300002';

/** What the game answers right now; a test changes it "after" the first read with `onRead`. */
interface World { muId: string | null; commanders: string[]; partyMembers: string[]; partiesDown: boolean; unitDown: boolean }

async function env(maps: [kind: string, ref: string, role: string][], onRead: (w: World, proc: string, nth: number) => void = () => undefined) {
  const h = await setup(); await updateGuildSettings(h.db, 'A', { country_id: COUNTRY, modules: { government: false, party: true, unit: true, alliance: false, ranks: false } }, null);
  // inserted directly: the kinds of a dedicated party / unit server
  for (const [kind, ref, role] of maps) await h.db.query(`INSERT INTO role_mappings (guild_id, kind, game_ref, discord_role_id) VALUES ('A',$1,$2,$3)`, [kind, ref, role]);
  await link(h.db, 'A', 'd1', PLAYER); h.discord.give('A', 'd1');
  const w: World = { muId: UNIT, commanders: [], partyMembers: [PLAYER], partiesDown: false, unitDown: false };
  const reads: Record<string, number> = {};
  const counted = (proc: string, answer: () => unknown) => () => { const nth = (reads[proc] = (reads[proc] ?? 0) + 1); const r = answer(); onRead(w, proc, nth); return r; };   // the change lands after this answer
  const k = fakeClock();
  const s = server({
    'user.getUserLite': counted('user', () => ok({ ...userLite.result.data, _id: PLAYER, username: 'Somebody', country: COUNTRY, mu: w.muId ?? undefined })),
    'mu.getById': counted('unit', () => (w.unitDown ? new Response('x', { status: 503 }) : ok({ _id: UNIT, name: 'U', user: ID(9), country: COUNTRY, members: [PLAYER], roles: { commanders: w.commanders, managers: [] } }))),
    'party.getManyPaginated': counted('parties', () => (w.partiesDown ? new Response('x', { status: 503 }) : ok({ items: [{ _id: PARTY, name: 'P', country: COUNTRY, members: w.partyMembers, councilMembers: [] }] }))),
  }); s.setClock(k.now);
  const game = new WareraGame(new WareraClient({ fetchImpl: s.fn, now: k.now, sleep: k.sleep, random: () => 0.5, maxRetries: 0 }), { now: k.now });
  const deps = { db: h.db, game, discord: h.discord };
  const run = async () => { const r = await syncOneUser(deps, 'A', 'd1'); if ('error' in r) throw new Error(r.error); return r; };
  const preview = () => previewOneUser(deps, 'A', 'd1');
  const held = () => [...h.discord.has('A', 'd1')].sort();
  return { ...h, w, reads, run, preview, held };
}

describe('the re-read before a membership write', () => {
  it('the player left the unit between the two reads: the role is not granted', async () => {
    const e = await env([['unit_member', UNIT, MEMBER]], (w, proc, n) => { if (proc === 'user' && n === 1) w.muId = null; });
    const r = await e.run();
    expect(e.held()).toEqual([]); expect(r.rechecked).toBe(true); expect(e.reads).toEqual({ user: 2, unit: 1, parties: 1 });   // the country's party list comes with every profile: not read again for a unit change
  });
  it('the player lost command between the two reads: the member role is granted, the leader role is not', async () => {
    const e = await env([['unit_member', UNIT, MEMBER], ['unit_leader', UNIT, LEADER]], (w, proc, n) => { if (proc === 'unit' && n === 1) w.commanders = []; });
    e.w.commanders = [PLAYER];
    const r = await e.run();
    expect(e.held()).toEqual([MEMBER]); expect(r.rechecked).toBe(true); expect(e.reads).toMatchObject({ user: 2, unit: 2 });
  });
  it('the player left the party between the two reads: the role is not granted', async () => {
    const e = await env([['party_member', PARTY, MEMBER]], (w, proc, n) => { if (proc === 'parties' && n === 1) w.partyMembers = []; });
    const r = await e.run();
    expect(e.held()).toEqual([]); expect(r.rechecked).toBe(true); expect(e.reads).toEqual({ user: 2, parties: 2 });
  });
  it('a removal: the player is back in the unit at the re-read, so the role stays', async () => {
    const e = await env([['unit_member', UNIT, MEMBER]], (w, proc, n) => { if (proc === 'user' && n === 1) w.muId = UNIT; });
    e.w.muId = null; e.discord.give('A', 'd1', MEMBER);
    await e.run();
    expect(e.held()).toEqual([MEMBER]); expect(e.discord.calls).toEqual([]);
  });
  it('the unit cannot be read at the re-read: nothing is written', async () => {
    const e = await env([['unit_member', UNIT, MEMBER]], (w, proc, n) => { if (proc === 'user' && n === 1) { w.muId = UNIT; w.unitDown = true; } });
    e.w.muId = null; e.discord.give('A', 'd1', MEMBER);                    // the first read says "no unit": a removal is planned
    await e.run();
    expect(e.held()).toEqual([MEMBER]); expect(e.discord.calls).toEqual([]);
  });
  it('the party list cannot be read at the re-read: nothing is written', async () => {
    const e = await env([['party_member', PARTY, MEMBER]], (w, proc, n) => { if (proc === 'parties' && n === 1) w.partiesDown = true; });
    e.w.partyMembers = []; e.discord.give('A', 'd1', MEMBER);
    await e.run();
    expect(e.held()).toEqual([MEMBER]); expect(e.discord.calls).toEqual([]);
  });
  it('only what is about to change is read again; no change planned, no second read; a preview never re-reads', async () => {
    const e = await env([['unit_member', UNIT, MEMBER], ['party_member', PARTY, LEADER]]);
    e.discord.give('A', 'd1', LEADER);                                      // only the unit role is about to change
    await e.preview();
    expect(e.reads).toEqual({ user: 1, unit: 1, parties: 1 });
    await e.run();                                                          // first reads come from the caches the preview filled
    expect(e.held()).toEqual([MEMBER, LEADER]); expect(e.reads).toEqual({ user: 2, unit: 2, parties: 1 });
    await e.run();
    expect(e.reads).toEqual({ user: 2, unit: 2, parties: 1 });
  });
});

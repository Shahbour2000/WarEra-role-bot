import { describe, expect, it } from 'vitest';
import type { Fetched, GovernmentMember, GovernmentRoster } from '@aon/core';
import { addCustomPosition, updateGuildSettings, moveCustomPosition } from '@aon/db';
import { syncGuild, syncOneUser } from '../src/index.js';
import { FakeGame, ROLE, link, map, setup } from './harness.js';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
setOfficeCodes(WARERA_OFFICE_CODES);   // these tests exercise WarEra's government office codes (the engine defaults to Age of Nations')

/** Stage 5b: custom government positions (D5). >= 1 holder => proven; ZERO holders => UNKNOWN; failed / incomplete roster => UNKNOWN. */
class WareraFake extends FakeGame { readonly damageNeverDecreases = true; readonly governmentCodesVerified = true; }
const wsetup = async () => { const h = await setup(); return { ...h, game: new WareraFake() }; };
const run = async (h: { db: any; game: any; discord: any }, user = 'd1') => { const r = await syncOneUser({ db: h.db, game: h.game, discord: h.discord }, 'A', user); if ('error' in r) throw new Error(r.error); return r; };

const member = (playerId: string, role: string, label: string | null = null): GovernmentMember =>
  ({ playerId, username: playerId, role, kind: 'other', label, level: 1, partyId: null, partyName: null, startedAt: null });
const roster = (...ms: GovernmentMember[]): Fetched<GovernmentRoster> => ({ status: 'ok', data: { countryId: 'eg', countryName: 'eg', members: ms, unknownRoles: [] } });
const custom = async (h: { db: any }, over: Partial<Parameters<typeof addCustomPosition>[1]> = {}) => {
  const r = await addCustomPosition(h.db, { guildId: 'A', title: 'minOfDefense', label: 'Minister of Sports', discordRoleId: ROLE.other, createdByBot: false, actor: null, ...over });
  if (!r.ok) throw new Error(r.code);
};
const held = (h: { discord: any }) => [...h.discord.has('A', 'd1')].sort();

describe('vacant custom position: a fixed 6 hours behind a per-server switch, counted at syncs (owner decision)', () => {
  const HOUR = 3_600_000;
  const others = (n: number) => Array.from({ length: n }, (_, i) => member(`o${i}`, 'minOfEconomy', `Desk ${i}`));
  const vacancy = async (size: number, on: boolean) => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await custom(h); h.discord.give('A', 'd1', ROLE.other);
    if (on) await updateGuildSettings(h.db, 'A', { vacancy_removal_hours: 6 }, null);
    h.game.roster = roster(...others(size));
    let at = Date.parse('2026-12-28T00:00:00Z');
    const after = async (hours: number) => { at += hours * HOUR; const r = await syncOneUser({ db: h.db, game: h.game, discord: h.discord, now: () => new Date(at) }, 'A', 'd1'); if ('error' in r) throw new Error(r.error); return held(h); };
    return { h, after };
  };
  it.each([[1, 6], [3, 2], [6, 1], [12, 1]])('syncing every %i h: removed on run %i after the one that first saw it empty', async (every, runs) => {
    const { after } = await vacancy(4, true);
    expect(await after(0)).toEqual([ROLE.other]);
    for (let i = 1; i < runs; i++) expect(await after(every)).toEqual([ROLE.other]);
    expect(await after(every)).toEqual([]);
  });
  it.each([9, 20])('government of %i: same rule', async (size) => {
    const { after } = await vacancy(size, true);
    await after(0); expect(await after(6)).toEqual([]);
  });
  it('a government of 0 proves nothing: never removed', async () => {
    const { after } = await vacancy(0, true);
    await after(0); expect(await after(100)).toEqual([ROLE.other]);
  });
  it('switch off: nothing is removed', async () => {
    const { after } = await vacancy(4, false);
    await after(0); expect(await after(100)).toEqual([ROLE.other]);
  });
  it('a holder appearing again restarts the count', async () => {
    const { h, after } = await vacancy(4, true);
    await after(0);
    h.game.roster = roster(member('p1', 'minOfDefense', 'Minister of Sports'), ...others(3)); await after(3);
    h.game.roster = roster(...others(4));
    expect(await after(10)).toEqual([ROLE.other]);                       // first empty sight again
    expect(await after(6)).toEqual([]);
  });
});

describe('a renamed position is moved by the administrator (plan section 4, row 2)', () => {
  it.each([4, 9, 20])('government of %i: after the move the holders keep the role, newcomers get it, others lose it', async (size) => {
    const h = await wsetup(); await custom(h);
    for (const [d, p] of [['d1', 'p1'], ['d2', 'p2'], ['d3', 'p3']] as const) { await link(h.db, 'A', d, p); h.discord.give('A', d); }
    const rest = Array.from({ length: size - 2 }, (_, i) => member(`o${i}`, 'minOfEconomy', `Desk ${i}`));
    h.game.roster = roster(member('p1', 'minOfDefense', 'Minister of Sports'), member('p3', 'minOfDefense', 'Minister of Sports'), ...rest);
    const all = async () => { for (const d of ['d1', 'd2', 'd3']) await syncOneUser({ db: h.db, game: h.game, discord: h.discord }, 'A', d); return ['d1', 'd2', 'd3'].map((d) => [...h.discord.has('A', d)]); };
    expect(await all()).toEqual([[ROLE.other], [], [ROLE.other]]);
    h.game.roster = roster(member('p1', 'minOfDefense', 'Minister of Youth'), member('p2', 'minOfDefense', 'Minister of Youth'), ...rest);
    const id = (await h.db.query<{ id: string }>(`SELECT id FROM role_mappings WHERE kind='government_custom'`)).rows[0]!.id;
    expect(await moveCustomPosition(h.db, { guildId: 'A', mappingId: id, label: 'Minister of Youth', actor: null })).toEqual({ ok: true });
    expect(await all()).toEqual([[ROLE.other], [ROLE.other], []]);
  });
});

describe('the server changes country (plan section 4, last row)', () => {
  it.each([0, 4, 9, 20])('new government of %i ministers: the saved custom position pauses, the code role follows the new country', async (size) => {
    const h = await wsetup(); await custom(h); await map(h.db, 'A', 'president', ROLE.pres);
    await link(h.db, 'A', 'd1', 'p1'); await link(h.db, 'A', 'd2', 'p2'); h.discord.give('A', 'd1'); h.discord.give('A', 'd2');
    h.game.roster = roster(member('p1', 'president'), member('p1', 'minOfDefense', 'Minister of Sports'));
    await run(h); expect(held(h)).toEqual([ROLE.other, ROLE.pres].sort());
    await updateGuildSettings(h.db, 'A', { country_id: 'sy', vacancy_removal_hours: 6 }, null);
    const ministers = Array.from({ length: size }, (_, i) => member(i === 0 ? 'p2' : `o${i}`, 'minOfDefense', i === 0 ? 'Minister of Sports' : `Desk ${i}`));
    h.game.roster = roster(member('o0', 'president'), ...ministers);
    const at = (hours: number) => ({ db: h.db, game: h.game, discord: h.discord, now: () => new Date(Date.parse('2026-12-28T00:00:00Z') + hours * 3_600_000) });
    await syncOneUser(at(0), 'A', 'd1'); await syncOneUser(at(100), 'A', 'd1'); await syncOneUser(at(100), 'A', 'd2');
    expect(held(h)).toEqual([ROLE.other]);                                               // president gone, the paused role untouched
    expect([...h.discord.has('A', 'd2')]).toEqual([]);                                    // same title and label elsewhere: not granted
  });
});

describe('custom position: grant / revoke / UNKNOWN', () => {
  it('GRANTS the role to a player who holds the labelled appointment', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await custom(h); h.discord.give('A', 'd1');
    h.game.roster = roster(member('p1', 'minOfDefense', 'Minister of Sports')); await run(h);
    expect(held(h)).toEqual([ROLE.other]);
  });
  it('REVOKES from the previous holder once ANOTHER player holds it (>= 1 holder => proven)', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await custom(h); h.discord.give('A', 'd1', ROLE.other);
    h.game.roster = roster(member('p2', 'minOfDefense', 'Minister of Sports')); await run(h);
    expect(held(h)).toEqual([]);
  });
  it('keeps the role while the player is still one of several holders', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await custom(h); h.discord.give('A', 'd1', ROLE.other);
    h.game.roster = roster(member('p1', 'minOfDefense', 'Minister of Sports'), member('p2', 'minOfDefense', 'Minister of Sports')); await run(h);
    expect(held(h)).toEqual([ROLE.other]);
  });
  it('ZERO holders => UNKNOWN: the previous holder KEEPS the role (vacant / deleted / renamed cannot be told apart) and nobody is granted', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await link(h.db, 'A', 'd2', 'p2'); await custom(h);
    h.discord.give('A', 'd1', ROLE.other); h.discord.give('A', 'd2');
    h.game.roster = roster(member('p9', 'minOfEconomy', null), member('p8', 'minOfDefense', null));     // complete roster, nobody carries the label
    await run(h, 'd1'); await run(h, 'd2');
    expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.other]); expect([...h.discord.has('A', 'd2')]).toEqual([]);
  });
  it('the mapping itself is never deleted by a sync (zero holders, repeated syncs)', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await custom(h); h.discord.give('A', 'd1', ROLE.other);
    h.game.roster = roster(member('p9', 'minOfEconomy'));
    for (let i = 0; i < 3; i++) await run(h);
    expect((await h.db.query(`SELECT 1 FROM role_mappings WHERE kind='government_custom'`)).rows.length).toBe(1);
  });
  it.each([['error', { status: 'error', message: 'HTTP 500' }], ['rate_limited', { status: 'rate_limited', retryAfterMs: 5 }], ['incomplete', { status: 'incomplete', missing: ['ministers'] }], ['not_found', { status: 'not_found' }]] as const)(
    'roster %s => UNKNOWN: the role is kept (and not granted)', async (_n, bad) => {
      const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await link(h.db, 'A', 'd2', 'p2'); await custom(h);
      h.discord.give('A', 'd1', ROLE.other); h.discord.give('A', 'd2'); h.game.roster = bad as Fetched<any>;
      await run(h, 'd1'); await run(h, 'd2');
      expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.other]); expect([...h.discord.has('A', 'd2')]).toEqual([]);
    });
  it('the label match ignores case and spacing (and the roster label is NOT changed)', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await custom(h, { label: '  minister   OF sports ' }); h.discord.give('A', 'd1');
    h.game.roster = roster(member('p1', 'minOfDefense', 'MINISTER of   Sports')); await run(h);
    expect(held(h)).toEqual([ROLE.other]);
  });
  it('the SAME label under ANOTHER title is a different position: it neither grants nor proves anything for this mapping', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await link(h.db, 'A', 'd2', 'p2'); await custom(h);
    h.discord.give('A', 'd1'); h.discord.give('A', 'd2', ROLE.other);
    h.game.roster = roster(member('p1', 'advisor', 'Minister of Sports'));       // only the advisor carries this label => the mapped (minOfDefense) position has zero holders
    await run(h, 'd1'); await run(h, 'd2');
    expect(held(h)).toEqual([]); expect([...h.discord.has('A', 'd2')]).toEqual([ROLE.other]);          // not granted to d1; d2 keeps it (UNKNOWN)
    h.game.roster = roster(member('p1', 'advisor', 'Minister of Sports'), member('p3', 'minOfDefense', 'Minister of Sports'));
    await run(h, 'd1'); await run(h, 'd2');
    expect(held(h)).toEqual([]); expect([...h.discord.has('A', 'd2')]).toEqual([]);                    // proven now: p3 holds it; p1 (advisor) and p2 do not
  });
  it('an appointment WITHOUT a label does not count as a holder of a custom position', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await custom(h); h.discord.give('A', 'd1');
    h.game.roster = roster(member('p1', 'minOfDefense', null)); await run(h);
    expect(held(h)).toEqual([]);
  });
  it('a server without a configured country => UNKNOWN (nothing revoked)', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await custom(h); h.discord.give('A', 'd1', ROLE.other);
    await updateGuildSettings(h.db, 'A', { country_id: null }, null);
    h.game.roster = roster(member('p2', 'minOfDefense', 'Minister of Sports')); await run(h);
    expect(held(h)).toEqual([ROLE.other]);
  });
  it('two custom positions and a standard mapping are evaluated independently', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await custom(h); await custom(h, { title: 'advisor', label: 'Sports Advisor', discordRoleId: ROLE.ally });
    await map(h.db, 'A', 'government_role', ROLE.econ, 'minOfEconomy'); h.discord.give('A', 'd1', ROLE.other, ROLE.ally, ROLE.econ);
    // p1 still holds the advisor position; the Sports minister position has a new holder (=> revoke); nobody holds minOfEconomy (standard + complete => revoke)
    h.game.roster = roster(member('p1', 'advisor', 'Sports Advisor'), member('p2', 'minOfDefense', 'Minister of Sports'));
    await run(h); expect(held(h)).toEqual([ROLE.ally]);
  });
  it('a full-guild sync follows the same rules (unobserved position keeps every role)', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await custom(h); h.discord.give('A', 'd1', ROLE.other);
    h.game.roster = roster(member('p9', 'minOfEconomy'));
    h.game.citizens = { status: 'error', message: 'unused' };
    await syncGuild({ db: h.db, game: h.game, discord: h.discord }, { guildId: 'A', kind: 'all', requestedBy: null });
    expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.other]);
  });
});

describe('standard titles: a COMPLETE roster in which nobody holds the office proves it vacant (the old Foreign-Affairs guard stays removed)', () => {
  it('minister_foreign (default code) is REVOKED from the previous holder when nobody holds minOfForeignAffairs', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'minister_foreign', ROLE.foreign); h.discord.give('A', 'd1', ROLE.foreign);
    h.game.roster = roster(member('p9', 'minOfDefense'));
    await run(h); expect(held(h)).toEqual([]);
  });
  it('minister_foreign is GRANTED to its holder and kept while held', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'minister_foreign', ROLE.foreign); h.discord.give('A', 'd1');
    h.game.roster = roster(member('p1', 'minOfForeignAffairs')); await run(h); expect(held(h)).toEqual([ROLE.foreign]);
    await run(h); expect(held(h)).toEqual([ROLE.foreign]);
  });
  it('minister_foreign with a FAILED roster keeps the role (unknown, never revoke)', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'minister_foreign', ROLE.foreign); h.discord.give('A', 'd1', ROLE.foreign);
    h.game.roster = { status: 'error', message: 'HTTP 503' }; await run(h); expect(held(h)).toEqual([ROLE.foreign]);
  });
  it('the flag survives the full-guild sync path (memoized game data): the vacant minister_foreign role is revoked there too', async () => {
    const h = await wsetup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'minister_foreign', ROLE.foreign); h.discord.give('A', 'd1', ROLE.foreign);
    h.game.roster = roster(member('p9', 'minOfDefense'));
    await syncGuild({ db: h.db, game: h.game, discord: h.discord }, { guildId: 'A', kind: 'all', requestedBy: null });
    expect(held(h)).toEqual([]);
  });
  it('AoN behaviour is UNCHANGED: without the WarEra flag the default Foreign Affairs role is never removed on an unseen code', async () => {
    const h = await setup(); await link(h.db, 'A', 'd1', 'p1'); await map(h.db, 'A', 'minister_foreign', ROLE.foreign); h.discord.give('A', 'd1', ROLE.foreign);
    h.game.roster = roster(member('p9', 'minOfDefense'));
    await run(h); expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.foreign]);
    await syncGuild({ db: h.db, game: h.game, discord: h.discord }, { guildId: 'A', kind: 'all', requestedBy: null });
    expect([...h.discord.has('A', 'd1')]).toEqual([ROLE.foreign]);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import type { Fetched, GovernmentMember, GovernmentRoster } from '@aon/core';
import { addCustomPosition, updateGuildSettings } from '@aon/db';
import { syncOneUser } from '../src/index.js';
import { FakeGame, ROLE, citizensOf, link, map, profileOf, setup } from './harness.js';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
setOfficeCodes(WARERA_OFFICE_CODES);

/**
 * Hardening plan, section 4: every row against governments with 0, 4, 9 and 20 other ministers. Removal of a vacant
 * custom position follows the owner's later decision (a fixed 6 hours behind a per-server switch), not the table's proposal.
 * Rows "renamed, then moved" and "the server changes country" are in custom-positions.test.ts.
 */
class WareraFake extends FakeGame { readonly damageNeverDecreases = true; readonly governmentCodesVerified = true; }

const DEFENSE = '300001';   // the code role
const SPORTS = '300002';    // custom position minOfDefense | Minister of Sports
const YOUTH = '300003';     // custom position minOfDefense | Minister of Youth
const PLAYERS = ['p1', 'p2', 'p3'] as const;

const member = (playerId: string, role: string, label: string | null = null): GovernmentMember =>
  ({ playerId, username: playerId, role, kind: 'other', label, level: 1, partyId: null, partyName: null, startedAt: null });
const sports = (p: string) => member(p, 'minOfDefense', 'Minister of Sports');
const youth = (p: string) => member(p, 'minOfDefense', 'Minister of Youth');

async function world(size: number) {
  const h = await setup(); const game = new WareraFake();
  await map(h.db, 'A', 'minister_defense', DEFENSE); await map(h.db, 'A', 'president', ROLE.pres);
  for (const [label, discordRoleId] of [['Minister of Sports', SPORTS], ['Minister of Youth', YOUTH]] as const) {
    const r = await addCustomPosition(h.db, { guildId: 'A', title: 'minOfDefense', label, discordRoleId, createdByBot: false, actor: null });
    if (!r.ok) throw new Error(r.code);
  }
  for (const p of PLAYERS) { await link(h.db, 'A', `d${p}`, p); h.discord.give('A', `d${p}`, ROLE.other); }   // ROLE.other is unmanaged here
  // The other ministries never include the offices the rows are about.
  const others = Array.from({ length: size }, (_, i) => member(`o${i}`, 'minOfEconomy', `Desk ${i}`));
  const government = (...ms: GovernmentMember[]) => {
    const members = [member('boss', 'president'), ...ms, ...others];
    game.roster = { status: 'ok', data: { countryId: 'eg', countryName: 'eg', members, unknownRoles: [] } };
  };
  let at = Date.parse('2026-12-28T00:00:00Z');
  /** Syncs every player `hours` later and returns the managed roles of p1, p2, p3. */
  const sync = async (hours = 0) => {
    at += hours * 3_600_000;
    for (const p of PLAYERS) { const r = await syncOneUser({ db: h.db, game, discord: h.discord, now: () => new Date(at) }, 'A', `d${p}`); if ('error' in r) throw new Error(r.error); }
    return PLAYERS.map((p) => [...h.discord.has('A', `d${p}`)].filter((x) => x !== ROLE.other).sort());
  };
  const vacancySwitch = () => updateGuildSettings(h.db, 'A', { vacancy_removal_hours: 6 }, null);
  return { ...h, game, government, sync, vacancySwitch };
}

describe.each([0, 4, 9, 20])('section 4 with %i other ministers', (size) => {
  let w: Awaited<ReturnType<typeof world>>;
  beforeEach(async () => { w = await world(size); });
  const unmanagedKept = () => { for (const p of PLAYERS) expect(w.discord.has('A', `d${p}`).has(ROLE.other)).toBe(true); };

  it.each([false, true])('row 1, the ministry is removed (vacancy switch %s): the code role goes at once, the custom role only with the switch, after 6 h', async (on) => {
    if (on) await w.vacancySwitch();
    w.government(sports('p1'));
    expect(await w.sync()).toEqual([[DEFENSE, SPORTS], [], []]);
    w.government();
    expect(await w.sync()).toEqual([[SPORTS], [], []]);
    expect(await w.sync(5)).toEqual([[SPORTS], [], []]);
    expect(await w.sync(1)).toEqual([on ? [] : [SPORTS], [], []]);
    unmanagedKept();
  });

  it.each([false, true])('row 2, renamed and not moved yet (vacancy switch %s): the code role stays, newcomers get no custom role', async (on) => {
    if (on) await w.vacancySwitch();
    const renamed = (p: string) => member(p, 'minOfDefense', 'Minister of Games');
    w.government(sports('p1'));
    await w.sync();
    w.government(renamed('p1'), renamed('p2'));
    expect(await w.sync()).toEqual([[DEFENSE, SPORTS], [DEFENSE], []]);
    // With the switch on the old name counts as vacant, even though the holder still has the same code.
    expect(await w.sync(6)).toEqual([on ? [DEFENSE] : [DEFENSE, SPORTS], [DEFENSE], []]);
  });

  it('row 3, a repeated code: every holder gets the code role; one label is one position and different labels are separate', async () => {
    w.government(sports('p1'), sports('p2'), youth('p3'));
    expect(await w.sync()).toEqual([[DEFENSE, SPORTS], [DEFENSE, SPORTS], [DEFENSE, YOUTH]]);
  });

  it('row 4, a new ministry: it falls under its code, an unmapped label gets nothing, no role is created', async () => {
    w.government(member('p1', 'minOfDefense', 'Minister of Space'));
    expect(await w.sync()).toEqual([[DEFENSE], [], []]);
    expect(w.discord.calls).toEqual([`+dp1:${DEFENSE}`]);
  });

  it('row 5, a member leaves a position that still has another holder: both roles go at once', async () => {
    w.government(sports('p1'), sports('p2'));
    await w.sync();
    w.government(sports('p2'));
    expect(await w.sync()).toEqual([[], [DEFENSE, SPORTS], []]);
    unmanagedKept();
  });

  it.each([false, true])('row 5, the only holder leaves (vacancy switch %s): the custom role goes only with the switch, after 6 h', async (on) => {
    if (on) await w.vacancySwitch();
    w.government(sports('p1'), youth('p2'));
    await w.sync();
    w.government(youth('p2'));
    expect(await w.sync()).toEqual([[SPORTS], [DEFENSE, YOUTH], []]);
    expect(await w.sync(6)).toEqual([on ? [] : [SPORTS], [DEFENSE, YOUTH], []]);
  });

  it('row 6, the member changes nationality: office roles follow the server country government, the citizen role goes', async () => {
    await map(w.db, 'A', 'citizen', ROLE.citizen);
    w.government(sports('p1'));
    w.game.profiles.set('p1', profileOf('p1'));
    w.game.citizens = citizensOf('eg', ['p1']);
    expect(await w.sync()).toEqual([[ROLE.citizen, DEFENSE, SPORTS].sort(), [], []]);
    w.game.profiles.set('p1', profileOf('p1', { countryId: 'sy' }));
    w.game.citizens = citizensOf('eg', []);
    expect(await w.sync()).toEqual([[DEFENSE, SPORTS], [], []]);
  });

  const failures: [string, Fetched<GovernmentRoster>][] = [
    ['error', { status: 'error', message: 'HTTP 500' }], ['rate_limited', { status: 'rate_limited', retryAfterMs: 5 }],
    ['incomplete', { status: 'incomplete', missing: ['ministers'] }], ['not_found', { status: 'not_found' }],
  ];
  it.each(failures)('row 8, the government read returns %s: nothing changes, even with the switch on', async (_status, failed) => {
    await w.vacancySwitch();
    w.government(sports('p1'), youth('p2'));
    const before = await w.sync();
    w.game.roster = failed; w.discord.calls.length = 0;
    expect(await w.sync(100)).toEqual(before);
    expect(w.discord.calls).toEqual([]);
  });
});

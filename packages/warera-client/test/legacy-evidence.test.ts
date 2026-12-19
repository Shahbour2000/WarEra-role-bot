/**
 * Evidence preserved from the first, standalone WarEra prototype (Dec 1–2, 2026; archived under docs/archive/legacy-prototype/).
 * The prototype's own tests were superseded by this package; these cases were NOT covered elsewhere and encode facts observed on the live API:
 *   - a unit's owner is `mu.user` (during a takeover it equals `takeover.takenOverBy`, never `formerOwner`), independent of managers and commanders;
 *   - party membership comes from `members[]`; `party.getInactiveMemberIds` is never consulted.
 */
import { describe, expect, it } from 'vitest';
import { WareraClient } from '../src/client.js';
import { WareraGame } from '../src/warera-game.js';
import { ID, fakeClock, json, ok, server } from './helpers.js';
import type { Handler } from './helpers.js';

const ev = json('mu-owner-evidence.json') as any;
const COUNTRY = ID(900);
const asUnit = (u: any, name: string) => ({ ...u, name, country: COUNTRY, members: [...new Set([...(u.roles?.commanders ?? []), ...(u.roles?.managers ?? [])])] });

function world(handlers: Record<string, Handler>) {
  const k = fakeClock(); const s = server(handlers); s.setClock(k.now);
  const client = new WareraClient({ baseUrl: 'https://api2.warera.io/trpc', fetchImpl: s.fn, now: k.now, sleep: k.sleep, random: () => 0.5, maxRetries: 0 });
  return { game: new WareraGame(client, { now: k.now } as never), s, client };
}

describe('unit ownership evidence (live data, 2026-12-01)', () => {
  const units: Record<string, any> = {
    [ev.takeover._id]: asUnit(ev.takeover, 'Taken over'),
    [ev.ordinaryWithDifferentCommander._id]: asUnit(ev.ordinaryWithDifferentCommander, 'Ordinary'),
    [ev.ordinaryWithNoCommanders._id]: asUnit(ev.ordinaryWithNoCommanders, 'No commanders'),
  };
  const mk = () => world({ 'mu.getById': (i) => ok(units[i.muId]) });

  it('after a takeover the owner is `user` (= takenOverBy), not formerOwner and not a manager; the new owner may also be a commander', async () => {
    const { game, client } = mk();
    const r = await game.unitOwner(ev.takeover._id);
    expect(r).toEqual({ status: 'ok', data: { ownerId: ev.takeover.takeover.takenOverBy } });
    expect(ev.takeover.takeover.takenOverBy).toBe(ev.takeover.user);
    expect(r.status === 'ok' && r.data.ownerId).not.toBe(ev.takeover.takeover.formerOwner);
    const u = await client.getMilitaryUnit(ev.takeover._id); expect(u.status).toBe('ok');
    if (u.status === 'ok') { expect(u.data.commanderIds).toContain(u.data.ownerId); expect(u.data.managerIds).not.toContain(u.data.ownerId); }
  });
  it('owner and commander are independent facts: the owner of an ordinary unit is not its commander; a unit without commanders still has an owner', async () => {
    const { game, client } = mk();
    const a = ev.ordinaryWithDifferentCommander; const b = ev.ordinaryWithNoCommanders;
    expect(await game.unitOwner(a._id)).toEqual({ status: 'ok', data: { ownerId: a.user } });
    expect(await game.unitOwner(b._id)).toEqual({ status: 'ok', data: { ownerId: b.user } });
    const ua = await client.getMilitaryUnit(a._id); if (ua.status === 'ok') { expect(ua.data.commanderIds).toEqual(a.roles.commanders); expect(ua.data.commanderIds).not.toContain(ua.data.ownerId); }
    const ub = await client.getMilitaryUnit(b._id); expect(ub.status === 'ok' && ub.data.commanderIds).toEqual([]);       // an empty list, not "unknown"
  });
});

describe('party membership evidence', () => {
  it('uses members[] and never asks party.getInactiveMemberIds (inactive members are NOT subtracted)', async () => {
    const A = ID(50), P1 = ID(1), P2 = ID(2);
    const parties = [{ _id: A, name: 'Alpha', country: COUNTRY, members: [P1, P2], councilMembers: [] }];
    const { game, s } = world({
      'user.getUserLite': () => ({ result: { data: { _id: P1, username: 'p1', country: COUNTRY, leveling: { level: 3 }, stats: { damagesCount: 5 }, createdAt: '2026-01-01T00:00:00.000Z' } } }) as never,
      'party.getManyPaginated': () => ok({ items: parties }),
      'party.getInactiveMemberIds': () => ok([P1]),
    });
    const r = await game.playerProfile(P1, { countryId: COUNTRY });
    expect(r.status).toBe('ok'); if (r.status === 'ok') expect(r.data.parties).toEqual({ state: 'member', value: [{ id: A, name: 'Alpha', roles: ['member'] }] });
    expect(JSON.stringify(s.log)).not.toContain('getInactiveMemberIds');
  });
});

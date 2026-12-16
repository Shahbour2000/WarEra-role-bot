import { describe, expect, it } from 'vitest';
import { CUSTOM_LABEL_MAX, assessBotRoleDeletion, customPositionKey, evaluateCustomPosition, isPrivilegedPermissions, listObservedCustomPositions, normalizeCustomLabel, observeCustomPosition, parseCustomPositionKey } from '../src/custom-positions.js';
import type { RoleDeletionInput } from '../src/custom-positions.js';
import type { Fetched } from '../src/sync-decision.js';
import type { GovernmentMember, GovernmentRoster } from '../src/roster.js';
import { WARERA_OFFICE_CODES, setOfficeCodes } from '@aon/core';
setOfficeCodes(WARERA_OFFICE_CODES);   // these tests exercise WarEra's government office codes (the engine defaults to Age of Nations')

const m = (playerId: string, role: string, label: string | null): GovernmentMember => ({ playerId, username: null, role, kind: 'other', label, level: null, partyId: null, partyName: null, startedAt: null });
const roster = (members: GovernmentMember[]): Fetched<GovernmentRoster> => ({ status: 'ok', data: { countryId: 'eg', countryName: null, members, unknownRoles: [] } });

describe('custom position identity', () => {
  it('normalises case, accents composition and whitespace; the key is title|label', () => {
    expect(normalizeCustomLabel('  Minister   of  SPORTS ')).toBe('minister of sports');
    expect(normalizeCustomLabel('Cafe\u0301')).toBe(normalizeCustomLabel('Caf\u00e9'));
    expect(customPositionKey('advisor', ' Press  Secretary ')).toBe('advisor|press secretary');
    expect(customPositionKey('advisor', 'press secretary')).toBe(customPositionKey('advisor', 'PRESS SECRETARY'));
  });
  it('Arabic labels work (no ASCII assumptions)', () => { expect(customPositionKey('minOfInterior', ' وزير  الشباب ')).toBe('minOfInterior|وزير الشباب'); });
  it('rejects unknown titles (incl. president / vicePresident), empty and over-long labels', () => {
    for (const t of ['president', 'vicePresident', 'congress', 'nope', '']) expect(customPositionKey(t, 'x'), t).toBeNull();
    expect(customPositionKey('advisor', '   ')).toBeNull(); expect(customPositionKey('advisor', 'x'.repeat(CUSTOM_LABEL_MAX + 1))).toBeNull(); expect(customPositionKey('advisor', 'x'.repeat(CUSTOM_LABEL_MAX))).not.toBeNull();
  });
  it('the same label under two titles is two different positions; a label may contain "|"', () => {
    expect(customPositionKey('advisor', 'x')).not.toBe(customPositionKey('chiefOfStaff', 'x'));
    const k = customPositionKey('advisor', 'a|b')!; expect(parseCustomPositionKey(k)).toEqual({ title: 'advisor', label: 'a|b' });
  });
  it('parse round-trips and refuses non-canonical keys', () => {
    expect(parseCustomPositionKey('advisor|press secretary')).toEqual({ title: 'advisor', label: 'press secretary' });
    for (const bad of ['', '|x', 'advisor|', 'advisor|Press Secretary', 'nope|x', 'advisor']) expect(parseCustomPositionKey(bad), bad).toBeNull();
  });
});

describe('observeCustomPosition / evaluateCustomPosition (D5)', () => {
  const key = customPositionKey('advisor', 'Press Secretary')!;
  it('>= 1 holder: the position is PROVEN; holders qualify, everybody else does not (their role is revoked)', () => {
    const o = observeCustomPosition(roster([m('p1', 'advisor', 'press secretary'), m('p2', 'advisor', null), m('p3', 'advisor', 'Other')]), key);
    expect(o.state).toBe('held'); expect(evaluateCustomPosition('p1', o)).toEqual({ evidence: 'qualifies' }); expect(evaluateCustomPosition('p2', o)).toEqual({ evidence: 'not_qualifies' }); expect(evaluateCustomPosition('p9', o)).toEqual({ evidence: 'not_qualifies' });
  });
  it('matches ignoring case / spacing of the label; requires the same title', () => {
    expect(observeCustomPosition(roster([m('p1', 'advisor', '  PRESS   secretary ')]), key).state).toBe('held');
    expect(observeCustomPosition(roster([m('p1', 'chiefOfStaff', 'Press Secretary')]), key).state).toBe('unobserved');
  });
  it('ZERO holders: UNKNOWN (cannot tell vacant from deleted from renamed) — even for the previous holder', () => {
    const o = observeCustomPosition(roster([m('p2', 'advisor', null), m('p3', 'minOfDefense', 'Press Secretary')]), key);
    expect(o).toEqual({ state: 'unobserved' }); expect(evaluateCustomPosition('p1', o)).toEqual({ evidence: 'unknown', why: 'custom_position_unobserved' });
  });
  it('a failed / incomplete / missing roster is UNKNOWN', () => {
    for (const r of [{ status: 'error', message: 'x' }, { status: 'rate_limited' }, { status: 'incomplete', missing: ['ministers'] }, { status: 'not_found' }, undefined] as Array<Fetched<GovernmentRoster> | undefined>) {
      const o = observeCustomPosition(r, key); expect(o.state).toBe('unknown'); expect(evaluateCustomPosition('p1', o).evidence).toBe('unknown');
    }
  });
  it('an invalid key is unknown, never a verdict', () => { expect(evaluateCustomPosition('p1', observeCustomPosition(roster([]), 'garbage')).evidence).toBe('unknown'); });
  it('the president / vice president display names (customTitles) never count as custom positions', () => {
    expect(observeCustomPosition(roster([m('p1', 'president', 'Press Secretary')]), key).state).toBe('unobserved');
  });
});

describe('listObservedCustomPositions (autocomplete source)', () => {
  it('lists distinct (title, label) pairs with holder counts, merging case/spacing variants, skipping unlabeled and president/VP', () => {
    const l = listObservedCustomPositions({ countryId: 'eg', countryName: null, unknownRoles: [], members: [
      m('1', 'advisor', 'Press Secretary'), m('2', 'advisor', ' press   secretary'), m('3', 'advisor', null), m('4', 'minOfInterior', 'Youth'), m('5', 'president', 'Boss'), m('6', 'advisor', '  '), m('7', 'minOfInterior', 'x'.repeat(99)),
    ] });
    expect(l).toEqual([{ title: 'advisor', label: 'Press Secretary', key: 'advisor|press secretary', holders: 2 }, { title: 'minOfInterior', label: 'Youth', key: 'minOfInterior|youth', holders: 1 }]);
  });
});

describe('isPrivilegedPermissions', () => {
  it('no permissions / harmless bits are not privileged', () => { expect(isPrivilegedPermissions('0')).toBe(false); expect(isPrivilegedPermissions(String(1n << 10n | 1n << 11n | 1n << 6n))).toBe(false); });   // view channel, send messages, add reactions
  it.each([['kick', 1], ['ban', 2], ['administrator', 3], ['manage channels', 4], ['manage server', 5], ['audit log', 7], ['manage messages', 13], ['mention everyone', 17], ['manage nicknames', 27], ['manage roles', 28], ['manage webhooks', 29], ['manage expressions', 30], ['manage events', 33], ['manage threads', 34], ['timeout', 40]])('%s is privileged', (_n, bit) => {
    expect(isPrivilegedPermissions(String(1n << BigInt(bit)))).toBe(true); expect(isPrivilegedPermissions(String((1n << BigInt(bit)) | 1n << 10n))).toBe(true);
  });
  it('an unreadable bitfield is unknown (null)', () => { expect(isPrivilegedPermissions('abc')).toBeNull(); expect(isPrivilegedPermissions('')).toBe(false); });
});

describe('assessBotRoleDeletion: every doubt is a refusal', () => {
  const base = (): RoleDeletionInput => ({ guildId: 'G', createdByBot: true, role: { id: 'R', managed: false, permissions: '0' }, otherMappingsUsingRole: 0, holders: { status: 'ok', data: ['u1', 'u2'] }, managedHolders: new Set(['u1', 'u2', 'u3']) });
  it('deletable: created by the bot, readable, unshared, unprivileged, all holders managed', () => { expect(assessBotRoleDeletion(base())).toEqual({ ok: true }); });
  it('a role with no holders at all is deletable', () => { expect(assessBotRoleDeletion({ ...base(), holders: { status: 'ok', data: [] } })).toEqual({ ok: true }); });
  it('NEVER an administrator-selected role (not created by the bot) — whatever else is true', () => { expect(assessBotRoleDeletion({ ...base(), createdByBot: false })).toEqual({ ok: false, reason: 'not_created_by_bot' }); });
  it.each([
    ['role unreadable', { role: null }, 'role_unreadable'], ['managed (integration) role', { role: { id: 'R', managed: true, permissions: '0' } }, 'role_is_system_role'],
    ['@everyone (id = server id)', { role: { id: 'G', managed: false, permissions: '0' } }, 'role_is_system_role'],
    ['used by another mapping', { otherMappingsUsingRole: 1 }, 'role_in_use_by_other_mapping'],
    ['privileged: administrator', { role: { id: 'R', managed: false, permissions: String(1n << 3n) } }, 'role_privileged'], ['privileged: manage roles', { role: { id: 'R', managed: false, permissions: String(1n << 28n) } }, 'role_privileged'],
    ['permissions unreadable', { role: { id: 'R', managed: false, permissions: 'zzz' } }, 'role_permissions_unreadable'],
  ] as const)('%s', (_n, over, reason) => { expect(assessBotRoleDeletion({ ...base(), ...(over as object) })).toMatchObject({ ok: false, reason }); });
  it.each([['error', { status: 'error', message: 'x' }], ['rate_limited', { status: 'rate_limited' }], ['incomplete', { status: 'incomplete', missing: ['page'] }], ['not_found', { status: 'not_found' }]] as const)('member list %s => refused (a failed read is not "no members")', (_n, holders) => {
    expect(assessBotRoleDeletion({ ...base(), holders: holders as Fetched<string[]> })).toEqual({ ok: false, reason: 'members_unreadable' });
  });
  it('a holder the bot does not manage blocks deletion and is reported (first 20)', () => {
    const many = Array.from({ length: 30 }, (_, i) => `x${i}`);
    expect(assessBotRoleDeletion({ ...base(), holders: { status: 'ok', data: ['u1', ...many] } })).toEqual({ ok: false, reason: 'unmanaged_members', detail: many.slice(0, 20) });
  });
  it('checks run in a safe order: not-created-by-bot beats everything else', () => {
    expect(assessBotRoleDeletion({ ...base(), createdByBot: false, role: null, holders: { status: 'error', message: 'x' } })).toEqual({ ok: false, reason: 'not_created_by_bot' });
  });
});

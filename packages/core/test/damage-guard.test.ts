import { describe, expect, it } from 'vitest';
import { guardDamage } from '../src/damage-guard.js';
import { DEFAULT_RANKS, computeRank, decideRankAction } from '../src/ranks.js';
import { evaluateRankRules } from '../src/sync-decision.js';
import type { Fetched } from '../src/sync-decision.js';

const NOW = new Date('2026-12-05T00:00:00Z');
const ladder = DEFAULT_RANKS.map((r) => ({ ...r, discordRoleId: `role-${r.order}` }));

describe('damage ranks with WarEra data (D2: the 17 ranks are unchanged)', () => {
  it('keeps all 17 default ranks and their thresholds', () => {
    expect(DEFAULT_RANKS.length).toBe(17); expect(DEFAULT_RANKS[0]).toMatchObject({ key: 'soldier', minDamage: 10_000 }); expect(DEFAULT_RANKS[16]).toMatchObject({ key: 'field_marshal', minDamage: 250_000_000 });
  });
  it('the real profile (stats.damagesCount = 63,688,974) is a Brigadier General (60M <= x < 90M)', () => {
    const r = computeRank(63_688_974, ladder); expect(r.status === 'ranked' && [r.rank.key, r.rank.order]).toEqual(['brigadier', 13]);
  });
  it('absent damage is UNKNOWN, never "unranked"', () => {
    for (const v of [undefined, null, '']) expect(computeRank(v, ladder)).toEqual({ status: 'unknown', reason: 'missing' });
  });
  it('an absent/unknown damage keeps a member\'s current rank: no action, every rank rule evaluates to unknown', () => {
    const computed = computeRank(undefined, ladder);
    expect(decideRankAction({ currentOrder: 13, computed, policy: { mode: 'immediate' }, now: NOW })).toEqual({ action: 'keep', reason: 'untrusted_data' });
    const ev = evaluateRankRules({ ladder, damage: { status: 'incomplete', missing: ['damage_missing'] }, currentOrder: 13, policy: { mode: 'immediate' }, now: NOW });
    expect(ev.length).toBe(17); expect(ev.every((e) => e.evidence === 'unknown')).toBe(true);
  });
});

describe('guardDamage', () => {
  it('passes a normal, increasing value', () => { expect(guardDamage({ status: 'ok', data: 63_688_974 }, 60_000_000)).toEqual({ result: { status: 'ok', data: 63_688_974 }, regression: null }); });
  it('equal to the stored value is fine; no stored value is fine', () => {
    expect(guardDamage({ status: 'ok', data: 5 }, 5).result.status).toBe('ok'); expect(guardDamage({ status: 'ok', data: 0 }, null).result).toEqual({ status: 'ok', data: 0 });
  });
  it('a LOWER value is a regression: result is not ok (=> UNKNOWN, no removal) and the regression is reported for the audit log', () => {
    const g = guardDamage({ status: 'ok', data: 1_000 }, 63_688_974);
    expect(g.result).toEqual({ status: 'incomplete', missing: ['damage_regression'] }); expect(g.regression).toEqual({ previous: 63_688_974, current: 1_000 });
  });
  it('a regression never lets the rank engine demote, even with the "immediate" demotion policy', () => {
    const g = guardDamage({ status: 'ok', data: 0 }, 63_688_974);
    const ev = evaluateRankRules({ ladder, damage: g.result, currentOrder: 13, policy: { mode: 'immediate' }, now: NOW });
    expect(ev.every((e) => e.evidence === 'unknown')).toBe(true);
  });
  it.each([[-5], ['abc'], [Number.NaN], [Number.MAX_SAFE_INTEGER + 10], [{}]])('unusable damage %j is incomplete, not zero', (v) => {
    const g = guardDamage({ status: 'ok', data: v as unknown }, 10); expect(g.result.status).toBe('incomplete'); expect(g.regression).toBeNull();
  });
  it('non-ok lookups pass through unchanged (error / rate_limited / not_found / incomplete)', () => {
    const cases: Fetched<unknown>[] = [{ status: 'error', message: 'x' }, { status: 'rate_limited' }, { status: 'not_found' }, { status: 'incomplete', missing: ['a'] }];
    for (const f of cases) expect(guardDamage(f, 100).result).toEqual(f);
  });
});

/**
 * Damage input guard for the (unchanged) rank engine. WarEra damage = `stats.damagesCount` of user.getUserLite (D2).
 * Evidence: lifetime damage only increases; the ranking snapshot lags. If a freshly read value is LOWER than the value stored for the
 * same link, the data cannot be trusted (game reset, wrong profile, API glitch): the result becomes UNKNOWN, so no rank role is removed
 * (and the stored baseline is not overwritten), and a `regression` is returned so the caller can write an audit event.
 */
import type { Fetched } from './sync-decision.js';
import { parseDamage } from './ranks.js';

export interface DamageRegression { previous: number; current: number }
export interface GuardedDamage {
  /** `ok` only for a trustworthy value; everything else makes every rank rule UNKNOWN (no removal). */
  result: Fetched<number>;
  regression: DamageRegression | null;
}

export function guardDamage(raw: Fetched<unknown>, lastStoredDamage: number | null): GuardedDamage {
  if (raw.status !== 'ok') return { result: raw as Fetched<number>, regression: null };
  const parsed = parseDamage(raw.data);
  if (!parsed.ok) return { result: { status: 'incomplete', missing: [`damage_${parsed.reason}`] }, regression: null };
  if (lastStoredDamage !== null && Number.isFinite(lastStoredDamage) && parsed.value < lastStoredDamage) {
    return { result: { status: 'incomplete', missing: ['damage_regression'] }, regression: { previous: lastStoredDamage, current: parsed.value } };
  }
  return { result: { status: 'ok', data: parsed.value }, regression: null };
}

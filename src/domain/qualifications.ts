import { Qualification } from '../api/evidence.js';

/** WarEra unit owner fact. In captured MU details, `user` follows the takeover target and differs
 * from formerOwner/managers/commanders. Those other fields must not override this qualification. */
export function evaluateUnitOwner(mu: unknown, expectedMuId: string, playerId: string, sourceComplete: boolean): Qualification {
  if (!sourceComplete || mu === null || typeof mu !== 'object') return 'unknown';
  const record = mu as Record<string, unknown>;
  if (record._id !== expectedMuId) return 'unknown';
  if (!Object.hasOwn(record, 'user') || typeof record.user !== 'string' || record.user.length === 0) return 'unknown';
  return record.user === playerId ? 'qualifies' : 'not_qualifies';
}

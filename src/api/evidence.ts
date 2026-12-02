export type EvidenceValue<T> =
  | { state: 'present'; value: T }
  | { state: 'null' }
  | { state: 'missing' }
  | { state: 'invalid'; receivedType: string };

export function readEvidence<T>(object: unknown, key: string, parse: (value: unknown) => T | undefined): EvidenceValue<T> {
  if (object === null || typeof object !== 'object' || !Object.hasOwn(object, key)) return { state: 'missing' };
  const raw = (object as Record<string, unknown>)[key];
  if (raw === null) return { state: 'null' };
  const parsed = parse(raw);
  return parsed === undefined ? { state: 'invalid', receivedType: Array.isArray(raw) ? 'array' : typeof raw } : { state: 'present', value: parsed };
}

export type FetchResult<T> =
  | { status: 'ok'; data: T; complete: true }
  | { status: 'not_found' }
  | { status: 'rate_limited'; retryAfterMs?: number }
  | { status: 'error'; code?: number; message: string }
  | { status: 'incomplete'; reason: string };

export type Qualification = 'qualifies' | 'not_qualifies' | 'unknown';

/** Safe by construction: missing/invalid/error/incomplete values never become a negative. */
export function decideMembership(ids: EvidenceValue<readonly string[]>, playerId: string, sourceComplete: boolean): Qualification {
  if (!sourceComplete || ids.state !== 'present') return 'unknown';
  return ids.value.includes(playerId) ? 'qualifies' : 'not_qualifies';
}

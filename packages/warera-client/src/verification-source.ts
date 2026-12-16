/**
 * Game-side half of company-name verification (owner D1), on top of `WareraClient`. Ownership is PROVED BY DATA, never assumed:
 *
 *   playerByName(name)       search.searchUsers (prefix search, at most 5 ids observed) -> user.getUserLite -> exact username match.
 *                            A saturated search (5 hits, none exact) cannot prove absence => `incomplete`, never `not_found`.
 *   playerCompanies(player)  user.getUserLite (exists?) -> company.getCompanies (cursor-walk to the terminal page) -> batched company.getById,
 *                            ALL read with `fresh` (a rename must be seen at once; no cached name is ever used as proof).
 *                            Only companies whose `user` is EXACTLY the player id are returned (managed / foreign companies prove nothing).
 *
 * Result contract (matches what the bot already does with `Fetched`):
 *   ok          -> the full, verified-complete list (may be empty: "code not found" is then a legitimate answer)
 *   not_found   -> the PLAYER does not exist (never a company)
 *   incomplete  -> any unreadable / null / malformed / truncated data (no check is consumed, nothing is recorded against the member)
 *   error / rate_limited -> API down or throttled (no check is consumed)
 * A missing company (404 right after being listed), a company without an owner field, a failed page, a cursor loop => `incomplete`: never a verdict.
 */
import type { Fetched } from '@aon/core';
import { WareraClient } from './client.js';
import { isObjectId } from './ids.js';

export interface PlayerIdentity { id: string; username: string | null }
export interface CompanyRef { id: string; name: string }
export interface PlayerCompanies { companies: CompanyRef[]; pages: number; /** companies listed for the player but owned by somebody else (they prove nothing) */ ignoredForeignOwner: number }

/** An error whose message says the DATA had the wrong shape (as opposed to the network/server failing) is `incomplete`. */
/** (HTTP 5xx with an unparseable / non-tRPC body is an OUTAGE, not a shape problem: those stay `error`.) */
const SHAPE = /^(null_result|invalid:|unexpected_envelope(_http_2\d\d)?$|unparseable_body_http_2\d\d$|batch_length_mismatch|batch_unexpected_response|missing_result)/;
const isShapeProblem = (message: string): boolean => SHAPE.test(message);
function downgrade<T>(r: Fetched<T>): Fetched<never> {
  if (r.status === 'error') return isShapeProblem(r.message) ? { status: 'incomplete', missing: [r.message.slice(0, 120)] } : r;
  if (r.status === 'ok') return { status: 'incomplete', missing: ['unexpected_ok'] };
  return r as Fetched<never>;
}
const rank = (r: Fetched<unknown>): number => (r.status === 'rate_limited' ? 3 : r.status === 'error' ? 2 : 1);

const norm = (s: string): string => s.normalize('NFC').trim().toLowerCase();

export class WareraVerificationSource {
  constructor(private readonly client: WareraClient) {}

  async playerByName(input: string): Promise<Fetched<PlayerIdentity>> {
    const name = input.trim();
    if (name.length < 1 || name.length > 40) return { status: 'error', message: 'invalid: username' };
    if (isObjectId(name)) {                                           // a pasted player id is as good as a name
      const u = await this.client.getUserLite(name, { fresh: true });
      return u.status === 'ok' ? { status: 'ok', data: { id: u.data.id, username: u.data.username } } : downgradeLookup(u);
    }
    const found = await this.client.searchUsers(name, { fresh: true });
    if (found.status !== 'ok') return downgradeLookup(found);
    if (found.data.length === 0) return { status: 'not_found' };
    const lites = await this.client.getUsersLite(found.data, { fresh: true });
    let failure: Fetched<never> | null = null; const exact: PlayerIdentity[] = [];
    for (const id of found.data) {
      const l = lites.get(id) ?? ({ status: 'error', message: 'missing_result' } as const);
      if (l.status === 'ok') { if (norm(l.data.username) === norm(name)) exact.push({ id: l.data.id, username: l.data.username }); continue; }
      if (l.status === 'not_found') continue;                          // vanished between search and read: it cannot be the match we can prove
      const d = downgrade(l); if (!failure || rank(d) > rank(failure)) failure = d;
    }
    if (exact.length === 1) return { status: 'ok', data: exact[0] as PlayerIdentity };
    if (exact.length > 1) {                                            // two accounts differing only in case/normalisation: only an exact-case match is unambiguous
      const same = exact.filter((e) => e.username === name);
      return same.length === 1 ? { status: 'ok', data: same[0] as PlayerIdentity } : { status: 'incomplete', missing: ['username_ambiguous'] };
    }
    if (failure) return failure;                                       // some candidate could not be read: absence is NOT proven
    return found.data.length >= 5 ? { status: 'incomplete', missing: ['search_saturated: send the player id instead'] } : { status: 'not_found' };
  }

  async playerCompanies(playerId: string): Promise<Fetched<PlayerCompanies>> {
    if (!isObjectId(playerId)) return { status: 'error', message: 'invalid_id: playerId' };
    const player = await this.client.getUserLite(playerId, { fresh: true });
    if (player.status !== 'ok') return downgradeLookup(player);        // not_found => the bot says "account not found"

    const walk = await this.client.listUserCompanyIds(playerId, { fresh: true });
    if (!walk.complete) return downgrade(walk.result);
    const ids = walk.items;
    if (ids.length === 0) return { status: 'ok', data: { companies: [], pages: walk.pages, ignoredForeignOwner: 0 } };

    const details = await this.client.getCompanies(ids, { fresh: true });
    let failure: Fetched<never> | null = null; const companies: CompanyRef[] = []; let foreign = 0;
    for (const id of ids) {
      const c = details.get(id) ?? ({ status: 'error', message: 'missing_result' } as const);
      if (c.status === 'ok') {
        if (c.data.id !== id) { failure = failure ?? { status: 'incomplete', missing: ['company_id_mismatch'] }; continue; }
        if (c.data.ownerId === playerId) companies.push({ id: c.data.id, name: c.data.name }); else foreign++;
        continue;
      }
      const d: Fetched<never> = c.status === 'not_found' ? { status: 'incomplete', missing: ['company_vanished'] } : downgrade(c);
      if (!failure || rank(d) > rank(failure)) failure = d;
    }
    if (failure) return failure;                                       // one unreadable company could be the one carrying the code
    return { status: 'ok', data: { companies, pages: walk.pages, ignoredForeignOwner: foreign } };
  }
}

/** For single-entity lookups: not_found stays not_found (the player is gone), shape problems become incomplete. */
function downgradeLookup<T>(r: Fetched<T>): Fetched<never> {
  if (r.status === 'not_found') return r;
  return downgrade(r);
}

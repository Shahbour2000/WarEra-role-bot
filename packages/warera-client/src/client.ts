/**
 * WarEra API facade. Only procedures backed by real probe evidence are exposed (see docs/WARERA_RUNTIME.md; the original plan is archived in docs/archive/warera-stages/WARERA_CLIENT_PLAN.md).
 * Not exposed on purpose (no fixture of a successful response): ranking.*, manager.getByCompanyId, user.getUserById (full profile).
 */
import type { Fetched } from '@aon/core';
import { FetchCache, stableKey } from './cache.js';
import { isObjectId } from './ids.js';
import { RateLimiter } from './limiter.js';
import { mapCitizenPage, mapCompany, mapCountries, mapGovernment, mapIdPage, mapMilitaryUnit, mapMuPage, mapParty, mapPartyPage, mapUserLite, mapUserSearch, mapUserSkills } from './mappers.js';
import type { CitizenRef, Company, Country, Government, MilitaryUnit, Party, UserLite, UserSkills } from './mappers.js';
import { paginate } from './pagination.js';
import type { Page, PagedResult } from './pagination.js';
import { WareraTransport } from './transport.js';
import type { CallSpec } from './transport.js';

export interface WareraClientOptions {
  baseUrl?: string;
  /** Shared budget, units per minute (D6: ~80; the server allows 100). */
  budgetPerMinute?: number;
  cacheTtlMs?: number;
  /** Procedures per batched request. Verified: 5 and 10 in one request cost one unit. Never exceeds 10 without new evidence. */
  maxBatchSize?: number;
  /** Page size for cursor listings. Verified accepted: 100. */
  pageSize?: number;
  maxPages?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  timeoutMs?: number;
  maxRetries?: number;
  maxInlineWaitMs?: number;
}

export interface CallOptions { /** Bypass the cache read (verification must see the current company name). */ fresh?: boolean }

export const DEFAULT_BASE_URL = 'https://api2.warera.io/trpc';
const badId = (what: string): Fetched<never> => ({ status: 'error', message: `invalid_id: ${what}` });

export class WareraClient {
  readonly limiter: RateLimiter;
  readonly transport: WareraTransport;
  readonly cache: FetchCache;
  private readonly maxBatch: number;
  private readonly pageSize: number;
  private readonly maxPages: number;

  constructor(o: WareraClientOptions = {}) {
    const now = o.now ?? Date.now;
    const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    this.limiter = new RateLimiter({ budgetPerWindow: o.budgetPerMinute ?? 80, windowMs: 60_000, now, sleep, ...(o.maxInlineWaitMs !== undefined ? { maxInlineWaitMs: o.maxInlineWaitMs } : {}) });
    this.transport = new WareraTransport({
      baseUrl: o.baseUrl ?? DEFAULT_BASE_URL, limiter: this.limiter, sleep,
      ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}), ...(o.random ? { random: o.random } : {}),
      ...(o.timeoutMs !== undefined ? { timeoutMs: o.timeoutMs } : {}), ...(o.maxRetries !== undefined ? { maxRetries: o.maxRetries } : {}),
      ...(o.maxInlineWaitMs !== undefined ? { maxInlineWaitMs: o.maxInlineWaitMs } : {}),
    });
    this.cache = new FetchCache(o.cacheTtlMs ?? 30_000, now);
    this.maxBatch = Math.min(10, Math.max(1, Math.floor(o.maxBatchSize ?? 10)));
    this.pageSize = o.pageSize ?? 100;
    this.maxPages = o.maxPages ?? 100;
  }

  // ---- generic: cached single call + mapper
  private one<T>(proc: string, input: unknown, map: (raw: unknown) => Fetched<T>, opts: CallOptions = {}): Promise<Fetched<T>> {
    return this.cache.get(stableKey(proc, input), async () => {
      const r = await this.transport.call(proc, input);
      if (r.status !== 'ok') return r;
      if (r.data === null || r.data === undefined) return { status: 'error', message: `null_result ${proc}` } as Fetched<T>;
      return map(r.data);
    }, opts);
  }

  // ---- generic: many ids of one procedure, batched, per-item results
  private many<T>(proc: string, ids: readonly string[], inputOf: (id: string) => unknown, map: (raw: unknown) => Fetched<T>, opts: CallOptions = {}): Promise<Map<string, Fetched<T>>> {
    const out = new Map<string, Fetched<T>>();
    const valid: string[] = [];
    for (const id of new Set(ids)) { if (isObjectId(id)) valid.push(id); else out.set(id, badId(`${proc}:${String(id).slice(0, 40)}`)); }
    const key = (id: string): string => stableKey(proc, inputOf(id));
    return this.cache.getMany<T>(valid.map(key), async (missingKeys) => {
      const byKey = new Map(valid.map((id) => [key(id), id]));
      const specs: CallSpec[] = missingKeys.map((k) => ({ proc, input: inputOf(byKey.get(k) as string) }));
      const results: Fetched<T>[] = [];
      for (let i = 0; i < specs.length; i += this.maxBatch) {
        const chunk = specs.slice(i, i + this.maxBatch);
        const raw = await this.transport.batch(chunk);
        for (const r of raw) results.push(r.status !== 'ok' ? r : r.data === null || r.data === undefined ? { status: 'error', message: `null_result ${proc}` } : map(r.data));
      }
      return results;
    }, opts).then((m) => {
      for (const id of valid) out.set(id, m.get(key(id)) ?? { status: 'error', message: 'missing_result' });
      return out;
    });
  }

  // ------------------------------------------------------------------ users
  getUserLite(userId: string, opts?: CallOptions): Promise<Fetched<UserLite>> {
    return isObjectId(userId) ? this.one('user.getUserLite', { userId }, mapUserLite, opts) : Promise.resolve(badId('userId'));
  }
  getUsersLite(userIds: readonly string[], opts?: CallOptions): Promise<Map<string, Fetched<UserLite>>> {
    return this.many('user.getUserLite', userIds, (userId) => ({ userId }), mapUserLite, opts);
  }
  getUserSkills(userId: string, opts?: CallOptions): Promise<Fetched<UserSkills>> {
    return isObjectId(userId) ? this.one('user.getUserSkills', { userId }, mapUserSkills, opts) : Promise.resolve(badId('userId'));
  }
  getUsersSkills(userIds: readonly string[], opts?: CallOptions): Promise<Map<string, Fetched<UserSkills>>> {
    return this.many('user.getUserSkills', userIds, (userId) => ({ userId }), mapUserSkills, opts);
  }
  /** At most 5 results observed; prefix search by name. */
  searchUsers(searchText: string, opts?: CallOptions): Promise<Fetched<string[]>> {
    const t = searchText.trim();
    if (t.length < 1 || t.length > 100) return Promise.resolve({ status: 'error', message: 'invalid_search_text' });
    return this.one('search.searchUsers', { searchText: t }, mapUserSearch, opts);
  }
  /** All citizens of a country (ids + createdAt). `result.status==='ok'` only if every page was read. */
  listCitizens(countryId: string, opts: CallOptions = {}): Promise<PagedResult<CitizenRef>> {
    if (!isObjectId(countryId)) return Promise.resolve(failedWalk(badId('countryId')));
    return paginate((cursor) => this.page('user.getUsersByCountry', { countryId, limit: this.pageSize, ...(cursor ? { cursor } : {}) }, mapCitizenPage, opts), { maxPages: this.maxPages, keyOf: (c) => c.id });
  }

  // ------------------------------------------------------------------ companies
  /** Company ids of a user (the list returns ids only; unknown user => empty list, NOT 404 — verified). Complete only when every page was read. */
  listUserCompanyIds(userId: string, opts: CallOptions = {}): Promise<PagedResult<string>> {
    if (!isObjectId(userId)) return Promise.resolve(failedWalk(badId('userId')));
    return paginate((cursor) => this.page('company.getCompanies', { userId, perPage: this.pageSize, ...(cursor ? { cursor } : {}) }, mapIdPage, opts), { maxPages: this.maxPages, keyOf: (id) => id });
  }
  getCompany(companyId: string, opts?: CallOptions): Promise<Fetched<Company>> {
    return isObjectId(companyId) ? this.one('company.getById', { companyId }, mapCompany, opts) : Promise.resolve(badId('companyId'));
  }
  getCompanies(companyIds: readonly string[], opts?: CallOptions): Promise<Map<string, Fetched<Company>>> {
    return this.many('company.getById', companyIds, (companyId) => ({ companyId }), mapCompany, opts);
  }

  // ------------------------------------------------------------------ countries
  /** Every country in one response (181 observed, no cursor). */
  getAllCountries(opts?: CallOptions): Promise<Fetched<Country[]>> {
    return this.one('country.getAllCountries', {}, mapCountries, opts);
  }

  // ------------------------------------------------------------------ government / parties / units
  getGovernment(countryId: string, opts?: CallOptions): Promise<Fetched<Government>> {
    return isObjectId(countryId) ? this.one('government.getByCountryId', { countryId }, mapGovernment, opts) : Promise.resolve(badId('countryId'));
  }
  getParty(partyId: string, opts?: CallOptions): Promise<Fetched<Party>> {
    return isObjectId(partyId) ? this.one('party.getById', { partyId }, mapParty, opts) : Promise.resolve(badId('partyId'));
  }
  listParties(countryId: string, opts: CallOptions = {}): Promise<PagedResult<Party>> {
    if (!isObjectId(countryId)) return Promise.resolve(failedWalk(badId('countryId')));
    return paginate((cursor) => this.page('party.getManyPaginated', { countryId, limit: this.pageSize, ...(cursor ? { cursor } : {}) }, mapPartyPage, opts), { maxPages: this.maxPages, keyOf: (p) => p.id });
  }
  getMilitaryUnit(muId: string, opts?: CallOptions): Promise<Fetched<MilitaryUnit>> {
    return isObjectId(muId) ? this.one('mu.getById', { muId }, mapMilitaryUnit, opts) : Promise.resolve(badId('muId'));
  }
  getMilitaryUnits(muIds: readonly string[], opts?: CallOptions): Promise<Map<string, Fetched<MilitaryUnit>>> {
    return this.many('mu.getById', muIds, (muId) => ({ muId }), mapMilitaryUnit, opts);
  }
  /** All units (the API has no country/user filter for this list — verified: such inputs are rejected with 400). */
  listMilitaryUnits(opts: CallOptions = {}): Promise<PagedResult<MilitaryUnit>> {
    return paginate((cursor) => this.page('mu.getManyPaginated', { limit: this.pageSize, ...(cursor ? { cursor } : {}) }, mapMuPage, opts), { maxPages: this.maxPages, keyOf: (u) => u.id });
  }

  // ------------------------------------------------------------------ diagnostics
  stats(): { limiter: RateLimiter['stats']; transport: WareraTransport['stats']; cache: FetchCache['stats'] } {
    return { limiter: { ...this.limiter.stats }, transport: { ...this.transport.stats }, cache: { ...this.cache.stats } };
  }

  /** Pages are not cached individually (cursors are time-sensitive), but identical concurrent page requests still share work. */
  private page<T>(proc: string, input: unknown, map: (raw: unknown) => Fetched<Page<T>>, opts: CallOptions): Promise<Fetched<Page<T>>> {
    return this.cache.get(`page|${stableKey(proc, input)}`, async () => {
      const r = await this.transport.call(proc, input);
      if (r.status !== 'ok') return r;
      if (r.data === null || r.data === undefined) return { status: 'error', message: `null_result ${proc}` } as Fetched<Page<T>>;
      return map(r.data);
    }, { ...opts, fresh: true, store: false });
  }
}

function failedWalk<T>(f: Fetched<never>): PagedResult<T> { return { result: f as Fetched<T[]>, items: [], complete: false, pages: 0 }; }

/**
 * Strict mappers from raw API data to domain types. No external schema library, no guessing:
 *  - a REQUIRED field that is absent        -> { status: 'incomplete', missing: [...] }   (UNKNOWN downstream, never "false")
 *  - a field present with the WRONG type    -> { status: 'error', message: 'invalid: ...' }
 *  - fields we do not use are ignored (the API adds fields; we never fail on extras)
 * Field provenance is stated per mapper: "raw fixture" (a captured API envelope) or "dataset" (summary derived from real calls).
 */
import type { Fetched } from '@aon/core';
import { isObjectId } from './ids.js';
import type { Page } from './pagination.js';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

class Reader {
  missing: string[] = [];
  bad: string[] = [];
  constructor(private readonly o: Obj, private readonly path = '') {}
  private p(k: string): string { return this.path ? `${this.path}.${k}` : k; }
  has(k: string): boolean { return this.o[k] !== undefined && this.o[k] !== null; }
  id(k: string): string { const v = this.o[k]; if (v === undefined || v === null) { this.missing.push(this.p(k)); return ''; } if (!isObjectId(v)) { this.bad.push(this.p(k)); return ''; } return v; }
  optId(k: string): string | null { const v = this.o[k]; if (v === undefined || v === null) return null; if (!isObjectId(v)) { this.bad.push(this.p(k)); return null; } return v; }
  str(k: string): string { const v = this.o[k]; if (v === undefined || v === null) { this.missing.push(this.p(k)); return ''; } if (typeof v !== 'string') { this.bad.push(this.p(k)); return ''; } return v; }
  optStr(k: string): string | null { const v = this.o[k]; if (v === undefined || v === null) return null; if (typeof v !== 'string') { this.bad.push(this.p(k)); return null; } return v; }
  optNum(k: string): number | null { const v = this.o[k]; if (v === undefined || v === null) return null; if (!isNum(v)) { this.bad.push(this.p(k)); return null; } return v; }
  num(k: string): number { const v = this.o[k]; if (v === undefined || v === null) { this.missing.push(this.p(k)); return 0; } if (!isNum(v)) { this.bad.push(this.p(k)); return 0; } return v; }
  optBool(k: string): boolean | null { const v = this.o[k]; if (v === undefined || v === null) return null; if (typeof v !== 'boolean') { this.bad.push(this.p(k)); return null; } return v; }
  idList(k: string, required: boolean): string[] | null {
    const v = this.o[k];
    if (v === undefined || v === null) { if (required) this.missing.push(this.p(k)); return null; }
    if (!Array.isArray(v) || v.some((x) => !isObjectId(x))) { this.bad.push(this.p(k)); return null; }
    return v as string[];
  }
  obj(k: string, required: boolean): Obj | null {
    const v = this.o[k];
    if (v === undefined || v === null) { if (required) this.missing.push(this.p(k)); return null; }
    if (!isObj(v)) { this.bad.push(this.p(k)); return null; }
    return v;
  }
  sub(k: string, required: boolean): Reader | null { const o = this.obj(k, required); return o ? new Reader(o, this.p(k)) : null; }
  adopt(r: Reader | null): void { if (r) { this.missing.push(...r.missing); this.bad.push(...r.bad); } }
  verdict<T>(value: () => T): Fetched<T> {
    if (this.bad.length) return { status: 'error', message: `invalid: ${this.bad.join(', ')}` };
    if (this.missing.length) return { status: 'incomplete', missing: this.missing };
    return { status: 'ok', data: value() };
  }
}

const asObj = (raw: unknown): Obj | null => (isObj(raw) ? raw : null);
const badRoot = (what: string): Fetched<never> => ({ status: 'error', message: `invalid: ${what} is not an object` });

// ------------------------------------------------------------------ user.getUserLite (raw fixture 001)
export interface UserLite {
  id: string;
  username: string;
  countryId: string | null;
  isActive: boolean | null;
  /** stats.damagesCount — the D2 damage-rank input. null = absent (unknown, never 0). */
  damagesCount: number | null;
  level: number | null;
  militaryRank: number | null;
  muId: string | null;
  presidentOf: string | null;
  congressMemberOf: string | null;
  createdAt: string | null;
}
export function mapUserLite(raw: unknown): Fetched<UserLite> {
  const o = asObj(raw); if (!o) return badRoot('user');
  const r = new Reader(o);
  const id = r.id('_id'); const username = r.str('username'); const countryId = r.optId('country');
  const stats = r.sub('stats', false); const damagesCount = stats ? stats.optNum('damagesCount') : null; r.adopt(stats);
  if (damagesCount !== null && damagesCount < 0) r.bad.push('stats.damagesCount');
  const leveling = r.sub('leveling', false); const level = leveling ? leveling.optNum('level') : null; r.adopt(leveling);
  const infos = r.sub('infos', false); const presidentOf = infos ? infos.optId('presidentOf') : null; const congressMemberOf = infos ? infos.optId('congressMemberOf') : null; r.adopt(infos);
  const isActive = r.optBool('isActive'); const militaryRank = r.optNum('militaryRank'); const muId = r.optId('mu'); const createdAt = r.optStr('createdAt');
  return r.verdict(() => ({ id, username, countryId, isActive, damagesCount, level, militaryRank, muId, presidentOf, congressMemberOf, createdAt }));
}

// ------------------------------------------------------------------ user.getUserSkills (dataset: skills_sample — levels + leveling verified; raw envelope not saved)
export interface UserSkills {
  id: string;
  /** leveling.totalSkillPoints — authoritative total for the D4 "percent of skill points" rule. */
  totalSkillPoints: number;
  spentSkillPoints: number | null;
  availableSkillPoints: number | null;
  /** skill code -> level. Unknown codes are passed through (D4 reports them for review instead of guessing). */
  levels: Record<string, number>;
  /** leveling.prestigeLevel. null = ABSENT (unknown: the D4 build rule must then refuse to classify, never assume 0). */
  prestigeLevel: number | null;
  /** skill code -> skills.<code>.prestige, only for skills that carry the field (observed: 16 of 20 profiles; 2 had a non-zero value). */
  skillPrestige: Record<string, number>;
}
export function mapUserSkills(raw: unknown): Fetched<UserSkills> {
  const o = asObj(raw); if (!o) return badRoot('skills');
  const r = new Reader(o);
  const id = r.id('_id');
  const leveling = r.sub('leveling', true); const totalSkillPoints = leveling ? leveling.num('totalSkillPoints') : 0;
  const spent = leveling ? leveling.optNum('spentSkillPoints') : null; const avail = leveling ? leveling.optNum('availableSkillPoints') : null;
  const prestigeLevel = leveling ? leveling.optNum('prestigeLevel') : null; r.adopt(leveling);
  if (leveling && (totalSkillPoints < 0 || (spent !== null && spent < 0) || (avail !== null && avail < 0))) r.bad.push('leveling.*');
  const skills = r.obj('skills', true); const levels: Record<string, number> = {}; const skillPrestige: Record<string, number> = {};
  if (skills) for (const [code, v] of Object.entries(skills)) {
    if (!isObj(v) || !isNum(v['level']) || v['level'] < 0 || !Number.isInteger(v['level'])) { r.bad.push(`skills.${code}.level`); continue; }
    levels[code] = v['level'];
    if (v['prestige'] !== undefined && v['prestige'] !== null) { if (!isNum(v['prestige']) || v['prestige'] < 0 || !Number.isInteger(v['prestige'])) r.bad.push(`skills.${code}.prestige`); else skillPrestige[code] = v['prestige']; }
  }
  if (skills && Object.keys(skills).length === 0) r.missing.push('skills.*');
  return r.verdict(() => ({ id, totalSkillPoints, spentSkillPoints: spent, availableSkillPoints: avail, levels, prestigeLevel, skillPrestige }));
}

// ------------------------------------------------------------------ company.getById (dataset: companies_getById — keys _id,user,region,itemCode,isFull,name verified; ownerEqualsQueried=true)
export interface Company { id: string; ownerId: string; name: string; regionId: string | null; itemCode: string | null }
export function mapCompany(raw: unknown): Fetched<Company> {
  const o = asObj(raw); if (!o) return badRoot('company');
  const r = new Reader(o);
  const id = r.id('_id'); const ownerId = r.id('user'); const name = r.str('name'); const regionId = r.optId('region'); const itemCode = r.optStr('itemCode');
  return r.verdict(() => ({ id, ownerId, name, regionId, itemCode }));
}

// ------------------------------------------------------------------ company.getCompanies (raw fixtures 011, 019–021): items = company IDS (not objects)
export function mapIdPage(raw: unknown): Fetched<Page<string>> {
  const o = asObj(raw); if (!o) return badRoot('page');
  if (!Array.isArray(o['items'])) return o['items'] === undefined ? { status: 'incomplete', missing: ['items'] } : { status: 'error', message: 'invalid: items' };
  if (o['items'].some((x) => !isObjectId(x))) return { status: 'error', message: 'invalid: items[] contains a non-id' };
  return pageOf(o, o['items'] as string[]);
}
function pageOf<T>(o: Obj, items: T[]): Fetched<Page<T>> {
  const c = o['nextCursor'];
  if (c === undefined || c === null) return { status: 'ok', data: { items, nextCursor: null } };
  if (typeof c !== 'string' || c.length === 0) return { status: 'error', message: 'invalid: nextCursor' };
  return { status: 'ok', data: { items, nextCursor: c } };
}

// ------------------------------------------------------------------ user.getUsersByCountry (raw fixtures 023/024): items {_id, createdAt}
export interface CitizenRef { id: string; createdAt: string | null }
export function mapCitizenPage(raw: unknown): Fetched<Page<CitizenRef>> {
  const o = asObj(raw); if (!o) return badRoot('page');
  if (!Array.isArray(o['items'])) return o['items'] === undefined ? { status: 'incomplete', missing: ['items'] } : { status: 'error', message: 'invalid: items' };
  const items: CitizenRef[] = [];
  for (const [i, it] of o['items'].entries()) {
    if (!isObj(it) || !isObjectId(it['_id'])) return { status: 'error', message: `invalid: items[${i}]._id` };
    items.push({ id: it['_id'], createdAt: typeof it['createdAt'] === 'string' ? it['createdAt'] : null });
  }
  return pageOf(o, items);
}

// ------------------------------------------------------------------ search.searchUsers (raw fixture 028): array of ids (at most 5 observed)
export function mapUserSearch(raw: unknown): Fetched<string[]> {
  if (!Array.isArray(raw)) return { status: 'error', message: 'invalid: search result is not an array' };
  if (raw.some((x) => !isObjectId(x))) return { status: 'error', message: 'invalid: search result contains a non-id' };
  return { status: 'ok', data: raw as string[] };
}

// ------------------------------------------------------------------ country.getAllCountries (raw fixture 029): array of country documents
export interface Country { id: string; name: string; code: string }
function mapCountry(raw: unknown): Fetched<Country> {
  const o = asObj(raw); if (!o) return badRoot('country');
  const r = new Reader(o);
  const id = r.id('_id'); const name = r.str('name'); const code = r.str('code');
  return r.verdict(() => ({ id, name, code }));
}
/** All or nothing: a shortened or empty list would make existing countries look nonexistent. */
export function mapCountries(raw: unknown): Fetched<Country[]> {
  if (!Array.isArray(raw)) return { status: 'error', message: 'invalid: country list is not an array' };
  if (raw.length === 0) return { status: 'incomplete', missing: ['countries'] };
  const countries: Country[] = [];
  for (const [i, it] of raw.entries()) {
    const m = mapCountry(it);
    if (m.status !== 'ok') return { status: 'incomplete', missing: [`items[${i}]: ${m.status === 'incomplete' ? m.missing.join('|') : m.status === 'error' ? m.message : m.status}`] };
    countries.push(m.data);
  }
  return { status: 'ok', data: countries };
}

// ------------------------------------------------------------------ government (raw: government_census.json, 181 countries)
export interface Minister { userId: string; /** standard position code, e.g. minOfDefense, advisor, chiefOfStaff */ title: string; /** free-text label; present on custom positions */ customTitle: string | null }
export interface Government {
  id: string;
  countryId: string;
  /** null = the API has no president for the country (observed: 1 of 181). */
  presidentId: string | null;
  vicePresidentId: string | null;
  ministers: Minister[];
  congressMemberIds: string[];
  /** Display names for president / vicePresident ONLY (observed keys). This is NOT a registry of custom positions. */
  customTitles: { president: string | null; vicePresident: string | null };
}
export function mapGovernment(raw: unknown): Fetched<Government> {
  const o = asObj(raw); if (!o) return badRoot('government');
  const r = new Reader(o);
  const id = r.id('_id'); const countryId = r.id('country'); const presidentId = r.optId('president'); const vicePresidentId = r.optId('vicePresident');
  const congress = r.idList('congressMembers', false) ?? [];
  const ministers: Minister[] = [];
  if (!Array.isArray(o['ministers'])) { if (o['ministers'] === undefined || o['ministers'] === null) r.missing.push('ministers'); else r.bad.push('ministers'); }
  else for (const [i, m] of o['ministers'].entries()) {
    if (!isObj(m)) { r.bad.push(`ministers[${i}]`); continue; }
    const mr = new Reader(m, `ministers[${i}]`);
    const userId = mr.id('user'); const title = mr.str('title'); const customTitle = mr.optStr('customTitle');
    r.adopt(mr); ministers.push({ userId, title, customTitle });
  }
  const ct = r.sub('customTitles', false);
  const customTitles = { president: ct ? ct.optStr('president') : null, vicePresident: ct ? ct.optStr('vicePresident') : null }; r.adopt(ct);
  return r.verdict(() => ({ id, countryId, presidentId, vicePresidentId, ministers, congressMemberIds: congress, customTitles }));
}

// ------------------------------------------------------------------ party (raw fixture 025 list items; party.getById shares the document shape — members[] verified in earlier M1 probe)
/** `leaderId` / `treasurerId` are absent on many parties (leader absent 18/128, treasurer absent 88/128 in probe v3); when present they are members. null = no such officer. */
export interface Party { id: string; name: string; countryId: string | null; memberIds: string[]; councilMemberIds: string[]; leaderId: string | null; treasurerId: string | null }
export function mapParty(raw: unknown): Fetched<Party> {
  const o = asObj(raw); if (!o) return badRoot('party');
  const r = new Reader(o);
  const id = r.id('_id'); const name = r.str('name'); const countryId = r.optId('country');
  const memberIds = r.idList('members', true) ?? []; const councilMemberIds = r.idList('councilMembers', false) ?? [];
  const leaderId = r.optId('leader'); const treasurerId = r.optId('treasurer');
  return r.verdict(() => ({ id, name, countryId, memberIds, councilMemberIds, leaderId, treasurerId }));
}
export function mapPartyPage(raw: unknown): Fetched<Page<Party>> { return mapDocPage(raw, mapParty); }

// ------------------------------------------------------------------ military unit (raw fixtures 026, 027)
export interface MilitaryUnit {
  id: string; name: string;
  /** mu.user — authoritative Unit Owner (D3). */
  ownerId: string;
  countryId: string | null; regionId: string | null;
  memberIds: string[];
  /** roles.commanders — Unit Commander (D3). null = `roles` absent => UNKNOWN, not "no commanders". */
  commanderIds: string[] | null;
  managerIds: string[] | null;
}
export function mapMilitaryUnit(raw: unknown): Fetched<MilitaryUnit> {
  const o = asObj(raw); if (!o) return badRoot('mu');
  const r = new Reader(o);
  const id = r.id('_id'); const name = r.str('name'); const ownerId = r.id('user'); const countryId = r.optId('country'); const regionId = r.optId('region');
  const memberIds = r.idList('members', true) ?? [];
  const roles = r.sub('roles', false);
  const commanderIds = roles ? roles.idList('commanders', false) : null; const managerIds = roles ? roles.idList('managers', false) : null; r.adopt(roles);
  return r.verdict(() => ({ id, name, ownerId, countryId, regionId, memberIds, commanderIds, managerIds }));
}
export function mapMuPage(raw: unknown): Fetched<Page<MilitaryUnit>> { return mapDocPage(raw, mapMilitaryUnit); }

function mapDocPage<T>(raw: unknown, one: (x: unknown) => Fetched<T>): Fetched<Page<T>> {
  const o = asObj(raw); if (!o) return badRoot('page');
  if (!Array.isArray(o['items'])) return o['items'] === undefined ? { status: 'incomplete', missing: ['items'] } : { status: 'error', message: 'invalid: items' };
  const items: T[] = [];
  for (const [i, it] of o['items'].entries()) {
    const m = one(it);
    // one bad document makes the whole page unusable: a silently shortened list would look like "members left"
    if (m.status !== 'ok') return { status: 'incomplete', missing: [`items[${i}]: ${m.status === 'incomplete' ? m.missing.join('|') : m.status === 'error' ? m.message : m.status}`] };
    items.push(m.data);
  }
  return pageOf(o, items);
}

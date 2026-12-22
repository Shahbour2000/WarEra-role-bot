import { describe, expect, it } from 'vitest';
import { mapCitizenPage, mapCompany, mapCountries, mapGovernment, mapMilitaryUnit, mapMuPage, mapParty, mapPartyPage, mapUserLite, mapUserSearch, mapUserSkills } from '../src/mappers.js';
import { fixture, json } from './helpers.js';

const data = (prefix: string): any => (fixture(prefix).response.body as any).result.data;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const ID = 'a'.repeat(24);

describe('mapUserLite (raw fixture 001)', () => {
  it('maps the real profile', () => {
    expect(mapUserLite(data('001'))).toEqual({ status: 'ok', data: expect.objectContaining({
      id: '6a5c1e58e6be3b582b0baf3e', username: 'GuiltyCarrot', countryId: '6813b6d546e731854c7ac845', damagesCount: 63688974, level: 44,
      militaryRank: 89, muId: '69f562f5747ceee9f38d631d', presidentOf: '6813b6d546e731854c7ac845', congressMemberOf: '6813b6d546e731854c7ac845', isActive: true,
    }) });
  });
  it('missing id/username -> incomplete (UNKNOWN), listing the fields', () => {
    const d = clone(data('001')); delete d._id; delete d.username;
    expect(mapUserLite(d)).toEqual({ status: 'incomplete', missing: ['_id', 'username'] });
  });
  it('absent stats.damagesCount is null (unknown), never 0', () => {
    const d = clone(data('001')); delete d.stats; const r = mapUserLite(d); expect(r.status === 'ok' && r.data.damagesCount).toBe(null);
  });
  it.each([['damagesCount string', (d: any) => { d.stats.damagesCount = '63688974'; }], ['negative damage', (d: any) => { d.stats.damagesCount = -1; }], ['NaN damage', (d: any) => { d.stats.damagesCount = NaN; }],
    ['bad country id', (d: any) => { d.country = 'egypt'; }], ['bad mu id', (d: any) => { d.mu = 5; }], ['isActive string', (d: any) => { d.isActive = 'yes'; }]])('invalid: %s -> error', (_n, f) => {
    const d = clone(data('001')); f(d); expect(mapUserLite(d).status).toBe('error');
  });
  it('a user without country/mu maps to null (not an error)', () => {
    const d = clone(data('001')); delete d.country; delete d.mu; const r = mapUserLite(d); expect(r.status === 'ok' && [r.data.countryId, r.data.muId]).toEqual([null, null]);
  });
  it.each([null, undefined, 'x', 5, [], true])('non-object %j -> error', (v) => { expect(mapUserLite(v).status).toBe('error'); });
});

describe('mapUserSkills (dataset skills_sample: levels + leveling.totalSkillPoints)', () => {
  const rows = json('skills_sample.json').items as any[];
  const raw = (r: any) => ({ _id: r.id, leveling: r.leveling, skills: r.skills });
  it('maps every sampled real profile; levels are integers; totalSkillPoints is leveling.totalSkillPoints', () => {
    for (const r of rows) {
      const m = mapUserSkills(raw(r)); expect(m.status).toBe('ok');
      if (m.status === 'ok') { expect(m.data.totalSkillPoints).toBe(r.leveling.totalSkillPoints); expect(Object.keys(m.data.levels).sort()).toEqual(Object.keys(r.skills).sort()); }
    }
  });
  it('exposes leveling.prestigeLevel and per-skill prestige (2 of the 20 real profiles have prestige 1)', () => {
    const all = json('skills_sample.json').items as any[];
    const ms = all.map((r) => mapUserSkills({ _id: r.id, leveling: r.leveling, skills: r.skills }));
    expect(ms.every((m) => m.status === 'ok')).toBe(true);
    const withPrestige = ms.filter((m) => m.status === 'ok' && m.data.prestigeLevel !== null && m.data.prestigeLevel > 0);
    expect(withPrestige.length).toBe(all.filter((r) => r.leveling.prestigeLevel > 0).length);
    const m0 = ms[0]; expect(m0?.status === 'ok' && m0.data.prestigeLevel).toBe(0);
  });
  it('absent prestigeLevel is null (unknown, never 0); bad prestige values are errors', () => {
    const base = { _id: ID, leveling: { totalSkillPoints: 4 }, skills: { attack: { level: 0, prestige: 0 } } };
    const m = mapUserSkills(base); expect(m.status === 'ok' && [m.data.prestigeLevel, m.data.skillPrestige]).toEqual([null, { attack: 0 }]);
    expect(mapUserSkills({ ...base, skills: { attack: { level: 0, prestige: -1 } } }).status).toBe('error');
    expect(mapUserSkills({ ...base, skills: { attack: { level: 0, prestige: 'x' } } }).status).toBe('error');
    expect(mapUserSkills({ ...base, leveling: { totalSkillPoints: 4, prestigeLevel: 'x' } }).status).toBe('error');
  });
  it('passes unknown skill codes through (D4 reports them, nothing is invented)', () => {
    const d = raw(rows[0]); d.skills.brandNewSkill = { level: 3 }; const m = mapUserSkills(d); expect(m.status === 'ok' && m.data.levels['brandNewSkill']).toBe(3);
  });
  it('missing leveling or skills -> incomplete, never zero points', () => {
    expect(mapUserSkills({ _id: ID, skills: { attack: { level: 1 } } })).toEqual({ status: 'incomplete', missing: ['leveling'] });
    expect(mapUserSkills({ _id: ID, leveling: { totalSkillPoints: 4 } })).toEqual({ status: 'incomplete', missing: ['skills'] });
    expect(mapUserSkills({ _id: ID, leveling: {}, skills: { attack: { level: 1 } } })).toEqual({ status: 'incomplete', missing: ['leveling.totalSkillPoints'] });
    expect(mapUserSkills({ _id: ID, leveling: { totalSkillPoints: 4 }, skills: {} })).toEqual({ status: 'incomplete', missing: ['skills.*'] });
  });
  it.each([['negative total', { totalSkillPoints: -1 }, { attack: { level: 1 } }], ['string level', { totalSkillPoints: 4 }, { attack: { level: '1' } }],
    ['fractional level', { totalSkillPoints: 4 }, { attack: { level: 1.5 } }], ['negative level', { totalSkillPoints: 4 }, { attack: { level: -1 } }], ['skill not an object', { totalSkillPoints: 4 }, { attack: 7 }]])('invalid %s -> error', (_n, leveling, skills) => {
    expect(mapUserSkills({ _id: ID, leveling, skills }).status).toBe('error');
  });
});

describe('mapCompany (dataset companies_sample: _id,user,name,region verified; owner == queried user)', () => {
  const rows = json('companies_sample.json').items as any[];
  it('maps real companies', () => {
    for (const r of rows) { const m = mapCompany({ _id: r.companyId, user: r.ownerField, region: r.region, name: r.name }); expect(m).toEqual({ status: 'ok', data: { id: r.companyId, ownerId: r.ownerField, name: r.name, regionId: r.region, itemCode: null } }); }
  });
  it('missing name/owner -> incomplete (a verification must never succeed on partial data)', () => {
    expect(mapCompany({ _id: ID })).toEqual({ status: 'incomplete', missing: ['user', 'name'] });
  });
  it('name of the wrong type / bad owner id -> error', () => { expect(mapCompany({ _id: ID, user: ID, name: 5 }).status).toBe('error'); expect(mapCompany({ _id: ID, user: 'bob', name: 'x' }).status).toBe('error'); });
  it('keeps the exact name string (verification compares it)', () => { const m = mapCompany({ _id: ID, user: ID, name: '  Steel 01 [AB12CD] ' }); expect(m.status === 'ok' && m.data.name).toBe('  Steel 01 [AB12CD] '); });
});

describe('government (raw census records)', () => {
  const s = json('government_sample.json');
  it('Egypt: president, VP, ministers with standard titles', () => {
    const m = mapGovernment(s.egypt.government); expect(m.status).toBe('ok');
    if (m.status === 'ok') { expect(m.data.countryId).toBe('6813b6d546e731854c7ac845'); expect(m.data.presidentId).toBe(s.egypt.government.president); expect(m.data.ministers.length).toBe(6); expect(m.data.ministers.every((x) => x.title.length > 0)).toBe(true); }
  });
  it('a country with no president maps to null (observed in real data) without being an error', () => {
    const m = mapGovernment(s.no_president.government); expect(m.status === 'ok' && m.data.presidentId).toBe(null);
  });
  it('a government with an empty ministers list is valid: zero holders', () => {
    const m = mapGovernment(s.empty_ministers.government); expect(m.status === 'ok' && m.data.ministers).toEqual([]);
  });
  it('custom positions exist ONLY as customTitle on a minister; customTitles holds only president/vicePresident names', () => {
    const c = mapGovernment(s.custom_minister.government); expect(c.status === 'ok' && c.data.ministers.some((x) => x.customTitle)).toBe(true);
    const t = mapGovernment(s.custom_titles.government); expect(t.status === 'ok' && Object.keys(t.data.customTitles).sort()).toEqual(['president', 'vicePresident']);
  });
  it('missing ministers array -> incomplete (NOT "no ministers": that would look like a vacancy)', () => {
    const g = clone(s.egypt.government); delete g.ministers; expect(mapGovernment(g)).toEqual({ status: 'incomplete', missing: ['ministers'] });
  });
  it('a minister without user/title -> incomplete; with bad user id -> error; non-object minister -> error', () => {
    const g = clone(s.egypt.government); g.ministers[0] = { title: 'advisor' }; expect(mapGovernment(g)).toEqual({ status: 'incomplete', missing: ['ministers[0].user'] });
    const h = clone(s.egypt.government); h.ministers[0].user = 'nobody'; expect(mapGovernment(h).status).toBe('error');
    const k = clone(s.egypt.government); k.ministers[1] = 'x'; expect(mapGovernment(k).status).toBe('error');
  });
  it('ministers: null -> incomplete, ministers: "x" -> error', () => {
    const g = clone(s.egypt.government); g.ministers = null; expect(mapGovernment(g).status).toBe('incomplete'); g.ministers = 'x'; expect(mapGovernment(g).status).toBe('error');
  });
  it('every sampled real government maps', () => { for (const v of Object.values<any>(s)) expect(mapGovernment(v.government).status).toBe('ok'); });
});

describe('party (raw fixture 025)', () => {
  it('the real list of 23 Egyptian parties maps; no cursor on the last page', () => {
    const p = mapPartyPage(data('025')); expect(p.status).toBe('ok'); if (p.status === 'ok') { expect(p.data.items.length).toBe(23); expect(p.data.nextCursor).toBe(null); expect(p.data.items.every((x) => Array.isArray(x.memberIds))).toBe(true); }
  });
  it('a party without members[] -> incomplete (empty membership must be real, not a hole)', () => { expect(mapParty({ _id: ID, name: 'x' })).toEqual({ status: 'incomplete', missing: ['members'] }); });
  it('one bad party makes the whole page unusable (a shortened list would look like members leaving)', () => {
    const d = clone(data('025')); delete d.items[3].members; const p = mapPartyPage(d); expect(p.status).toBe('incomplete'); if (p.status === 'incomplete') expect(p.missing[0]).toMatch(/^items\[3\]/);
  });
  it('leader / treasurer are read when present (real fixture: most parties have a leader) and null when absent', () => {
    const p = mapPartyPage(data('025')); expect(p.status === 'ok' && p.data.items.some((x) => x.leaderId !== null)).toBe(true);
    expect(p.status === 'ok' && p.data.items.every((x) => x.leaderId === null || x.memberIds.includes(x.leaderId))).toBe(true);
    const m = mapParty({ _id: ID, name: 'x', members: [ID], leader: ID, treasurer: ID }); expect(m.status === 'ok' && [m.data.leaderId, m.data.treasurerId]).toEqual([ID, ID]);
    expect(mapParty({ _id: ID, name: 'x', members: [], leader: 'bob' }).status).toBe('error');
  });
  it('councilMembers default to []', () => { const m = mapParty({ _id: ID, name: 'x', members: [] }); expect(m.status === 'ok' && m.data.councilMemberIds).toEqual([]); });
});

describe('military unit (raw fixtures 026/027)', () => {
  it('maps the real unit: owner = mu.user, commanders = roles.commanders', () => {
    const m = mapMilitaryUnit(data('026')); expect(m.status).toBe('ok');
    if (m.status === 'ok') { expect(m.data.ownerId).toBe('69ce41a23efc66a8eb214879'); expect(m.data.commanderIds?.length).toBe(7); expect(m.data.memberIds.length).toBe(22); expect(m.data.name).toBe('Kemet-Core'); }
  });
  it('roles absent => commanders null (UNKNOWN), not an empty list', () => {
    const d = clone(data('026')); delete d.roles; const m = mapMilitaryUnit(d); expect(m.status === 'ok' && m.data.commanderIds).toBe(null);
  });
  it('roles present with commanders [] => genuinely none', () => {
    const d = clone(data('026')); d.roles = { commanders: [], managers: [] }; const m = mapMilitaryUnit(d); expect(m.status === 'ok' && m.data.commanderIds).toEqual([]);
  });
  it('missing owner -> incomplete', () => { const d = clone(data('026')); delete d.user; expect(mapMilitaryUnit(d)).toEqual({ status: 'incomplete', missing: ['user'] }); });
  it('page of units with a cursor maps (fixture 027, trimmed to 4)', () => { const p = mapMuPage(data('027')); expect(p.status).toBe('ok'); if (p.status === 'ok') { expect(p.data.items.length).toBe(4); expect(p.data.nextCursor).toMatch(/^v2\./); expect(p.data.items[0]?.countryId).toBeTruthy(); } });
});

describe('lists and search', () => {
  it('citizens page: items {_id,createdAt} + cursor (fixture 023)', () => { const p = mapCitizenPage(data('023')); expect(p.status === 'ok' && [p.data.items.length, typeof p.data.nextCursor]).toEqual([100, 'string']); });
  it('citizen with a bad id -> error; items missing -> incomplete', () => {
    expect(mapCitizenPage({ items: [{ _id: 'x' }] }).status).toBe('error'); expect(mapCitizenPage({})).toEqual({ status: 'incomplete', missing: ['items'] });
  });
  it('empty-string cursor is invalid', () => { expect(mapCitizenPage({ items: [], nextCursor: '' }).status).toBe('error'); });
  it('search result: array of ids (fixture 028)', () => { const r = mapUserSearch(data('028')); expect(r.status === 'ok' && r.data.length).toBe(5); expect(mapUserSearch({ a: 1 }).status).toBe('error'); expect(mapUserSearch(['x']).status).toBe('error'); });
});

describe('mapCountries (raw fixture 029)', () => {
  it('one bad entry makes the whole list unusable instead of shortening it', () => {
    const list = clone(data('029')); delete list[1].name;
    expect(mapCountries(list)).toEqual({ status: 'incomplete', missing: ['items[1]: name'] });
  });
  it('an empty list is unknown, and a non-array is an error', () => {
    expect(mapCountries([])).toEqual({ status: 'incomplete', missing: ['countries'] });
    expect(mapCountries({ items: [] }).status).toBe('error');
  });
});

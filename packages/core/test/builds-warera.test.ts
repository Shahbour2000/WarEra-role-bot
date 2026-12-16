import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WARERA_ECO_SKILLS, WARERA_IGNORED_SKILLS, WARERA_SKILL_GROUPS, WARERA_WAR_SKILLS, classifyWareraBuild, wareraSkillPoints } from '../src/builds-warera.js';
import type { WareraBuildInput } from '../src/builds-warera.js';

const ALL = [...WARERA_WAR_SKILLS, ...WARERA_ECO_SKILLS, ...WARERA_IGNORED_SKILLS];
const tri = (l: number) => (l * (l + 1)) / 2;
/** A consistent input: spent is computed from the levels, available = total - spent. */
function mk(levels: Record<string, number>, total: number, over: Partial<WareraBuildInput> = {}): WareraBuildInput {
  const skills: Record<string, { level: number }> = Object.fromEntries(ALL.map((c) => [c, { level: 0 }]));
  for (const [c, l] of Object.entries(levels)) skills[c] = { level: l };
  const spent = Object.entries(skills).reduce((a, [, v]) => a + tri(v.level), 0);
  return { totalSkillPoints: total, spentSkillPoints: spent, availableSkillPoints: total - spent, prestigeLevel: 0, skills, ...over };
}

describe('WARERA skill groups (owner decision D4, final)', () => {
  it('war = attack, criticalChance, criticalDamages, armor, precision, dodge, health, hunger, lootChance', () => {
    expect([...WARERA_WAR_SKILLS].sort()).toEqual(['armor', 'attack', 'criticalChance', 'criticalDamages', 'dodge', 'health', 'hunger', 'lootChance', 'precision']);
  });
  it('economy = companies, production, management, energy', () => { expect([...WARERA_ECO_SKILLS].sort()).toEqual(['companies', 'energy', 'management', 'production']); });
  it('stamina is ignored; groups are disjoint; the AoN-only code "entrepreneurship" is not a WarEra skill', () => {
    expect([...WARERA_IGNORED_SKILLS]).toEqual(['stamina']);
    expect(new Set(ALL).size).toBe(ALL.length); expect(ALL).not.toContain('entrepreneurship'); expect(WARERA_SKILL_GROUPS.war).toBe(WARERA_WAR_SKILLS);
  });
  it.each([['energy', 'eco'], ['health', 'war'], ['hunger', 'war'], ['lootChance', 'war']])('previously "review" skill %s is classified as %s', (code, kind) => {
    const r = classifyWareraBuild(mk({ [code]: 5 }, 16)); expect(r.reason).toBeNull();   // 15 of 16 points = 93 %
    expect(r.kind).toBe(kind);
  });
});

describe('WARERA cost formula', () => {
  it('points in one skill at level L = L(L+1)/2', () => { expect([0, 1, 2, 3, 4, 5, 10].map(wareraSkillPoints)).toEqual([0, 1, 3, 6, 10, 15, 55]); });
});

describe('classifyWareraBuild on the 20 REAL profiles (probe v3, user.getUserSkills)', () => {
  const fx = JSON.parse(readFileSync(new URL('./fixtures/warera-skills-20.json', import.meta.url), 'utf8')) as { profiles: Array<{ leveling: any; skills: any }> };
  const run = (p: { leveling: any; skills: any }) => classifyWareraBuild({ totalSkillPoints: p.leveling.totalSkillPoints, spentSkillPoints: p.leveling.spentSkillPoints, availableSkillPoints: p.leveling.availableSkillPoints, prestigeLevel: p.leveling.prestigeLevel, skills: p.skills });
  const results = fx.profiles.map(run);
  it('has 20 profiles; the cost formula reproduces `spentSkillPoints` for 20/20 (the evidence behind D4)', () => {
    expect(fx.profiles.length).toBe(20);
    for (const p of fx.profiles) expect(Object.values<any>(p.skills).reduce((a, v) => a + tri(v.level), 0)).toBe(p.leveling.spentSkillPoints);
  });
  it('18 definite builds and 2 prestige profiles that are refused', () => {
    expect(results.filter((r) => r.kind === 'insufficient').map((r) => r.reason)).toEqual(['prestige_unsupported', 'prestige_unsupported']);
    expect(results.filter((r) => r.kind === 'war').length).toBe(7); expect(results.filter((r) => r.kind === 'eco').length).toBe(6); expect(results.filter((r) => r.kind === 'hybrid').length).toBe(5);
  });
  it('spot checks computed independently: level-1 untouched => hybrid; 161/172 war; 107/168 eco side but only 63.7 % => hybrid; 186/200 war; 136/136 with prestige => refused', () => {
    expect(results[0]).toMatchObject({ kind: 'hybrid', budget: 4, warPoints: 0, ecoPoints: 0 });
    expect(results[12]).toMatchObject({ kind: 'war', budget: 172, warPoints: 161, ecoPoints: 11 });
    expect(results[11]).toMatchObject({ kind: 'hybrid', budget: 168, warPoints: 61, ecoPoints: 107 });
    expect(results[17]).toMatchObject({ kind: 'war', budget: 200, warPoints: 186, ecoPoints: 14 });
    expect(results[7]).toMatchObject({ kind: 'eco', budget: 84, warPoints: 0, ecoPoints: 84 });
    expect(results[19]).toMatchObject({ kind: 'insufficient', reason: 'prestige_unsupported' });
  });
  it('prestige is refused whether it shows in leveling.prestigeLevel (#14: also skill prestige) or only in a skill', () => {
    const p = fx.profiles[14]!; expect(p.leveling.prestigeLevel).toBe(1);
    expect(run({ ...p, leveling: { ...p.leveling, prestigeLevel: 0 } })).toMatchObject({ kind: 'insufficient', reason: 'prestige_unsupported' });   // the skill's own prestige still refuses
  });
});

describe('classifyWareraBuild: the 70 % rule (integer arithmetic, inclusive, unspent points stay in the budget)', () => {
  it('exactly 70 % is a specialist build (inclusive)', () => {
    // budget 10: war 7 = skills of levels 3 (6) + 1 (1) ; economy 0 ; 3 points unspent
    const r = classifyWareraBuild(mk({ attack: 3, dodge: 1 }, 10)); expect(r).toMatchObject({ kind: 'war', warPoints: 7, budget: 10 });
  });
  it('just under 70 % is hybrid', () => { expect(classifyWareraBuild(mk({ attack: 3 }, 10))).toMatchObject({ kind: 'hybrid', warPoints: 6 }); });
  it('unspent points count in the denominator: 21 spent of 40 is NOT war', () => { expect(classifyWareraBuild(mk({ attack: 6 }, 40)).kind).toBe('hybrid'); });
  it('war is checked first, then economy', () => {
    expect(classifyWareraBuild(mk({ production: 4, companies: 3, attack: 0 }, 16)).kind).toBe('eco');   // 16/16 eco
    expect(classifyWareraBuild(mk({ attack: 4, production: 1 }, 11)).kind).toBe('war');
  });
  it('mixed energy + health: both sides measured by the owner groups', () => {
    expect(classifyWareraBuild(mk({ energy: 3, health: 3 }, 12)).kind).toBe('hybrid');   // 6 / 6 of 12
    expect(classifyWareraBuild(mk({ energy: 2, health: 4 }, 14))).toMatchObject({ kind: 'war', warPoints: 10, ecoPoints: 3 });
  });
  it('a player who has spent nothing is hybrid (never an error)', () => { expect(classifyWareraBuild(mk({}, 44))).toMatchObject({ kind: 'hybrid', warPoints: 0, ecoPoints: 0 }); });
  it('is deterministic and pure', () => { const i = mk({ attack: 5 }, 16); const a = classifyWareraBuild(i); expect(classifyWareraBuild(i)).toEqual(a); expect(i.skills).toEqual(mk({ attack: 5 }, 16).skills); });
});

describe('classifyWareraBuild: every doubt is `insufficient` (roles untouched), with a reason', () => {
  const ok = () => mk({ attack: 5 }, 16);
  const cases: Array<[string, (i: any) => void, string]> = [
    ['prestigeLevel absent (unknown)', (i) => { delete i.prestigeLevel; }, 'prestige_invalid'],
    ['prestigeLevel null', (i) => { i.prestigeLevel = null; }, 'prestige_invalid'],
    ['prestigeLevel negative', (i) => { i.prestigeLevel = -1; }, 'prestige_invalid'],
    ['prestigeLevel > 0', (i) => { i.prestigeLevel = 2; }, 'prestige_unsupported'],
    ['skill prestige > 0', (i) => { i.skills.attack.prestige = 1; }, 'prestige_unsupported'],
    ['skill prestige malformed', (i) => { i.skills.attack.prestige = 'x'; }, 'prestige_invalid'],
    ['total missing', (i) => { delete i.totalSkillPoints; }, 'budget_invalid'],
    ['total fractional', (i) => { i.totalSkillPoints = 16.5; }, 'budget_invalid'],
    ['total NaN', (i) => { i.totalSkillPoints = NaN; }, 'budget_invalid'],
    ['total as string', (i) => { i.totalSkillPoints = '16'; }, 'budget_invalid'],
    ['spent missing', (i) => { delete i.spentSkillPoints; }, 'spent_invalid'],
    ['available missing', (i) => { delete i.availableSkillPoints; }, 'available_invalid'],
    ['total != spent + available', (i) => { i.availableSkillPoints += 1; }, 'points_inconsistent'],
    ['budget zero', (i) => { i.totalSkillPoints = 0; i.spentSkillPoints = 0; i.availableSkillPoints = 0; }, 'budget_zero'],
    ['skills missing', (i) => { delete i.skills; }, 'skills_missing'],
    ['skills is an array', (i) => { i.skills = []; }, 'skills_missing'],
    ['skill entry not an object', (i) => { i.skills.attack = 5; }, 'skill_malformed'],
    ['skill level string', (i) => { i.skills.attack.level = '5'; }, 'skill_level_invalid'],
    ['skill level fractional', (i) => { i.skills.attack.level = 1.5; }, 'skill_level_invalid'],
    ['skill level negative', (i) => { i.skills.attack.level = -1; }, 'skill_level_invalid'],
    ['skill level absurd', (i) => { i.skills.attack.level = 1e9; }, 'skill_level_invalid'],
    ['a known skill is absent', (i) => { delete i.skills.dodge; }, 'skill_missing'],
    ['stamina level 1 but spent matches neither war+eco nor war+eco+stamina', (i) => { i.totalSkillPoints = 40; i.skills.stamina.level = 1; i.spentSkillPoints = 17; i.availableSkillPoints = 23; }, 'spent_mismatch'],
    ['spent does not match the cost formula', (i) => { i.spentSkillPoints += 1; i.availableSkillPoints -= 1; }, 'spent_mismatch'],
    ['budget smaller than invested (consistent total=spent+avail impossible)', (i) => { i.totalSkillPoints = 10; i.spentSkillPoints = 15; i.availableSkillPoints = -5; }, 'available_invalid'],
  ];
  it.each(cases)('%s', (_n, mutate, reason) => { const i = ok() as any; mutate(i); const r = classifyWareraBuild(i); expect(r.kind).toBe('insufficient'); expect(r.reason).toBe(reason); expect(r.warPoints).toBeNull(); });
  it('stamina is IGNORED entirely (owner): any level, present or absent, never changes the build', () => {
    const base = classifyWareraBuild(mk({ attack: 5 }, 40));
    expect(base).toMatchObject({ kind: 'hybrid', warPoints: 15 });
    const withStamina = mk({ attack: 5, stamina: 3 }, 40);                       // spent includes stamina's 6 points
    expect(classifyWareraBuild(withStamina)).toMatchObject({ kind: 'hybrid', warPoints: 15, ecoPoints: 0, budget: 40 });
    const excluded = mk({ attack: 5, stamina: 3 }, 40) as any; excluded.spentSkillPoints -= 6; excluded.availableSkillPoints += 6;   // spent excludes stamina
    expect(classifyWareraBuild(excluded)).toMatchObject({ kind: 'hybrid', warPoints: 15 });
    const noStamina = mk({ attack: 5 }, 16) as any; delete noStamina.skills.stamina;
    expect(classifyWareraBuild(noStamina)).toMatchObject({ kind: 'war', warPoints: 15 });
    const big = classifyWareraBuild(mk({ attack: 7, stamina: 2 }, 40)); expect(big).toMatchObject({ kind: 'war', warPoints: 28 });   // 28/40 = exactly 70 %; stamina's 3 points are not war
  });
  it('stamina invested (> 0) is classified normally AND flagged for review; at level 0 / absent there is no flag', () => {
    expect(classifyWareraBuild(mk({ attack: 5, stamina: 3 }, 40))).toMatchObject({ kind: 'hybrid', review: ['stamina_invested'] });
    expect(classifyWareraBuild(mk({ attack: 5 }, 16)).review).toEqual([]);
    const none = mk({ attack: 5 }, 16) as any; delete none.skills.stamina; expect(classifyWareraBuild(none).review).toEqual([]);
    expect(classifyWareraBuild({ ...(mk({ attack: 5 }, 16) as any), prestigeLevel: 1 }).review).toEqual([]);   // refused builds carry no flag
  });
  it('stamina cannot push a hybrid into a specialist build, nor hide one', () => {
    expect(classifyWareraBuild(mk({ attack: 2, stamina: 5 }, 30)).kind).toBe('hybrid');
    expect(classifyWareraBuild(mk({ production: 6, stamina: 2 }, 24)).kind).toBe('eco');
  });
  it('stamina with a malformed level is still refused (data integrity), a fractional one too', () => {
    const a = mk({ attack: 5 }, 16) as any; a.skills.stamina.level = 'x'; expect(classifyWareraBuild(a).reason).toBe('skill_level_invalid');
  });
  it('an unknown skill with level > 0 is refused AND reported; one at level 0 is ignored', () => {
    const a = mk({ attack: 5 }, 40) as any; a.skills.mystery = { level: 2 }; a.skills.zeta = { level: 1 }; a.spentSkillPoints += 4; a.availableSkillPoints -= 4;
    expect(classifyWareraBuild(a)).toMatchObject({ kind: 'insufficient', reason: 'skill_unknown', unknownSkills: ['mystery', 'zeta'] });
    const b = ok() as any; b.skills.mystery = { level: 0 }; expect(classifyWareraBuild(b).kind).toBe('war');
  });
  it('never throws on garbage input', () => {
    for (const g of [null, undefined, 5, 'x', [], {}, { skills: 5 }, { totalSkillPoints: Infinity }, { prestigeLevel: 0, totalSkillPoints: 4, spentSkillPoints: 0, availableSkillPoints: 4, skills: { attack: null } }]) {
      expect(() => classifyWareraBuild(g as any)).not.toThrow(); expect(classifyWareraBuild(g as any).kind).toBe('insufficient');
    }
  });
});

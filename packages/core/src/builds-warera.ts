/**
 * Player build classification (War / Economy / Hybrid) for WarEra — owner decision D4 (final).
 * Same safety shape as `builds.ts` (AoN, kept unchanged): pure, deterministic, integer arithmetic, never throws; any doubt => `insufficient`
 * with a machine-readable reason, and callers must then change NO role.
 *
 * What differs from AoN, each point backed by probe v3 evidence (20 real profiles, 20/20 consistent):
 *   - points invested in a skill at level L  = L(L+1)/2   (triangular; AoN used a 10-step schedule)
 *   - budget = `leveling.totalSkillPoints` read from the API (= 4 x level in 20/20), which must equal spent + available
 *   - skill input = { code: { level, prestige? } } — WarEra has no `maxLevel` field, so no maxLevel checks exist here
 *
 * SKILL GROUPS (owner-confirmed, no further confirmation needed):
 *   war     : attack, criticalChance, criticalDamages, armor, precision, dodge, health, hunger, lootChance
 *   economy : companies, production, management, energy
 *   ignored : stamina — owner decision: ignored in the classification and NEVER a reason to disable it. Observed at level 0 in 20/20 profiles; if a real
 *             investment (level > 0) ever appears the build is still classified from war/economy points and `review: ['stamina_invested']` is returned so it is recorded for review.
 *             It may only matter for data consistency: if it is above 0, the API's `spentSkillPoints` may or may not include it, so BOTH
 *             war+eco and war+eco+L(L+1)/2 are accepted as consistent; any other value is `spent_mismatch`. The budget is always `totalSkillPoints`.
 *   any other code with level > 0 => `insufficient` and REPORTED in `unknownSkills` (never silently assigned to a group).
 *
 * PRESTIGE is out of scope (D4): leveling.prestigeLevel > 0 or any skills.*.prestige > 0 => `insufficient`; absent prestigeLevel => unknown => `insufficient`.
 *
 * RULE: war points W, economy points E, budget B.  W*10 >= B*7 => war; else E*10 >= B*7 => eco; else hybrid. Unspent points stay in B.
 */
import type { BuildClass } from './builds.js';

export const WARERA_WAR_SKILLS = ['attack', 'criticalChance', 'criticalDamages', 'armor', 'precision', 'dodge', 'health', 'hunger', 'lootChance'] as const;
export const WARERA_ECO_SKILLS = ['companies', 'production', 'management', 'energy'] as const;
export const WARERA_IGNORED_SKILLS = ['stamina'] as const;
/** The single data constant for the groups (D4). */
export const WARERA_SKILL_GROUPS = { war: WARERA_WAR_SKILLS, eco: WARERA_ECO_SKILLS, ignored: WARERA_IGNORED_SKILLS } as const;

/** Defensive ceiling: levels beyond this are corrupt data (observed max 10); keeps every sum a safe integer. */
export const WARERA_MAX_PLAUSIBLE_LEVEL = 10_000;
/** Points invested in one skill at level L. */
export const wareraSkillPoints = (level: number): number => (level * (level + 1)) / 2;

export type WareraBuildReason =
  | 'budget_invalid' | 'budget_zero' | 'spent_invalid' | 'available_invalid' | 'points_inconsistent'
  | 'prestige_invalid' | 'prestige_unsupported'
  | 'skills_missing' | 'skill_malformed' | 'skill_level_invalid' | 'skill_missing' | 'skill_unknown'
  | 'spent_mismatch' | 'invested_exceeds_budget';

export interface WareraBuildInput {
  totalSkillPoints: unknown;
  spentSkillPoints: unknown;
  availableSkillPoints: unknown;
  /** leveling.prestigeLevel (null/undefined = absent = unknown). */
  prestigeLevel: unknown;
  /** `{ [code]: { level: integer >= 0, prestige?: integer >= 0 } }` */
  skills: unknown;
}

export interface WareraBuildResult {
  kind: BuildClass;
  reason: WareraBuildReason | null;
  budget: number | null;
  warPoints: number | null;
  ecoPoints: number | null;
  /** Skill codes with level > 0 that are in no group (always empty for a definite build). For the owner's review. */
  unknownSkills: string[];
  /** Non-blocking observations to record for review (the classification itself is unaffected). Currently: `stamina_invested` (stamina level > 0). */
  review: string[];
}

const WAR = new Set<string>(WARERA_WAR_SKILLS);
const ECO = new Set<string>(WARERA_ECO_SKILLS);
const IGN = new Set<string>(WARERA_IGNORED_SKILLS);
const isNat = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const bad = (reason: WareraBuildReason, budget: number | null = null, unknownSkills: string[] = []): WareraBuildResult => ({ kind: 'insufficient', reason, budget, warPoints: null, ecoPoints: null, unknownSkills, review: [] });

export function classifyWareraBuild(input: WareraBuildInput): WareraBuildResult {
  const i = (input ?? {}) as Partial<WareraBuildInput>;

  // Prestige first: out of scope, nothing may be concluded for such a player.
  if (!isNat(i.prestigeLevel)) return bad('prestige_invalid');
  if (i.prestigeLevel > 0) return bad('prestige_unsupported');

  if (!isNat(i.totalSkillPoints)) return bad('budget_invalid');
  const budget = i.totalSkillPoints;
  if (!isNat(i.spentSkillPoints)) return bad('spent_invalid', budget);
  if (!isNat(i.availableSkillPoints)) return bad('available_invalid', budget);
  if (budget !== i.spentSkillPoints + i.availableSkillPoints) return bad('points_inconsistent', budget);
  if (budget === 0) return bad('budget_zero', budget);

  const skills = i.skills;
  if (typeof skills !== 'object' || skills === null || Array.isArray(skills)) return bad('skills_missing', budget);

  const levels = new Map<string, number>();
  const unknown: string[] = [];
  for (const [code, v] of Object.entries(skills as Record<string, unknown>)) {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return bad('skill_malformed', budget);
    const { level, prestige } = v as { level?: unknown; prestige?: unknown };
    if (!isNat(level) || level > WARERA_MAX_PLAUSIBLE_LEVEL) return bad('skill_level_invalid', budget);
    if (prestige !== undefined && prestige !== null) { if (!isNat(prestige)) return bad('prestige_invalid', budget); if (prestige > 0) return bad('prestige_unsupported', budget); }
    if (!WAR.has(code) && !ECO.has(code) && !IGN.has(code)) { if (level > 0) unknown.push(code); continue; }   // unknown skill at level 0 invests nothing
    levels.set(code, level);
  }
  if (unknown.length) return bad('skill_unknown', budget, unknown.sort());

  let war = 0; let eco = 0;
  for (const code of [...WARERA_WAR_SKILLS, ...WARERA_ECO_SKILLS]) {
    const level = levels.get(code);
    if (level === undefined) return bad('skill_missing', budget);
    if (WAR.has(code)) war += wareraSkillPoints(level); else eco += wareraSkillPoints(level);
  }
  const ignoredPoints = [...WARERA_IGNORED_SKILLS].reduce((a, code) => a + wareraSkillPoints(levels.get(code) ?? 0), 0);   // stamina: never classified

  if (i.spentSkillPoints !== war + eco && i.spentSkillPoints !== war + eco + ignoredPoints) return bad('spent_mismatch', budget);   // the cost formula (or the data) is wrong: trust nothing
  if (war + eco > budget) return bad('invested_exceeds_budget', budget);
  const qualifies = (points: number) => points * 10 >= budget * 7;
  const kind = qualifies(war) ? 'war' : qualifies(eco) ? 'eco' : 'hybrid';
  return { kind, reason: null, budget, warPoints: war, ecoPoints: eco, unknownSkills: [], review: ignoredPoints > 0 ? ['stamina_invested'] : [] };
}

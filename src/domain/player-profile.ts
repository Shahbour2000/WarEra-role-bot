import { z } from 'zod';
import { EvidenceValue, readEvidence } from '../api/evidence.js';

export const playerApiResponseSchema = z.object({ _id: z.string().min(1) }).passthrough();
export type PlayerApiResponse = z.infer<typeof playerApiResponseSchema> & Record<string, unknown>;

export type PlayerSource = 'user.getUserById';
export interface PlayerField<T> {
  source: { procedure: PlayerSource; path: string };
  evidence: EvidenceValue<T>;
}

/** A game-neutral profile with explicit evidence for every observed field. */
export interface NormalizedPlayer {
  playerId: string;
  fields: {
    username: PlayerField<string>;
    usernameLower: PlayerField<string>;
    countryId: PlayerField<string>;
    regionId: PlayerField<string>;
    locationId: PlayerField<string>;
    citizenSince: PlayerField<string>;
    isActive: PlayerField<boolean>;
    level: PlayerField<number>;
    xp: PlayerField<number>;
    totalXp: PlayerField<number>;
    availableSkillPoints: PlayerField<number>;
    spentSkillPoints: PlayerField<number>;
    totalSkillPoints: PlayerField<number>;
    prestige: PlayerField<number>;
    skills: PlayerField<Record<string, unknown>>;
    militaryRank: PlayerField<number>;
    damageCount: PlayerField<number>;
    userDamageRanking: PlayerField<number>;
    weeklyUserDamageRanking: PlayerField<number>;
    partyId: PlayerField<string>;
    muId: PlayerField<string>;
    createdAt: PlayerField<string>;
    updatedAt: PlayerField<string>;
    avatarUrl: PlayerField<string>;
  };
}

const parsers = {
  string: (v: unknown) => z.string().parse(v),
  finiteNumber: (v: unknown) => z.number().finite().parse(v),
  boolean: (v: unknown) => z.boolean().parse(v),
  object: (v: unknown) => z.record(z.unknown()).parse(v),
};
function valueAt(root: unknown, path: string): EvidenceValue<unknown> {
  const segments = path.split('.');
  let parent = root;
  for (const segment of segments.slice(0, -1)) {
    if (parent === null) return { state: 'invalid', receivedType: 'null' };
    if (typeof parent !== 'object' || !Object.hasOwn(parent, segment)) return { state: typeof parent === 'object' ? 'missing' : 'invalid', ...(typeof parent === 'object' ? {} : { receivedType: Array.isArray(parent) ? 'array' : typeof parent }) } as EvidenceValue<unknown>;
    parent = (parent as Record<string, unknown>)[segment];
  }
  if (parent === null) return { state: 'invalid', receivedType: 'null' };
  return readEvidence(parent, segments.at(-1)!, v => v);
}
function field<T>(raw: unknown, path: string, parser: (v: unknown) => T): PlayerField<T> {
  const found = valueAt(raw, path);
  if (found.state !== 'present') return { source: { procedure: 'user.getUserById', path }, evidence: found } as PlayerField<T>;
  try { return { source: { procedure: 'user.getUserById', path }, evidence: { state: 'present', value: parser(found.value) } }; }
  catch { return { source: { procedure: 'user.getUserById', path }, evidence: { state: 'invalid', receivedType: Array.isArray(found.value) ? 'array' : typeof found.value } }; }
}

export function normalizePlayer(input: unknown): NormalizedPlayer {
  const player = playerApiResponseSchema.parse(input);
  const string = (path: string) => field(player, path, parsers.string);
  const number = (path: string) => field(player, path, parsers.finiteNumber);
  return {
    playerId: player._id,
    fields: {
      username: string('username'), usernameLower: string('usernameLower'),
      countryId: string('country'), regionId: string('region'), locationId: string('location'),
      citizenSince: string('dates.citizenSince'), isActive: field(player, 'isActive', parsers.boolean),
      level: number('leveling.level'), xp: number('leveling.xp'), totalXp: number('leveling.totalXp'),
      availableSkillPoints: number('leveling.availableSkillPoints'), spentSkillPoints: number('leveling.spentSkillPoints'),
      totalSkillPoints: number('leveling.totalSkillPoints'), prestige: number('leveling.prestige'),
      skills: field(player, 'skills', parsers.object), militaryRank: number('militaryRank'),
      damageCount: number('stats.damagesCount'), userDamageRanking: number('rankings.userDamages.value'),
      weeklyUserDamageRanking: number('rankings.weeklyUserDamages.value'),
      partyId: string('party'), muId: string('mu'), createdAt: string('createdAt'), updatedAt: string('updatedAt'),
      avatarUrl: string('avatarUrl'),
    },
  };
}

/** Curated raw source fields for audit/debug; omits unrelated preferences, inventory and mission payloads. */
export function projectRawPlayer(input: unknown): Record<string, unknown> {
  const player = playerApiResponseSchema.parse(input);
  const paths = ['_id','username','usernameLower','country','region','location','dates.citizenSince','isActive',
    'leveling.level','leveling.xp','leveling.totalXp','leveling.availableSkillPoints','leveling.spentSkillPoints',
    'leveling.totalSkillPoints','leveling.prestige','skills','militaryRank','stats.damagesCount',
    'rankings.userDamages.value','rankings.weeklyUserDamages.value','party','mu','createdAt','updatedAt','avatarUrl'];
  const output: Record<string, unknown> = {};
  for (const container of ['dates', 'leveling', 'stats', 'rankings']) {
    const value = player[container];
    if (value === null || (value !== undefined && (typeof value !== 'object' || Array.isArray(value)))) output[container] = value;
  }
  for (const path of paths) {
    const found = valueAt(player, path);
    if (found.state === 'missing' || found.state === 'invalid') continue;
    let target = output;
    const segments = path.split('.');
    for (const segment of segments.slice(0, -1)) target = (target[segment] ??= {}) as Record<string, unknown>;
    target[segments.at(-1)!] = found.state === 'null' ? null : found.value;
  }
  return output;
}

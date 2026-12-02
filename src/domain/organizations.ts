import { z } from 'zod';
import { EvidenceValue, Qualification } from '../api/evidence.js';

export type OrganizationKind = 'party' | 'mu' | 'government';
export type OrganizationProcedure = 'party.getById' | 'party.getManyPaginated' | 'mu.getById' | 'mu.getManyPaginated' | 'muMember.getByMu' | 'government.getByCountryId';
export interface OrgField<T> {
  source: { procedure: OrganizationProcedure; path: string };
  evidence: EvidenceValue<T>;
}
export interface OrganizationPersonFact { playerId: string; sourceProcedure: OrganizationProcedure; path: string; attributes?: Record<string, unknown> }
export interface MinisterRecord {
  raw: Record<string, unknown>;
  user: OrgField<string>;
  machineTitle: OrgField<string>;
  rights: OrgField<string[]>;
  customTitle: OrgField<string>;
  appointedAt: OrgField<string>;
  badgeGrantedAt: OrgField<string>;
}
export interface MuMemberRecord {
  raw: Record<string, unknown>;
  id: OrgField<string>;
  muId: OrgField<string>;
  playerId: OrgField<string>;
  totalDamagesCount: OrgField<number>;
  monthlyDamagesCount: OrgField<number>;
  weeklyDamagesCount: OrgField<number>;
  totalHelpCount: OrgField<number>;
  monthlyHelpCount: OrgField<number>;
  weeklyHelpCount: OrgField<number>;
  createdAt: OrgField<string>;
  updatedAt: OrgField<string>;
}
export interface OrganizationSnapshot {
  kind: OrganizationKind;
  id: string;
  identitySource: { procedure: OrganizationProcedure; path: string };
  /** Entity identity/envelope validation is distinct from each field's evidence state. */
  sourceComplete: boolean;
  fetchedAt: string;
  fields: object;
  people: OrganizationPersonFact[];
  raw: Record<string, unknown>;
}
export interface PartySnapshot extends OrganizationSnapshot {
  kind: 'party';
  fields: {
    countryId: OrgField<string>; regionId: OrgField<string>; name: OrgField<string>; description: OrgField<string>;
    members: OrgField<string[]>; councilMembers: OrgField<string[]>; leader: OrgField<string>;
    treasurer: OrgField<string>; congressList: OrgField<string[]>; primaryWinner: OrgField<string>;
    avatarUrl: OrgField<string>; createdAt: OrgField<string>; updatedAt: OrgField<string>;
  };
}
export interface MuSnapshot extends OrganizationSnapshot {
  kind: 'mu';
  fields: {
    countryId: OrgField<string>; regionId: OrgField<string>; name: OrgField<string>; ownerId: OrgField<string>;
    memberIds: OrgField<string[]>; commanderIds: OrgField<string[]>; managerIds: OrgField<string[]>;
    takeover: OrgField<Record<string, unknown>>; memberRecords: OrgField<MuMemberRecord[]>; memberRecordsConsistency: OrgField<boolean>;
    avatarUrl: OrgField<string>; createdAt: OrgField<string>; updatedAt: OrgField<string>;
  };
}
export interface GovernmentSnapshot extends OrganizationSnapshot {
  kind: 'government';
  fields: {
    governmentId: OrgField<string>; countryId: OrgField<string>; president: OrgField<string>; vicePresident: OrgField<string>;
    congressMembers: OrgField<string[]>; ministers: OrgField<MinisterRecord[]>;
    customTitles: OrgField<Record<string, unknown>>;
  };
}

const id = z.string().min(1);
const strings = z.array(id);
const str = (v: unknown) => z.string().parse(v);
const finiteNumber = (v: unknown) => z.number().finite().parse(v);
const strArray = (v: unknown) => {
  const values = strings.parse(v);
  if (new Set(values).size !== values.length) throw new Error('duplicate_id');
  return values;
};
const object = (v: unknown) => z.record(z.unknown()).parse(v);
const objectArray = (v: unknown) => z.array(z.record(z.unknown())).parse(v);

function evidenceAt(raw: unknown, path: string, parser: (v: unknown) => unknown): EvidenceValue<unknown> {
  const parts = path.split('.'); let parent = raw;
  for (const part of parts.slice(0, -1)) {
    if (parent === null) return { state: 'invalid', receivedType: 'null' };
    if (typeof parent !== 'object') return { state: 'invalid', receivedType: Array.isArray(parent) ? 'array' : typeof parent };
    if (!Object.hasOwn(parent, part)) return { state: 'missing' };
    parent = (parent as Record<string, unknown>)[part];
  }
  if (parent === null) return { state: 'invalid', receivedType: 'null' };
  if (typeof parent !== 'object') return { state: 'invalid', receivedType: Array.isArray(parent) ? 'array' : typeof parent };
  if (!Object.hasOwn(parent, parts.at(-1)!)) return { state: 'missing' };
  const value = (parent as Record<string, unknown>)[parts.at(-1)!];
  if (value === null) return { state: 'null' };
  try { return { state: 'present', value: parser(value) }; }
  catch { return { state: 'invalid', receivedType: Array.isArray(value) ? 'array' : typeof value }; }
}
function field<T>(raw: unknown, procedure: OrganizationProcedure, path: string, parser: (v: unknown) => T): OrgField<T> {
  return { source: { procedure, path }, evidence: evidenceAt(raw, path, parser) as EvidenceValue<T> };
}
function fieldFrom<T>(raw: unknown, procedure: OrganizationProcedure, path: string, valuePath: string, parser: (v: unknown) => T): OrgField<T> {
  return { source: { procedure, path }, evidence: evidenceAt(raw, valuePath, parser) as EvidenceValue<T> };
}
function validEnvelope(value: unknown, expectedId?: string): Record<string, unknown> | undefined {
  const parsed = z.object({ _id: id }).passthrough().safeParse(value);
  if (!parsed.success || (expectedId && parsed.data._id !== expectedId)) return undefined;
  return parsed.data;
}
function personFacts(fieldsValue: object, paths: Array<{ key: string; path: string; attrs?: (value: unknown) => Record<string, unknown> }>): OrganizationPersonFact[] {
  const fields = fieldsValue as Record<string, OrgField<unknown>>;
  const result: OrganizationPersonFact[] = [];
  for (const entry of paths) {
    const evidence = fields[entry.key]?.evidence;
    if (evidence?.state !== 'present') continue;
    const ids = Array.isArray(evidence.value) ? evidence.value : [evidence.value];
    for (const candidate of ids) {
      if (typeof candidate === 'string' && candidate.length > 0) result.push({ playerId: candidate, sourceProcedure: fields[entry.key]!.source.procedure, path: entry.path });
    }
  }
  return result;
}

export function normalizeParty(value: unknown, fetchedAt = new Date().toISOString(), expectedId?: string): PartySnapshot | undefined {
  const raw = validEnvelope(value, expectedId); if (!raw) return undefined;
  const procedure: OrganizationProcedure = expectedId ? 'party.getById' : 'party.getManyPaginated';
  const fields = {
    countryId: field(raw, procedure, 'country', str), regionId: field(raw, procedure, 'region', str), name: field(raw, procedure, 'name', str), description: field(raw, procedure, 'description', str),
    members: field(raw, procedure, 'members', strArray), councilMembers: field(raw, procedure, 'councilMembers', strArray),
    leader: field(raw, procedure, 'leader', str), treasurer: field(raw, procedure, 'treasurer', str),
    congressList: field(raw, procedure, 'congressList', strArray), primaryWinner: field(raw, procedure, 'primaryWinner', str),
    avatarUrl: field(raw, procedure, 'avatarUrl', str), createdAt: field(raw, procedure, 'createdAt', str), updatedAt: field(raw, procedure, 'updatedAt', str),
  };
  const people = personFacts(fields, [
    { key: 'members', path: 'members[]' }, { key: 'councilMembers', path: 'councilMembers[]' },
    { key: 'leader', path: 'leader' }, { key: 'treasurer', path: 'treasurer' }, { key: 'congressList', path: 'congressList[]' },
  ]);
  return { kind: 'party', id: raw._id as string, identitySource: { procedure, path: '_id' }, sourceComplete: true, fetchedAt, fields, people,
    raw: pickRaw(raw, ['_id','country','region','name','description','members','councilMembers','leader','treasurer','congressList','primaryWinner','avatarUrl','createdAt','updatedAt']) };
}

export function normalizeMu(value: unknown, memberRows?: unknown, fetchedAt = new Date().toISOString(), expectedId?: string): MuSnapshot | undefined {
  const raw = validEnvelope(value, expectedId); if (!raw) return undefined;
  const procedure: OrganizationProcedure = expectedId ? 'mu.getById' : 'mu.getManyPaginated';
  const fields: MuSnapshot['fields'] = {
    countryId: field(raw, procedure, 'country', str), regionId: field(raw, procedure, 'region', str), name: field(raw, procedure, 'name', str), ownerId: field(raw, procedure, 'user', str),
    memberIds: field(raw, procedure, 'members', strArray), commanderIds: field(raw, procedure, 'roles.commanders', strArray),
    managerIds: field(raw, procedure, 'roles.managers', strArray), takeover: field(raw, procedure, 'takeover', object),
    memberRecords: memberRows === undefined
      ? { source: { procedure: 'muMember.getByMu' as const, path: 'result.data' }, evidence: { state: 'missing' as const } }
      : field({ rows: memberRows }, 'muMember.getByMu', 'rows', normalizeMuMemberRecords),
    memberRecordsConsistency: { source: { procedure: 'muMember.getByMu', path: `result.data[].mu/user ↔ ${procedure}.members[]` }, evidence: { state: 'missing' } },
    avatarUrl: field(raw, procedure, 'avatarUrl', str), createdAt: field(raw, procedure, 'createdAt', str), updatedAt: field(raw, procedure, 'updatedAt', str),
  };
  const memberRecordsEvidence = fields.memberRecords.evidence;
  let consistency: EvidenceValue<boolean>;
  if (memberRecordsEvidence.state !== 'present') consistency = memberRecordsEvidence as EvidenceValue<boolean>;
  else if (fields.memberIds.evidence.state !== 'present') consistency = fields.memberIds.evidence as EvidenceValue<boolean>;
  else {
    const records = memberRecordsEvidence.value;
    const users = records.map(record => record.playerId.evidence);
    const invalid = records.some((record, index) => record.id.evidence.state !== 'present' || users[index]!.state !== 'present' || record.muId.evidence.state !== 'present' || record.muId.evidence.value !== raw._id);
    const ids = users.flatMap(item => item.state === 'present' ? [item.value] : []);
    const duplicateUsers = new Set(ids).size !== ids.length;
    const memberIds = fields.memberIds.evidence.value;
    const membershipDisagrees = new Set(ids).size !== new Set(memberIds).size || memberIds.some(id => !ids.includes(id));
    consistency = invalid || duplicateUsers || membershipDisagrees
      ? { state: 'invalid', receivedType: 'conflicting_membership_records' }
      : { state: 'present', value: true };
  }
  fields.memberRecordsConsistency = { source: { procedure: 'muMember.getByMu', path: `result.data[].mu/user ↔ ${procedure}.members[]` }, evidence: consistency };
  const people = personFacts(fields, [
    { key: 'memberIds', path: 'members[]' }, { key: 'commanderIds', path: 'roles.commanders[]' },
    { key: 'managerIds', path: 'roles.managers[]' }, { key: 'ownerId', path: 'user' },
  ]);
  const rows = fields.memberRecords.evidence;
  if (rows.state === 'present') for (const row of rows.value) if (row.playerId.evidence.state === 'present') people.push({ playerId: row.playerId.evidence.value, sourceProcedure: 'muMember.getByMu', path: row.playerId.source.path, attributes: row.raw });
  return { kind: 'mu', id: raw._id as string, identitySource: { procedure, path: '_id' }, sourceComplete: true, fetchedAt, fields, people,
    raw: { ...pickRaw(raw, ['_id','country','region','name','user','members','roles','takeover','avatarUrl','createdAt','updatedAt']), memberRecords: rows.state === 'present' ? rows.value.map(row => row.raw) : { state: rows.state } } };
}

export function normalizeGovernment(value: unknown, fetchedAt = new Date().toISOString(), expectedCountryId?: string): GovernmentSnapshot | undefined {
  const raw = validEnvelope(value); if (!raw) return undefined;
  const ministerParser = (value: unknown): MinisterRecord[] => objectArray(value).map((minister, index) => ({
    raw: minister,
    user: fieldFrom(minister, 'government.getByCountryId', `ministers[${index}].user`, 'user', str),
    machineTitle: fieldFrom(minister, 'government.getByCountryId', `ministers[${index}].title`, 'title', str),
    rights: fieldFrom(minister, 'government.getByCountryId', `ministers[${index}].rights`, 'rights', strArray),
    customTitle: fieldFrom(minister, 'government.getByCountryId', `ministers[${index}].customTitle`, 'customTitle', str),
    appointedAt: fieldFrom(minister, 'government.getByCountryId', `ministers[${index}].appointedAt`, 'appointedAt', str),
    badgeGrantedAt: fieldFrom(minister, 'government.getByCountryId', `ministers[${index}].badgeGrantedAt`, 'badgeGrantedAt', str),
  }));
  const fields = {
    governmentId: field(raw, 'government.getByCountryId', '_id', str),
    countryId: field(raw, 'government.getByCountryId', 'country', str), president: field(raw, 'government.getByCountryId', 'president', str),
    vicePresident: field(raw, 'government.getByCountryId', 'vicePresident', str), congressMembers: field(raw, 'government.getByCountryId', 'congressMembers', strArray),
    ministers: field(raw, 'government.getByCountryId', 'ministers', ministerParser), customTitles: field(raw, 'government.getByCountryId', 'customTitles', object),
  };
  const country = fields.countryId.evidence;
  if (expectedCountryId && (country.state !== 'present' || country.value !== expectedCountryId)) return undefined;
  const people = personFacts(fields, [ { key: 'president', path: 'president' }, { key: 'vicePresident', path: 'vicePresident' }, { key: 'congressMembers', path: 'congressMembers[]' } ]);
  const ministers = fields.ministers.evidence;
  if (ministers.state === 'present') for (const [index, minister] of ministers.value.entries()) {
    const user = minister.user.evidence;
    if (user.state === 'present') people.push({ playerId: user.value, sourceProcedure: 'government.getByCountryId', path: `ministers[${index}].user`, attributes: minister.raw });
  }
  return { kind: 'government', id: country.state === 'present' ? country.value : raw._id as string, identitySource: { procedure: 'government.getByCountryId', path: 'country' },
    sourceComplete: country.state === 'present' && fields.congressMembers.evidence.state === 'present' && ministers.state === 'present' && ministers.value.every(minister => minister.user.evidence.state === 'present'), fetchedAt, fields, people,
    raw: pickRaw(raw, ['_id','country','president','vicePresident','congressMembers','ministers','customTitles','dates']) };
}

function pickRaw(raw: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of keys) if (Object.hasOwn(raw, key)) result[key] = raw[key];
  return result;
}

function normalizeMuMemberRecords(value: unknown): MuMemberRecord[] {
  return objectArray(value).map((raw, index) => {
    const path = `result.data[${index}]`;
    return {
      raw,
      id: fieldFrom(raw, 'muMember.getByMu', `${path}._id`, '_id', str),
      muId: fieldFrom(raw, 'muMember.getByMu', `${path}.mu`, 'mu', str),
      playerId: fieldFrom(raw, 'muMember.getByMu', `${path}.user`, 'user', str),
      totalDamagesCount: fieldFrom(raw, 'muMember.getByMu', `${path}.totalDamagesCount`, 'totalDamagesCount', finiteNumber),
      monthlyDamagesCount: fieldFrom(raw, 'muMember.getByMu', `${path}.monthlyDamagesCount`, 'monthlyDamagesCount', finiteNumber),
      weeklyDamagesCount: fieldFrom(raw, 'muMember.getByMu', `${path}.weeklyDamagesCount`, 'weeklyDamagesCount', finiteNumber),
      totalHelpCount: fieldFrom(raw, 'muMember.getByMu', `${path}.totalHelpCount`, 'totalHelpCount', finiteNumber),
      monthlyHelpCount: fieldFrom(raw, 'muMember.getByMu', `${path}.monthlyHelpCount`, 'monthlyHelpCount', finiteNumber),
      weeklyHelpCount: fieldFrom(raw, 'muMember.getByMu', `${path}.weeklyHelpCount`, 'weeklyHelpCount', finiteNumber),
      createdAt: fieldFrom(raw, 'muMember.getByMu', `${path}.createdAt`, 'createdAt', str),
      updatedAt: fieldFrom(raw, 'muMember.getByMu', `${path}.updatedAt`, 'updatedAt', str),
    };
  });
}

export function qualifyPartyMember(party: PartySnapshot, playerId: string): Qualification {
  const members = party.fields.members.evidence;
  if (!party.sourceComplete || party.fields.members.source.procedure !== 'party.getById' || members.state !== 'present') return 'unknown';
  return members.value.includes(playerId) ? 'qualifies' : 'not_qualifies';
}

/** WarEra exposes MU member lists/rows without a current-vs-former marker; never call that current membership. */
export function qualifyCurrentMuMember(_mu: MuSnapshot, _playerId: string): Qualification { return 'unknown'; }

export function qualifyMuOwner(mu: MuSnapshot, expectedMuId: string, playerId: string): Qualification {
  const owner = mu.fields.ownerId.evidence;
  if (!mu.sourceComplete || mu.id !== expectedMuId || mu.fields.ownerId.source.procedure !== 'mu.getById' || owner.state !== 'present') return 'unknown';
  return owner.value === playerId ? 'qualifies' : 'not_qualifies';
}

export function qualifyGovernmentAffiliation(gov: GovernmentSnapshot, playerId: string): Qualification {
  const direct = [gov.fields.president.evidence, gov.fields.vicePresident.evidence, gov.fields.congressMembers.evidence];
  if (direct.some(e => e.state === 'present' && (Array.isArray(e.value) ? e.value.includes(playerId) : e.value === playerId))) return 'qualifies';
  const ministers = gov.fields.ministers.evidence;
  if (ministers.state === 'present' && ministers.value.some(m => m.user.evidence.state === 'present' && m.user.evidence.value === playerId)) return 'qualifies';
  const allComplete = gov.sourceComplete && direct.every(e => e.state === 'present') && ministers.state === 'present';
  return allComplete ? 'not_qualifies' : 'unknown';
}

export const organizationWireSchema = z.object({ _id: id }).passthrough();

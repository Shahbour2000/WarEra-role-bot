import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { WarEraClient } from '../src/api/client.js';
import { SharedRateLimiter } from '../src/api/rate-limiter.js';
import { WarEraOrganizationClient } from '../src/api/organizations.js';
import { normalizeGovernment, normalizeMu, normalizeParty, PartySnapshot, qualifyCurrentMuMember, qualifyGovernmentAffiliation, qualifyMuOwner, qualifyPartyMember } from '../src/domain/organizations.js';
import { OrganizationRepository, OrganizationPool } from '../src/db/organizations.js';
import { PlayerProfileRepository } from '../src/db/player-profiles.js';
import { normalizePlayer } from '../src/domain/player-profile.js';

const readResult = async (file: string): Promise<unknown> => {
  const json = JSON.parse(await readFile(new URL(`../api-smoke-results/2026-12-01T21-36-17-668Z/${file}`, import.meta.url), 'utf8')) as { result: { data: unknown } };
  return json.result.data;
};
const clientFor = (responses: unknown[]) => new WarEraClient({}, {
  limiter: new SharedRateLimiter({ limit: 10_000 }),
  fetcher: async () => Response.json({ result: { data: responses.shift() } }),
});

describe('WarEra organization data', () => {
  it('normalizes party fields from the saved response and uses members[] as the approved qualification source', async () => {
    const raw = await readResult('party.getById.json') as Record<string, unknown>;
    const party = normalizeParty(raw, '2026-12-02T00:00:00.000Z', String(raw._id))!;
    const members = raw.members as string[];
    expect(party.identitySource).toEqual({ procedure: 'party.getById', path: '_id' });
    expect(party.fields.members).toMatchObject({ source: { procedure: 'party.getById', path: 'members' }, evidence: { state: 'present', value: members } });
    expect(qualifyPartyMember(party, members[0]!)).toBe('qualifies');
    expect(qualifyPartyMember(party, 'not-a-member')).toBe('not_qualifies');
    const partial = normalizeParty({ _id: raw._id, name: raw.name });
    expect(qualifyPartyMember(partial!, members[0]!)).toBe('unknown');
    const fromCatalog = normalizeParty(raw);
    expect(qualifyPartyMember(fromCatalog!, members[0]!)).toBe('unknown');
    const inactive = await readResult('party.getInactiveMemberIds.json') as string[];
    const overlap = inactive.find(id => members.includes(id));
    expect(overlap).toBeDefined();
    expect(qualifyPartyMember(party, overlap!)).toBe('qualifies');
  });

  it('keeps MU owner, members, commanders, managers and member rows separate; current membership remains unknown', async () => {
    const [mu, rows] = await Promise.all([readResult('mu.getById.json'), readResult('muMember.getByMu.json')]);
    const normalized = normalizeMu(mu, rows, undefined, String((mu as Record<string, unknown>)._id))!;
    expect(normalized.fields.ownerId.evidence).toEqual({ state: 'present', value: (mu as Record<string, unknown>).user });
    expect(qualifyMuOwner(normalized, normalized.id, (mu as Record<string, unknown>).user as string)).toBe('qualifies');
    expect(qualifyMuOwner(normalized, normalized.id, 'different-player')).toBe('not_qualifies');
    expect(normalized.fields.commanderIds.evidence.state).toBe('present');
    expect(normalized.fields.managerIds.evidence.state).toBe('present');
    expect(normalized.fields.memberIds.evidence.state).toBe('present');
    expect(normalized.fields.memberRecords.evidence.state).toBe('present');
    expect(normalized.fields.memberRecordsConsistency.evidence).toEqual({ state: 'present', value: true });
    if (normalized.fields.memberRecords.evidence.state === 'present') {
      expect(normalized.fields.memberRecords.evidence.value[0]?.playerId.evidence).toMatchObject({ state: 'present' });
      expect(normalized.fields.memberRecords.evidence.value[0]?.totalDamagesCount.evidence.state).toBe('present');
    }
    expect(normalized.people.some(f => f.path === 'user')).toBe(true);
    expect(normalized.people.some(f => f.path === 'roles.commanders[]')).toBe(true);
    expect(normalized.people.some(f => f.path === 'roles.managers[]')).toBe(true);
    expect(qualifyCurrentMuMember(normalized, (mu as Record<string, unknown>).user as string)).toBe('unknown');
    const listSourced = normalizeMu(mu)!;
    expect(listSourced.fields.ownerId.source.procedure).toBe('mu.getManyPaginated');
    expect(qualifyMuOwner(listSourced, listSourced.id, (mu as Record<string, unknown>).user as string)).toBe('unknown');
    const conflict = normalizeMu({ ...(mu as object), members: ['conflicting-player'] }, rows, undefined, String((mu as Record<string, unknown>)._id))!;
    expect(conflict.fields.memberRecords.evidence.state).toBe('present');
    expect(conflict.fields.memberRecordsConsistency.evidence).toEqual({ state: 'invalid', receivedType: 'conflicting_membership_records' });
    expect(qualifyCurrentMuMember(conflict, 'conflicting-player')).toBe('unknown');
    expect(qualifyMuOwner(conflict, conflict.id, (mu as Record<string, unknown>).user as string)).toBe('qualifies');
  });

  it('preserves government titles and minister attributes without treating customTitle or rights as an office', async () => {
    const raw = await readResult('government.getByCountryId.json') as Record<string, unknown>;
    const government = normalizeGovernment(raw, undefined, String(raw.country))!;
    const ministers = government.fields.ministers.evidence;
    expect(government.fields.governmentId.evidence).toEqual({ state: 'present', value: raw._id });
    expect(government.fields.president.evidence).toEqual({ state: 'present', value: raw.president });
    expect(ministers.state).toBe('present');
    if (ministers.state === 'present') {
      expect(ministers.value.map(m => m.machineTitle.evidence.state === 'present' ? m.machineTitle.evidence.value : undefined)).toContain('minOfDefense');
      expect(ministers.value.find(m => m.customTitle.evidence.state === 'present')?.customTitle.evidence).toEqual({ state: 'present', value: 'القط الدبلوماسي يا قاسي' });
      expect(ministers.value.find(m => m.machineTitle.evidence.state === 'present' && m.machineTitle.evidence.value === 'advisor')?.rights.evidence.state).toBe('present');
    }
    expect(qualifyGovernmentAffiliation(government, String(raw.president))).toBe('qualifies');
    expect(qualifyGovernmentAffiliation(government, 'player-only-in-custom-title')).toBe('not_qualifies');
    const incomplete = normalizeGovernment({ _id: raw._id, country: raw.country, customTitles: raw.customTitles });
    expect(qualifyGovernmentAffiliation(incomplete!, 'unknown-player')).toBe('unknown');
  });

  it('retrieves and fully traverses party pages; an incomplete page is never accepted as a complete catalog', async () => {
    const first = await readResult('party.getManyPaginated.json') as { items: unknown[]; nextCursor: string };
    const requests = [first, { items: [], nextCursor: null }];
    const service = new WarEraOrganizationClient(clientFor(requests), () => new Date('2026-12-02T00:00:00Z'));
    const result = await service.listParties();
    expect(result.status).toBe('complete');
    if (result.status === 'complete') expect(result.items).toHaveLength(first.items.length);

    const broken = new WarEraOrganizationClient(clientFor([first, { error: 'failed' }]));
    const incomplete = await broken.listParties();
    expect(incomplete.status).toBe('incomplete');
    const duplicate = new WarEraOrganizationClient(clientFor([first, { items: [first.items[0]], nextCursor: null }]));
    expect((await duplicate.listParties()).status).toBe('incomplete');
  });

  it('stores immutable snapshots with player-ID links and refuses incomplete collection saves', async () => {
    const db = new PGlite();
    for (const migrationName of ['0001_m1_foundation.sql','0002_player_profiles.sql','0003_organization_snapshots.sql']) {
      const sql = await readFile(new URL(`../src/db/migrations/${migrationName}`, import.meta.url), 'utf8');
      await db.exec(sql);
    }
    const repository = new OrganizationRepository(db as unknown as OrganizationPool);
    expect(await repository.saveCompleteCollection({ status: 'incomplete' })).toBeUndefined();
    const raw = await readResult('party.getById.json') as Record<string, unknown>;
    const firstMember = (raw.members as string[])[0]!;
    const profileRepository = new PlayerProfileRepository(db as unknown as import('../src/db/player-profiles.js').Queryable);
    await profileRepository.upsert({ player: normalizePlayer({ _id: firstMember, username: 'linked-player' }), raw: { _id: firstMember, username: 'linked-player' }, fetchedAt: '2026-12-02T00:00:00.000Z' });
    const party = normalizeParty(raw, undefined, String(raw._id))!;
    const firstId = await repository.save(party);
    const updateIds = await repository.saveCompleteCollection({ status: 'complete', items: [normalizeParty({ ...raw, name: 'Updated name' }, undefined, String(raw._id))!] });
    const updatedId = updateIds![0]!;
    expect(updatedId).toBeGreaterThan(firstId);
    expect(((await repository.latest('party', party.id)) as PartySnapshot | undefined)?.fields.name).toMatchObject({ evidence: { state: 'present', value: 'Updated name' } });
    const links = await repository.people(updatedId!);
    expect(links.some(row => row.sourceProcedure === 'party.getById' && row.sourcePath === 'members[]' && row.playerId === firstMember && row.profile !== undefined)).toBe(true);
    expect((await repository.latest('party', party.id))?.raw.name).toBe('Updated name');
    await db.close();
  });
});

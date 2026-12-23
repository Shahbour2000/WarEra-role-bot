import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mapCompany, mapGovernment, mapParty } from '../src/mappers.js';

/** Successful live responses recorded on 2026-12-01 (api-smoke-results/), replayed through the runtime mappers. */
const recorded = (proc: string) => (JSON.parse(readFileSync(new URL(`../../../api-smoke-results/2026-12-01T21-36-17-668Z/${proc}.json`, import.meta.url), 'utf8')) as any).result.data;

describe('mappers accept the recorded successful responses', () => {
  it('company.getById: id, owner and name (what verification relies on)', () => {
    const d = recorded('company.getById');
    expect(mapCompany(d)).toMatchObject({ status: 'ok', data: { id: d._id, ownerId: d.user, name: d.name } });
  });
  it('government.getByCountryId', () => { expect(mapGovernment(recorded('government.getByCountryId')).status).toBe('ok'); });
  it('party.getById', () => { expect(mapParty(recorded('party.getById')).status).toBe('ok'); });
});

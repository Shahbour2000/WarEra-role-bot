import { describe, expect, it } from 'vitest';
import { companySchema, muSchema, partySchema } from '../src/api/schemas.js';
import fixture from './fixtures/mu-owner-evidence.json' with { type: 'json' };

describe('sample-grounded response contracts', () => {
  it('accepts the captured MU owner/takeover facts and keeps independent role arrays', () => {
    expect(muSchema.parse(fixture.takeover)).toMatchObject({ user: fixture.takeover.user, roles: fixture.takeover.roles, takeover: fixture.takeover.takeover });
  });
  it('validates observed party and company field types', () => {
    expect(partySchema.parse({ _id: 'party-id', name: 'Example', country: 'country-id', members: ['player-id'], councilMembers: [], leader: null, treasurer: null }).members).toEqual(['player-id']);
    expect(companySchema.parse({ _id: 'company-id', user: 'player-id', name: 'Actual company' }).user).toBe('player-id');
    expect(companySchema.safeParse({ _id: 'company-id', user: null, name: 'Actual company' }).success).toBe(false);
  });
});

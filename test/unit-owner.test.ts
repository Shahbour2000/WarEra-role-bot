import { describe, expect, it } from 'vitest';
import fixture from './fixtures/mu-owner-evidence.json' with { type: 'json' };
import { evaluateUnitOwner } from '../src/domain/qualifications.js';

describe('WarEra MU owner mapping', () => {
  it('uses mu.user as current owner, corroborated by takeover.takenOverBy, not formerOwner or managers', () => {
    const mu = fixture.takeover;
    expect(mu.user).toBe(mu.takeover.takenOverBy);
    expect(mu.user).not.toBe(mu.takeover.formerOwner);
    expect(mu.user).not.toBe(mu.roles.managers[0]);
    expect(evaluateUnitOwner(mu, mu._id, mu.user, true)).toBe('qualifies');
    expect(evaluateUnitOwner(mu, mu._id, mu.takeover.formerOwner, true)).toBe('not_qualifies');
  });
  it('keeps owner independent of commander membership and fails closed for missing or mismatched data', () => {
    const mu = fixture.ordinaryWithDifferentCommander;
    expect(evaluateUnitOwner(mu, mu._id, mu.user, true)).toBe('qualifies');
    expect(evaluateUnitOwner(mu, mu._id, mu.roles.commanders[0]!, true)).toBe('not_qualifies');
    expect(evaluateUnitOwner({ ...mu, user: null }, mu._id, mu.user, true)).toBe('unknown');
    expect(evaluateUnitOwner(mu, 'another-unit', mu.user, true)).toBe('unknown');
    expect(evaluateUnitOwner(mu, mu._id, mu.user, false)).toBe('unknown');
  });
});

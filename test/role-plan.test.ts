import { describe, expect, it } from 'vitest';
import { planRoleChanges } from '../src/core/role-plan.js';

const base = { managedRoleIds: new Set(['managed']), currentRoleIds: new Set(['managed']), assignableRoleIds: new Set(['managed']) };
describe('tri-state role plan safety', () => {
  it('does not remove on unknown evidence', () => {
    expect(planRoleChanges({ ...base, evaluations: [{ roleId: 'managed', evidence: 'unknown', reason: 'incomplete_api_data' }] })).toMatchObject({ remove: [], skipped: [{ roleId: 'managed' }] });
  });
  it('only removes for a complete trusted negative and ignores unrelated roles', () => {
    const plan = planRoleChanges({ ...base, evaluations: [{ roleId: 'managed', evidence: 'not_qualifies', reason: 'complete_membership_list' }, { roleId: 'other', evidence: 'qualifies', reason: 'should_not_touch' }] });
    expect(plan.remove).toEqual(['managed']); expect(plan.add).toEqual([]);
  });
  it('preserves a shared role when any independent rule qualifies', () => {
    expect(planRoleChanges({ ...base, currentRoleIds: new Set(), evaluations: [{ roleId: 'managed', evidence: 'not_qualifies', reason: 'proxy_false' }, { roleId: 'managed', evidence: 'qualifies', reason: 'citizen_true' }] }).add).toEqual(['managed']);
  });
});

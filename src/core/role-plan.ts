import { Qualification } from '../api/evidence.js';

export interface RoleRule { roleId: string; evidence: Qualification; reason: string }
export interface RolePlanInput {
  evaluations: readonly RoleRule[];
  managedRoleIds: ReadonlySet<string>;
  currentRoleIds: ReadonlySet<string>;
  assignableRoleIds: ReadonlySet<string>;
}
export interface RolePlan { add: string[]; remove: string[]; skipped: { roleId: string; reason: string }[]; blocked: { roleId: string; reason: string }[] }

/** Union semantics for shared mappings, and only a trusted negative can remove a managed role. */
export function planRoleChanges(input: RolePlanInput): RolePlan {
  const plan: RolePlan = { add: [], remove: [], skipped: [], blocked: [] };
  const priority: Record<Qualification, number> = { not_qualifies: 0, unknown: 1, qualifies: 2 };
  const merged = new Map<string, RoleRule>();
  for (const rule of input.evaluations) {
    if (!input.managedRoleIds.has(rule.roleId)) continue;
    const existing = merged.get(rule.roleId);
    if (!existing || priority[rule.evidence] > priority[existing.evidence]) merged.set(rule.roleId, rule);
  }
  for (const rule of merged.values()) {
    const has = input.currentRoleIds.has(rule.roleId);
    if (rule.evidence === 'unknown') { plan.skipped.push({ roleId: rule.roleId, reason: rule.reason }); continue; }
    if (rule.evidence === 'qualifies' && !has) {
      if (input.assignableRoleIds.has(rule.roleId)) plan.add.push(rule.roleId);
      else plan.blocked.push({ roleId: rule.roleId, reason: 'role_not_assignable' });
    } else if (rule.evidence === 'not_qualifies' && has) {
      if (input.assignableRoleIds.has(rule.roleId)) plan.remove.push(rule.roleId);
      else plan.blocked.push({ roleId: rule.roleId, reason: 'role_not_assignable' });
    }
  }
  return plan;
}

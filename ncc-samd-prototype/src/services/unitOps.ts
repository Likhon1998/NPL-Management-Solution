/**
 * Unit-level user organization and assignment.
 * Units sit under departments; assigning a user also aligns the user's department.
 */
import type { OrgUnit, User } from '../types';
import { createAuditLog, updateRecord } from './repository';
import { getAll, getItem } from './storage';

const MODULE = 'System Administration';

export function usersInUnit(unitId: string): User[] {
  return getAll('users').filter((u) => u.unitId === unitId);
}

export function unassignedUsers(): User[] {
  return getAll('users').filter((u) => !u.unitId);
}

function requireActiveUnit(unitId: string): OrgUnit {
  const unit = getItem('org_units', unitId);
  if (!unit) throw new Error('Organizational unit not found.');
  if (unit.status !== 'Active') throw new Error(`Unit "${unit.name}" is inactive. Activate it before assigning users.`);
  const dept = getItem('departments', unit.departmentId);
  if (!dept) throw new Error('The unit is not linked to a department.');
  if (dept.status !== 'Active') throw new Error(`Department "${dept.name}" is inactive.`);
  return unit;
}

/** Assign one user to a unit and keep department aligned with the unit. */
export function assignUserToUnit(userId: string, unitId: string, reason = 'Unit assignment'): User {
  const user = getItem('users', userId);
  if (!user) throw new Error('User not found.');
  const unit = requireActiveUnit(unitId);
  if (user.unitId === unit.id && user.departmentId === unit.departmentId) {
    throw new Error(`${user.name} is already assigned to ${unit.name}.`);
  }
  const from = user.unitId ? getItem('org_units', user.unitId)?.name ?? user.unitId : 'Unassigned';
  const updated = updateRecord(
    'users',
    user.id,
    { unitId: unit.id, departmentId: unit.departmentId },
    {
      action: 'UNIT_USER_ASSIGNED',
      description: `${user.name} assigned from ${from} to unit ${unit.name} (${unit.code}). ${reason}`.trim(),
    },
  )!;
  createAuditLog({
    module: MODULE,
    action: 'UNIT_ASSIGNMENT',
    entityType: 'OrgUnit',
    entityId: unit.id,
    description: `Assigned ${user.name} (@${user.username}) to ${unit.name}. Previous: ${from}. ${reason}`.trim(),
    before: { userId: user.id, unitId: user.unitId, departmentId: user.departmentId },
    after: { userId: user.id, unitId: unit.id, departmentId: unit.departmentId },
  });
  return updated;
}

export function unassignUserFromUnit(userId: string, reason = 'Removed from unit'): User {
  const user = getItem('users', userId);
  if (!user) throw new Error('User not found.');
  if (!user.unitId) throw new Error(`${user.name} is not assigned to a unit.`);
  const from = getItem('org_units', user.unitId);
  const updated = updateRecord(
    'users',
    user.id,
    { unitId: undefined },
    {
      action: 'UNIT_USER_UNASSIGNED',
      description: `${user.name} removed from unit ${from?.name ?? user.unitId}. ${reason}`.trim(),
    },
  )!;
  createAuditLog({
    module: MODULE,
    action: 'UNIT_UNASSIGNMENT',
    entityType: 'OrgUnit',
    entityId: user.unitId,
    description: `Removed ${user.name} (@${user.username}) from ${from?.name ?? user.unitId}. ${reason}`.trim(),
    before: { userId: user.id, unitId: user.unitId },
    after: { userId: user.id, unitId: undefined },
  });
  return updated;
}

export function assignUsersToUnit(userIds: string[], unitId: string, reason = 'Bulk unit assignment'): { assigned: number; skipped: string[] } {
  if (!userIds.length) throw new Error('Select at least one user to assign.');
  requireActiveUnit(unitId);
  let assigned = 0;
  const skipped: string[] = [];
  for (const id of userIds) {
    try {
      assignUserToUnit(id, unitId, reason);
      assigned += 1;
    } catch (err) {
      skipped.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (!assigned) throw new Error(skipped[0] ?? 'No users were assigned.');
  return { assigned, skipped };
}

export function validateUserUnit(departmentId?: string, unitId?: string) {
  if (!unitId) throw new Error('Select an organizational unit for this user.');
  const unit = getItem('org_units', unitId);
  if (!unit) throw new Error('Selected unit does not exist.');
  if (unit.status !== 'Active') throw new Error(`Unit "${unit.name}" is inactive.`);
  if (departmentId && unit.departmentId !== departmentId) {
    throw new Error(`Unit "${unit.name}" belongs to a different department. Pick a unit under the selected department.`);
  }
  return unit;
}

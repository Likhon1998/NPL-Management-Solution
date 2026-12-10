import type { RolePersona, Role, Session, User } from '../types';
import { getAll } from './storage';
import { createRecord, updateRecord, writeAudit } from './repository';
import { getCurrentRole, readSession, writeSession } from './session';
import { employeeIdNumber } from '../utils/format';
import { getParamNumber } from './derived';

export interface LoginResult {
  ok: boolean;
  error?: string;
  user?: User;
  role?: Role;
}

const MODULE = 'User Login & Authentication';

export const PREDEFINED_PERSONAS: RolePersona[] = [
  'RM',
  'Supervisor',
  'Head Office',
  'Legal Officer',
  'Auditor',
  'Administrator',
];

const PREFERRED_USERNAMES: Record<RolePersona, string[]> = {
  Administrator: ['admin'],
  'Head Office': ['recovery.head', 'ho.deputy'],
  Supervisor: ['sup.dhaka1', 'sup.dhaka2', 'sup.ctg', 'sup.khulna'],
  RM: ['rm.kamal', 'rm.sumaiya'],
  'Legal Officer': ['legal.officer', 'legal.nadia'],
  Auditor: ['compliance', 'audit.tahmina'],
};

export function resolveRolePersona(role?: Role): RolePersona {
  if (!role) return 'RM';
  if (role.persona) return role.persona;
  const n = role.name.toLowerCase();
  if (n.includes('admin')) return 'Administrator';
  if (n.includes('legal')) return 'Legal Officer';
  if (n.includes('audit') || n.includes('compliance')) return 'Auditor';
  if (n.includes('supervisor') || n.includes('branch manager')) return 'Supervisor';
  if (n.includes('head')) return 'Head Office';
  return 'RM';
}

export function hasModulePermission(role: Role | undefined, moduleKey: string, action: string): boolean {
  if (!role || role.status !== 'Active') return false;
  return Boolean(role.permissions[moduleKey]?.includes(action));
}

/** Service-layer guard — throws when the signed-in role lacks the required module action. */
export function assertModulePermission(moduleKey: string, action: string, label = action): void {
  if (!hasModulePermission(getCurrentRole(), moduleKey, action)) {
    throw new Error(`Not allowed: ${label} requires "${action}" permission on ${moduleKey}.`);
  }
}

/** Throws unless the signed-in role has at least one of the listed actions. */
export function assertAnyModulePermission(moduleKey: string, actions: string[], label = actions.join(' / ')): void {
  const role = getCurrentRole();
  if (!actions.some((a) => hasModulePermission(role, moduleKey, a))) {
    throw new Error(`Not allowed: ${label} requires one of [${actions.join(', ')}] on ${moduleKey}.`);
  }
}

export function findUserForRoleOrPersona(personaOrRoleId: string): { user?: User; role?: Role } {
  const roles = getAll('roles');
  const users = getAll('users').filter((u) => u.status === 'Active');
  const byId = roles.find((r) => r.id === personaOrRoleId);
  if (byId) {
    const user = users.find((u) => u.roleId === byId.id);
    return { user, role: byId };
  }
  const matchingRoles = roles.filter((r) => resolveRolePersona(r) === personaOrRoleId && r.status === 'Active');
  const roleIds = new Set(matchingRoles.map((r) => r.id));
  const preferredList = PREFERRED_USERNAMES[personaOrRoleId as RolePersona] ?? [];
  const preferredUser = preferredList
    .map((uname) => users.find((u) => u.username === uname && roleIds.has(u.roleId)))
    .find(Boolean);
  const pickedUser = preferredUser ?? users.find((u) => roleIds.has(u.roleId));
  const pickedRole = pickedUser ? roles.find((r) => r.id === pickedUser.roleId) : matchingRoles[0];
  return { user: pickedUser, role: pickedRole };
}

function openUserSession(user: User, roleObj: Role | undefined, mode: 'LOGIN' | 'ROLE_SWITCH'): LoginResult {
  const roleName = roleObj?.name ?? '';
  const now = new Date().toISOString();
  const prev = readSession();
  if (mode === 'ROLE_SWITCH' && prev) {
    const prevSess = getAll('sessions').find((x) => x.id === prev.sessionId);
    if (prevSess && prevSess.status === 'Active') {
      updateRecord('sessions', prevSess.id, { status: 'Ended', logoutAt: now }, { silent: true, system: true });
    }
  }
  updateRecord('users', user.id, { failedAttempts: 0, lastLoginAt: now }, { silent: true, system: true });
  const session = createRecord(
    'sessions',
    {
      userId: user.id,
      userName: user.name,
      role: roleName,
      loginAt: now,
      lastActivityAt: now,
      ip: `10.20.${(user.id.length * 7) % 40}.${((user.name.length * 13) % 200) + 20}`,
      device: `${navigator.userAgent.includes('Edg') ? 'Edge' : navigator.userAgent.includes('Firefox') ? 'Firefox' : 'Chrome'} / Browser${mode === 'ROLE_SWITCH' ? ' (Role Switch)' : ''}`,
      status: 'Active',
    } as Partial<Session>,
    { silent: true, system: true },
  );
  writeSession({ userId: user.id, sessionId: session.id });
  const actor = { id: user.id, name: user.name, role: roleName };
  writeAudit({
    module: MODULE,
    action: mode,
    entityType: 'Session',
    entityId: session.id,
    description:
      mode === 'ROLE_SWITCH'
        ? `[RBAC] Switched active experience to ${user.name} (${roleName} · ${resolveRolePersona(roleObj)})`
        : `${user.name} logged in`,
    actor,
  });
  return { ok: true, user, role: roleObj };
}

export function attemptLogin(usernameInput: string, password: string): LoginResult {
  const username = usernameInput.trim().toLowerCase();
  const typedId = employeeIdNumber(usernameInput).toLowerCase();
  const users = getAll('users');
  const user =
    users.find((u) => u.username.toLowerCase() === username) ??
    users.find((u) => String(u.employeeId ?? '').toLowerCase() === username || employeeIdNumber(u.employeeId).toLowerCase() === typedId);
  const roleObj = user ? getAll('roles').find((r) => r.id === user.roleId) : undefined;

  if (!user) {
    writeAudit({ module: MODULE, action: 'LOGIN_FAILED', entityType: 'Session', entityId: '-', description: `Failed login – unknown username "${usernameInput}"`, actor: { id: 'ANONYMOUS', name: usernameInput || 'unknown', role: '-' } });
    return { ok: false, error: 'Invalid username or password.' };
  }
  const actor = { id: user.id, name: user.name, role: roleObj?.name ?? '' };
  if (user.status === 'Inactive') {
    writeAudit({ module: MODULE, action: 'LOGIN_FAILED', entityType: 'User', entityId: user.id, fieldChanged: 'status', oldValue: user.status, newValue: user.status, description: `Failed login – account ${user.username} is inactive`, actor });
    return { ok: false, error: 'This account is inactive. Contact the System Administrator.' };
  }
  if (user.status === 'Locked') {
    writeAudit({ module: MODULE, action: 'LOGIN_FAILED', entityType: 'User', entityId: user.id, fieldChanged: 'status', oldValue: user.status, newValue: user.status, description: `Failed login – account ${user.username} is locked`, actor });
    return { ok: false, error: 'This account is locked after repeated failed attempts. Ask an administrator to unlock it.' };
  }

  if (user.loginPassword !== password) {
    const maxFailed = getParamNumber('SEC_MAX_FAILED', 5);
    const attempts = user.failedAttempts + 1;
    const lock = attempts >= maxFailed;
    updateRecord('users', user.id, { failedAttempts: attempts, status: lock ? 'Locked' : user.status }, { silent: true, system: true });
    writeAudit({ module: MODULE, action: lock ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED', entityType: 'User', entityId: user.id, description: lock ? `Account locked after ${attempts} failed attempts` : `Failed login attempt ${attempts}/${maxFailed}`, actor });
    return { ok: false, error: lock ? 'Too many failed attempts – the account is now locked.' : `Invalid username or password. (${maxFailed - attempts} attempts left)` };
  }

  return openUserSession(user, roleObj, 'LOGIN');
}

export function switchUserById(userId: string): LoginResult {
  const user = getAll('users').find((u) => u.id === userId);
  if (!user) return { ok: false, error: 'user not found.' };
  if (user.status !== 'Active') return { ok: false, error: `${user.name} is ${user.status} and cannot be used in the role switcher.` };
  const roleObj = getAll('roles').find((r) => r.id === user.roleId);
  return openUserSession(user, roleObj, 'ROLE_SWITCH');
}

export function switchRoleByPersona(personaOrRoleId: string): LoginResult {
  const { user, role } = findUserForRoleOrPersona(personaOrRoleId);
  if (!user) return { ok: false, error: `No active user found for "${personaOrRoleId}".` };
  return openUserSession(user, role, 'ROLE_SWITCH');
}

export function logout(reason: 'user' | 'terminated' = 'user') {
  const s = readSession();
  if (s) {
    const sess = getAll('sessions').find((x) => x.id === s.sessionId);
    const user = getAll('users').find((u) => u.id === s.userId);
    if (sess && sess.status === 'Active') {
      updateRecord('sessions', sess.id, { status: reason === 'terminated' ? 'Terminated' : 'Ended', logoutAt: new Date().toISOString() }, { silent: true, system: true });
    }
    writeAudit({
      module: MODULE,
      action: 'LOGOUT',
      entityType: 'Session',
      entityId: s.sessionId,
      description: `${user?.name ?? 'User'} logged out${reason === 'terminated' ? ' (session terminated by administrator)' : ''}`,
      actor: user ? { id: user.id, name: user.name, role: getAll('roles').find((r) => r.id === user.roleId)?.name ?? '' } : undefined,
    });
  }
  writeSession(null);
}

export function terminateSession(sessionId: string) {
  const sess = getAll('sessions').find((x) => x.id === sessionId);
  if (!sess || sess.status !== 'Active') return;
  updateRecord('sessions', sessionId, { status: 'Terminated', logoutAt: new Date().toISOString() }, { action: 'TERMINATE', description: `Session ${sessionId} of ${sess.userName} terminated` });
}

export function changePassword(userId: string, current: string, next: string): { ok: boolean; error?: string } {
  const user = getAll('users').find((u) => u.id === userId);
  if (!user) return { ok: false, error: 'User not found.' };
  if (user.loginPassword !== current) return { ok: false, error: 'Current password is incorrect.' };
  const min = getParamNumber('SEC_MIN_PWD_LEN', 6);
  if (next.length < min) return { ok: false, error: `New password must be at least ${min} characters.` };
  if (next === current) return { ok: false, error: 'New password must differ from the current password.' };
  updateRecord('users', userId, { loginPassword: next }, { silent: true });
  writeAudit({ module: MODULE, action: 'PASSWORD_CHANGE', entityType: 'User', entityId: userId, description: `${user.name} changed password` });
  return { ok: true };
}

import type { Role, User } from '../types';
import { SESSION_KEY, getAll } from './storage';

export interface StoredSession {
  userId: string;
  sessionId: string;
}

export function readSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    return null;
  }
}

export function writeSession(s: StoredSession | null) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event('ncc-session-change'));
  }
}

export interface Actor {
  id: string;
  name: string;
  role: string;
}

export function getCurrentUser(): User | undefined {
  const s = readSession();
  if (!s) return undefined;
  return getAll('users').find((u) => u.id === s.userId);
}

export function getCurrentRole(): Role | undefined {
  const u = getCurrentUser();
  return u ? getAll('roles').find((r) => r.id === u.roleId) : undefined;
}

export const SYSTEM_ACTOR: Actor = { id: 'SYSTEM', name: 'System Scheduler', role: 'System' };

export function getActor(): Actor {
  const u = getCurrentUser();
  if (!u) return SYSTEM_ACTOR;
  return { id: u.id, name: u.name, role: getCurrentRole()?.name ?? 'User' };
}

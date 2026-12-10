import type { Role, User } from '../types';
import { SESSION_KEY, getAll } from './storage';

export interface StoredSession {
  userId: string;
  sessionId: string;
}

const SIGNED_OUT_KEY = `${SESSION_KEY}_signed_out`;

/**
 * Session is tab-local (sessionStorage) so one tab can stay Supervisor while
 * another tab acts as RM and fires live PTP pop-ups across tabs.
 * New tabs seed once from localStorage (last active user), unless this tab signed out.
 */
export function readTabSessionRaw(): string | null {
  try {
    if (sessionStorage.getItem(SIGNED_OUT_KEY) === '1') return null;
    let raw = sessionStorage.getItem(SESSION_KEY);
    if (raw == null) {
      const shared = localStorage.getItem(SESSION_KEY);
      if (shared) {
        sessionStorage.setItem(SESSION_KEY, shared);
        raw = shared;
      }
    }
    return raw;
  } catch {
    return null;
  }
}

function seedTabSession(): string | null {
  return readTabSessionRaw();
}

export function readSession(): StoredSession | null {
  try {
    const raw = seedTabSession();
    return raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    return null;
  }
}

export function writeSession(s: StoredSession | null) {
  try {
    if (s) {
      const raw = JSON.stringify(s);
      sessionStorage.removeItem(SIGNED_OUT_KEY);
      sessionStorage.setItem(SESSION_KEY, raw);
      // Last-active seed for brand-new tabs only — other open tabs keep their own sessionStorage.
      localStorage.setItem(SESSION_KEY, raw);
    } else {
      sessionStorage.removeItem(SESSION_KEY);
      // Keep this tab signed out. Without the flag, the next session read restores localStorage and login appears to fail or bounce.
      sessionStorage.setItem(SIGNED_OUT_KEY, '1');
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    /* ignore quota / private mode */
  }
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

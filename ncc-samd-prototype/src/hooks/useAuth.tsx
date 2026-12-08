import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { RolePersona, Role, User } from '../types';
import { useCollection } from './useData';
import { SESSION_KEY } from '../services/storage';
import {
  attemptLogin,
  hasModulePermission,
  logout as doLogout,
  resolveRolePersona,
  switchRoleByPersona,
  switchUserById,
  type LoginResult,
} from '../services/auth';
import { useToast } from './useToast';

interface AuthState {
  user?: User;
  role?: Role;
  persona: RolePersona;
  sessionId?: string;
  isAuthenticated: boolean;
  can: (moduleKey: string, action: string) => boolean;
  login: (username: string, password: string) => LoginResult;
  switchUser: (userId: string) => LoginResult;
  switchRole: (personaOrRoleId: string) => LoginResult;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

function subscribeSession(cb: () => void) {
  window.addEventListener('ncc-session-change', cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener('ncc-session-change', cb);
    window.removeEventListener('storage', cb);
  };
}
const snapshotSession = () => localStorage.getItem(SESSION_KEY);

export function AuthProvider({ children }: { children: ReactNode }) {
  const raw = useSyncExternalStore(subscribeSession, snapshotSession);
  const users = useCollection('users');
  const roles = useCollection('roles');
  const sessions = useCollection('sessions');
  const toast = useToast();

  const parsed = useMemo(() => {
    try {
      return raw ? (JSON.parse(raw) as { userId: string; sessionId: string }) : null;
    } catch {
      return null;
    }
  }, [raw]);

  const user = parsed ? users.find((u) => u.id === parsed.userId) : undefined;
  const role = user ? roles.find((r) => r.id === user.roleId) : undefined;
  const sessionRec = parsed ? sessions.find((s) => s.id === parsed.sessionId) : undefined;

  // Force sign-out if the session was terminated by an admin, or the account was disabled
  useEffect(() => {
    if (!parsed) return;
    if (sessionRec?.status === 'Terminated') {
      doLogout('terminated');
      toast.warning('Session terminated', 'An administrator ended your session.');
    } else if (!user || user.status !== 'Active') {
      doLogout('user');
      toast.warning('Signed out', 'Your account is no longer active.');
    }
  }, [parsed, sessionRec?.status, user, toast]);

  const value = useMemo<AuthState>(
    () => ({
      user,
      role,
      persona: resolveRolePersona(role),
      sessionId: parsed?.sessionId,
      isAuthenticated: !!user && user.status === 'Active',
      can: (moduleKey: string, action: string) => hasModulePermission(role, moduleKey, action),
      login: attemptLogin,
      switchUser: switchUserById,
      switchRole: switchRoleByPersona,
      logout: () => doLogout('user'),
    }),
    [user, role, parsed?.sessionId],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

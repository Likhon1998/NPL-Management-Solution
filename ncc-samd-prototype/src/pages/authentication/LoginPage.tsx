import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronDown, Eye, EyeOff, Lock, LogIn, User as UserIcon } from 'lucide-react';
import type { Role, User } from '../../types';
import { useAuth } from '../../hooks/useAuth';
import { useCollection } from '../../hooks/useData';
import { BrandLogo } from '../../components/layout/BrandLogo';
import { BankToggle } from '../../components/common/BankToggle';
import { useBank } from '../../theme/bankTheme';
import { employeeIdNumber, formatEID } from '../../utils/format';
import { cn } from '../../utils/cn';

const DEMO_PASSWORD = 'pass123';

function userLabel(u: User) {
  const id = employeeIdNumber(u.employeeId);
  return id ? `${u.name} – ${formatEID(u.employeeId)}` : u.name;
}

function groupUsersByRole(users: User[], roles: Role[]) {
  const roleById = new Map(roles.map((r) => [r.id, r]));
  const active = users.filter((u) => u.status === 'Active').sort((a, b) => a.name.localeCompare(b.name));
  const map = new Map<string, { role: Role; users: User[] }>();
  for (const u of active) {
    const role = roleById.get(u.roleId);
    if (!role) continue;
    const bucket = map.get(role.id) ?? { role, users: [] };
    bucket.users.push(u);
    map.set(role.id, bucket);
  }
  return [...map.values()].sort((a, b) => a.role.name.localeCompare(b.role.name));
}

function userMatches(u: User, roleName: string, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [u.name, u.username, u.employeeId, employeeIdNumber(u.employeeId), formatEID(u.employeeId), userLabel(u), roleName]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

function findAccount(users: User[], typed: string) {
  const q = typed.trim().toLowerCase();
  if (!q) return undefined;
  const idQuery = employeeIdNumber(typed).toLowerCase();
  return users.find((u) => {
    const employeeId = employeeIdNumber(u.employeeId).toLowerCase();
    const rawId = String(u.employeeId ?? '').toLowerCase();
    return (
      u.username.toLowerCase() === q ||
      employeeId === q ||
      employeeId === idQuery ||
      rawId === q ||
      userLabel(u).toLowerCase() === q ||
      u.name.toLowerCase() === q
    );
  });
}

function UserCombo({
  users,
  roles,
  value,
  text,
  onTextChange,
  onSelect,
}: {
  users: User[];
  roles: Role[];
  value: string;
  text: string;
  onTextChange: (next: string) => void;
  onSelect: (user: User) => void;
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = users.find((u) => u.id === value);
  const groups = useMemo(() => groupUsersByRole(users, roles), [users, roles]);
  const showingSelection = Boolean(selected && text === userLabel(selected));
  const filtered = useMemo(() => {
    const query = showingSelection ? '' : text;
    return groups
      .map(({ role, users: list }) => ({
        role,
        users: list.filter((u) => userMatches(u, role.name, query)),
      }))
      .filter((g) => g.users.length > 0);
  }, [groups, showingSelection, text]);
  const flat = useMemo(() => filtered.flatMap((g) => g.users), [filtered]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (showingSelection) {
      const idx = flat.findIndex((u) => u.id === value);
      setHighlight(idx >= 0 ? idx : 0);
      return;
    }
    setHighlight(0);
  }, [text, open, showingSelection, value, flat]);

  useEffect(() => {
    if (!open) return;
    const el = wrapRef.current?.querySelector<HTMLElement>(`[data-option-index="${highlight}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlight, open]);

  const selectCurrentLabel = () => {
    const input = inputRef.current;
    if (!input || !showingSelection) return;
    requestAnimationFrame(() => input.select());
  };

  const choose = (user: User) => {
    onSelect(user);
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setHighlight((i) => Math.min(i + 1, Math.max(flat.length - 1, 0)));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setHighlight((i) => Math.max(i - 1, 0));
      return;
    }
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (e.key === 'Enter' && open && flat[highlight] && !findAccount(users, text)) {
      e.preventDefault();
      choose(flat[highlight]);
    }
  };

  let optionIndex = -1;

  return (
    <div ref={wrapRef} className={cn('relative', open && 'z-40')}>
      <div className="relative">
        <UserIcon size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[color:var(--login-primary)]" />
        <input
          ref={inputRef}
          id="login-user"
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls="login-user-list"
          aria-autocomplete="list"
          aria-label="User name and ID"
          autoComplete="off"
          placeholder="Type username, name, or ID, or select"
          className="login-field w-full py-3 pl-10 pr-10 text-[13px] font-semibold text-slate-800"
          value={text}
          onFocus={() => {
            setOpen(true);
            selectCurrentLabel();
          }}
          onClick={() => selectCurrentLabel()}
          onChange={(e) => {
            onTextChange(e.target.value);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={open ? 'Hide user list' : 'Show user list'}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
          onClick={() => setOpen((o) => !o)}
        >
          <ChevronDown size={15} className={cn('transition', open && 'rotate-180')} />
        </button>
      </div>

      {open && (
        <div id="login-user-list" role="listbox" aria-label="Users by role" className="login-picker-menu absolute left-0 right-0 z-50 mt-1.5 max-h-72 overflow-y-auto py-1">
          <div className="border-b border-slate-100 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Select a user, or keep typing to search
          </div>
          {filtered.map(({ role, users: list }) => (
            <div key={role.id} className="py-1">
              <div className="px-3 py-1 text-[12px] font-bold text-slate-800">{role.name}</div>
              {list.map((u) => {
                optionIndex += 1;
                const index = optionIndex;
                const active = u.id === value;
                const lit = index === highlight;
                return (
                  <button
                    key={u.id}
                    type="button"
                    role="option"
                    data-option-index={index}
                    aria-selected={active}
                    onMouseEnter={() => setHighlight(index)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(u)}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-1.5 pl-6 text-left text-[13px] transition',
                      lit ? 'bg-[color:var(--login-primary)] font-medium text-white' : active ? 'bg-[color:var(--login-primary)]/10 font-medium text-slate-800' : 'text-slate-700 hover:bg-[color:var(--login-primary)] hover:text-white',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{u.name}</span>
                    <span className={cn('shrink-0 text-[11px] font-semibold tabular-nums', lit ? 'text-white' : 'text-slate-600')}>{formatEID(u.employeeId)}</span>
                    <span className={cn('hidden shrink-0 text-[11px] sm:inline', lit ? 'text-white/80' : 'text-slate-400')}>{u.username}</span>
                  </button>
                );
              })}
            </div>
          ))}
          {!flat.length && <div className="px-3 py-4 text-center text-[12px] text-slate-500">No matching user. You can still sign in with a username or ID.</div>}
        </div>
      )}
    </div>
  );
}

/** Matches the provided bank login mock: building bg, left welcome copy, right Sign In card. */
export function LoginPage() {
  const bank = useBank();
  const { login } = useAuth();
  const navigate = useNavigate();
  const users = useCollection('users');
  const roles = useCollection('roles');
  const [userId, setUserId] = useState('');
  const [accountText, setAccountText] = useState('');
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (userId && users.some((u) => u.id === userId && u.status === 'Active')) return;
    const admin = users.find((u) => u.username === 'admin' && u.status === 'Active');
    if (admin) {
      setUserId(admin.id);
      setAccountText(userLabel(admin));
    }
  }, [users, userId]);

  const pickUser = (u: User) => {
    setUserId(u.id);
    setAccountText(userLabel(u));
    setPassword(DEMO_PASSWORD);
    setError('');
  };

  const changeAccountText = (next: string) => {
    setAccountText(next);
    const match = findAccount(users, next);
    setUserId(match?.id ?? '');
    setError('');
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = accountText.trim();
    if (!typed) {
      setError('Select a user, or type a username, name, or ID.');
      return;
    }
    if (!password.trim()) {
      setError('Enter the password.');
      return;
    }
    const roleName = (u: User) => roles.find((r) => r.id === u.roleId)?.name ?? '';
    const partial = users.filter((u) => u.status === 'Active' && userMatches(u, roleName(u), typed));
    const account = findAccount(users, typed) ?? users.find((u) => u.id === userId) ?? (partial.length === 1 ? partial[0] : undefined);
    const loginName = account?.username ?? typed;
    try {
      const res = login(loginName, password.trim());
      if (!res.ok) setError(res.error ?? 'Login failed.');
      else navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    }
  };

  return (
    <div className={cn('login-stage', bank.id === 'nrb' ? 'login-stage--nrb' : 'login-stage--ncc')}>
      <div className="login-bg" aria-hidden>
        <div className="login-bg__photo" />
        <div className="login-bg__veil" />
      </div>

      <div className="login-shell">
        <aside className="login-hero">
          <div className="login-hero__brand login-anim login-anim--1">
            <BrandLogo to="/login" className="login-hero__logo" />
            <p className="login-hero__division">{bank.division.toUpperCase()}</p>
          </div>

          <div className="login-hero__copy login-anim login-anim--2">
            <h1>Welcome Back</h1>
            <p>Secure Access to Your Account</p>
            <span className="login-hero__rule" aria-hidden />
          </div>

          <div className="login-hero__fmt login-anim login-anim--3">
            <BankToggle />
          </div>
        </aside>

        <section className="login-panel login-anim login-anim--4">
          <form onSubmit={submit} className="login-card" noValidate>
            <header className="login-card__head">
              <div className="login-card__lock" aria-hidden>
                <Lock size={20} strokeWidth={2.4} />
              </div>
              <h2>SIGN IN</h2>
              <p>User Login to Access Your Account</p>
              <div className="login-card__swoosh" aria-hidden>
                <svg viewBox="0 0 420 40" preserveAspectRatio="none">
                  <path className="login-card__swoosh-red" d="M0,8 C70,28 140,0 210,16 C280,32 350,4 420,18 L420,40 L0,40 Z" />
                  <path className="login-card__swoosh-white" d="M0,20 C90,4 150,32 230,14 C310,-2 370,26 420,12 L420,40 L0,40 Z" />
                </svg>
              </div>
            </header>

            <div className="login-card__body">
              {error && (
                <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="login-user" className="login-label">
                  User Name and ID
                </label>
                <UserCombo users={users} roles={roles} value={userId} text={accountText} onTextChange={changeAccountText} onSelect={pickUser} />
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Type <span className="font-semibold text-slate-700">admin</span>, a name, or an ID — or select a user from the list.
                </p>
              </div>

              <div className="mt-4">
                <label htmlFor="password" className="login-label">
                  Password
                </label>
                <div className="relative">
                  <Lock size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[color:var(--login-primary)]/60" />
                  <input
                    id="password"
                    type={show ? 'text' : 'password'}
                    className="login-field w-full py-3 pl-10 pr-10 text-[13px]"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError('');
                    }}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                    onClick={() => setShow((s) => !s)}
                    aria-label={show ? 'Hide password' : 'Show password'}
                  >
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Demo password: <span className="font-semibold text-slate-700">{DEMO_PASSWORD}</span>
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between gap-3 text-[12px]">
                <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[color:var(--login-primary)] focus:ring-[color:var(--login-primary)]"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                  />
                  Remember Me
                </label>
                <button
                  type="button"
                  className="font-semibold text-[color:var(--login-primary)] hover:underline"
                  onClick={() => setError('Password reset is not enabled in this prototype. Use demo password pass123.')}
                >
                  Forgot Password?
                </button>
              </div>

              <button type="submit" className="login-submit">
                <LogIn size={17} /> SIGN IN
              </button>

              <p className="login-secure">
                <CheckCircle2 size={14} className="shrink-0" />
                Your information is secure with {bank.legal}.
              </p>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}

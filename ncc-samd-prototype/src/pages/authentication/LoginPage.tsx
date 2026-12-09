import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronDown, Eye, EyeOff, Lock, LogIn, User as UserIcon } from 'lucide-react';
import type { Role, User } from '../../types';
import { useAuth } from '../../hooks/useAuth';
import { useCollection } from '../../hooks/useData';
import { BrandLogo } from '../../components/layout/BrandLogo';
import { BankToggle } from '../../components/common/BankToggle';
import { useBank } from '../../theme/bankTheme';
import { employeeIdNumber } from '../../utils/format';
import { cn } from '../../utils/cn';

const DEMO_PASSWORD = 'pass123';

function userLabel(u: User) {
  const id = employeeIdNumber(u.employeeId);
  return id ? `${u.name} – ${id}` : u.name;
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

function UserPicker({
  users,
  roles,
  value,
  onChange,
}: {
  users: User[];
  roles: Role[];
  value: string;
  onChange: (user: User) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => groupUsersByRole(users, roles), [users, roles]);
  const selected = users.find((u) => u.id === value);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select user name and ID"
        onClick={() => setOpen((o) => !o)}
        className={cn('login-field flex w-full items-center gap-2.5 px-3.5 py-3 text-left transition focus:outline-none focus:ring-2 focus:ring-[color:var(--login-primary)]/30')}
      >
        <UserIcon size={16} className="shrink-0 text-[color:var(--login-primary)]" />
        <span className={cn('min-w-0 flex-1 truncate text-[13px]', selected ? 'font-semibold text-slate-800' : 'text-slate-400')}>
          {selected ? userLabel(selected) : 'Select user name and ID'}
        </span>
        <ChevronDown size={15} className={cn('shrink-0 text-slate-400 transition', open && 'rotate-180')} />
      </button>

      {open && (
        <div role="listbox" aria-label="Users by role" className="login-picker-menu absolute left-0 right-0 z-50 mt-1.5 max-h-72 overflow-y-auto py-1">
          <div className="border-b border-slate-100 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Select user name and ID</div>
          {groups.map(({ role, users: list }) => (
            <div key={role.id} className="py-1">
              <div className="px-3 py-1 text-[12px] font-bold text-slate-800">{role.name}</div>
              {list.map((u) => {
                const active = u.id === value;
                return (
                  <button
                    key={u.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onChange(u);
                      setOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center px-3 py-1.5 pl-6 text-left text-[13px] transition',
                      active ? 'bg-[color:var(--login-primary)] font-medium text-white' : 'text-slate-700 hover:bg-[color:var(--login-primary)] hover:text-white',
                    )}
                  >
                    <span className="truncate">{userLabel(u)}</span>
                  </button>
                );
              })}
            </div>
          ))}
          {!groups.length && <div className="px-3 py-4 text-center text-[12px] text-slate-500">No active users available.</div>}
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
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (userId && users.some((u) => u.id === userId && u.status === 'Active')) return;
    const admin = users.find((u) => u.username === 'admin' && u.status === 'Active');
    if (admin) setUserId(admin.id);
  }, [users, userId]);

  const selected = users.find((u) => u.id === userId);

  const pickUser = (u: User) => {
    setUserId(u.id);
    setPassword(DEMO_PASSWORD);
    setError('');
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!selected) {
      setError('Select a user from the dropdown.');
      return;
    }
    if (!password) {
      setError('Enter the password.');
      return;
    }
    const res = login(selected.username, password);
    if (!res.ok) setError(res.error ?? 'Login failed.');
    else navigate('/', { replace: true });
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
                <label className="login-label">User Name and ID</label>
                <UserPicker users={users} roles={roles} value={userId} onChange={pickUser} />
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
                    autoComplete={remember ? 'current-password' : 'off'}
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

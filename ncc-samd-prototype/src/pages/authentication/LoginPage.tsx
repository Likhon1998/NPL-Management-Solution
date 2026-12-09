import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ChevronDown, Eye, EyeOff, Lock, LogIn, User as UserIcon } from 'lucide-react';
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
  return id ? `${u.name} · ${id}` : u.name;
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
        className={cn(
          'flex w-full items-center gap-2.5 rounded-[6px] border px-3 py-2.5 text-left transition',
          'border-[#1c3c6c] bg-gradient-to-b from-[#3a4a63] to-[#2a3548] text-white shadow-sm',
          'hover:from-[#445572] hover:to-[#33415a] focus:outline-none focus:ring-2 focus:ring-ncc-focus/60',
        )}
      >
        <UserIcon size={16} className="shrink-0 text-[#9bb4d6]" />
        <span className={cn('min-w-0 flex-1 truncate text-[13px]', selected ? 'font-semibold' : 'text-white/70')}>
          {selected ? userLabel(selected) : 'Select user name and ID'}
        </span>
        <ChevronDown size={15} className={cn('shrink-0 text-white/70 transition', open && 'rotate-180')} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Users by role"
          className="absolute left-0 right-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-[6px] border border-slate-200 bg-white py-1 shadow-xl"
        >
          <div className="border-b border-slate-100 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Select user name and ID
          </div>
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
                      active ? 'bg-[#2f6fed] font-medium text-white' : 'text-slate-700 hover:bg-[#2f6fed] hover:text-white',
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

export function LoginPage() {
  const bank = useBank();
  const { login } = useAuth();
  const navigate = useNavigate();
  const users = useCollection('users');
  const roles = useCollection('roles');
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [show, setShow] = useState(false);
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
    <div className="flex min-h-screen flex-col bg-[#f4f7fb] lg:flex-row">
      {/* Column 1 — brand / logo */}
      <section className="relative flex flex-col items-center justify-center gap-4 border-b border-[#d7e3f2] bg-white px-6 py-10 lg:w-1/2 lg:border-b-0 lg:border-r lg:px-12 lg:py-16">
        <BrandLogo to="/login" className="h-[72px] sm:h-[88px] lg:h-[104px]" />
        <div className="text-center">
          <p className="text-[12px] font-bold uppercase tracking-wide text-navy-700">{bank.division}</p>
          <p className="mt-1 text-[13px] text-slate-500">Staff Portal</p>
        </div>
        <div className="mt-2">
          <BankToggle />
        </div>
      </section>

      {/* Column 2 — login card */}
      <section className="flex flex-1 items-center justify-center px-4 py-10 lg:w-1/2 lg:px-10 lg:py-16">
        <form onSubmit={submit} className="card w-full max-w-md overflow-visible" noValidate>
          <div className="ncc-navbar overflow-hidden rounded-t-[10px] px-6 py-3">
            <h2 className="text-[16px] font-extrabold uppercase tracking-wide text-white">Sign in</h2>
            <p className="text-[11px] text-white/80">User Login &amp; Authentication</p>
          </div>
          <div className="p-6">
            {error && (
              <div role="alert" className="mb-4 flex items-start gap-2 rounded-[5px] border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                {error}
              </div>
            )}

            <div>
              <label className="label">User name and ID</label>
              <UserPicker users={users} roles={roles} value={userId} onChange={pickUser} />
              {selected && (
                <p className="mt-1.5 text-[11px] text-slate-500">
                  @{selected.username} · {roles.find((r) => r.id === selected.roleId)?.name ?? '—'}
                </p>
              )}
            </div>

            <div className="mt-3">
              <label htmlFor="password" className="label">
                Password
              </label>
              <div className="relative">
                <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="password"
                  type={show ? 'text' : 'password'}
                  className="input pl-9 pr-10"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError('');
                  }}
                  autoComplete="current-password"
                />
                <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Demo password: <span className="font-semibold text-slate-700">{DEMO_PASSWORD}</span>
              </p>
            </div>

            <button type="submit" className="btn btn-primary mt-5 w-full py-2.5 uppercase">
              <LogIn size={16} /> Sign in
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

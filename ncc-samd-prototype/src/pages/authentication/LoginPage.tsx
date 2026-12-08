import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Lock, LogIn, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useCollection } from '../../hooks/useData';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BrandLogo } from '../../components/layout/BrandLogo';
import { BankToggle } from '../../components/common/BankToggle';
import { useBank } from '../../theme/bankTheme';
import { SiteFooter } from '../../components/layout/SiteFooter';
import { findUserForRoleOrPersona, PREDEFINED_PERSONAS } from '../../services/auth';

export function LoginPage() {
  const bank = useBank();
  const { login, switchRole } = useAuth();
  const navigate = useNavigate();
  const users = useCollection('users');
  const roles = useCollection('roles');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('pass123');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Enter both username and password.');
      return;
    }
    const res = login(username, password);
    if (!res.ok) setError(res.error ?? 'Login failed.');
    else navigate('/', { replace: true });
  };

  const quickLoginRole = (persona: string) => {
    const res = switchRole(persona);
    if (!res.ok) setError(res.error ?? 'Login failed.');
    else navigate('/', { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col bg-white">
      {/* header band: logo left, same as nccbank.com.bd */}
      <header className="border-b-2 border-[#eeeeee] bg-white">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-4 py-2.5">
          <BrandLogo to="/login" />
          <span className="rounded-[5px] bg-ncc-button px-3 py-2 text-[13px] font-extrabold uppercase text-white">Staff Portal</span>
        </div>
      </header>
      <div className="ncc-navbar">
        <div className="mx-auto flex h-[48px] max-w-[1400px] items-center px-4 text-[13px] font-bold uppercase tracking-wide text-white">Special Asset Management Division</div>
      </div>

      <main className="flex-1">
        <div className="mx-auto grid max-w-[1100px] gap-8 px-4 py-10 lg:grid-cols-[1.1fr_1fr]">
          <section>
            <h1 className="ncc-heading text-[24px]">Loan Recovery &amp; Special Asset Management</h1>
            <p className="mt-4 max-w-lg text-[13px] leading-relaxed text-slate-600">{bank.blurb}</p>
            <ul className="mt-5 space-y-2 text-[13px] text-slate-700">
              {['All data is fictional Bangladeshi sample data', 'Everything persists in your browser LocalStorage', 'SMS, email, BOT call and GPS integrations are simulated'].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <ShieldCheck size={15} className="text-navy-700" /> {t}
                </li>
              ))}
            </ul>

            <div className="card mt-6 overflow-hidden">
              <div className="flex items-center justify-between bg-navy-700 px-4 py-2">
                <h3 className="text-[12px] font-bold uppercase tracking-wide text-white">Quick Login by Role (RBAC)</h3>
                <span className="text-[11px] text-white/80">1-click persona launch</span>
              </div>
              <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
                {PREDEFINED_PERSONAS.map((persona) => {
                  const found = findUserForRoleOrPersona(persona);
                  return (
                    <button
                      key={persona}
                      type="button"
                      disabled={!found.user}
                      onClick={() => quickLoginRole(persona)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:border-navy-400 hover:bg-navy-50 disabled:opacity-50"
                    >
                      <div className="text-xs font-bold text-navy-900">{persona}</div>
                      <div className="truncate text-[11px] text-slate-500">{found.user?.name ?? '—'}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="card mt-4 overflow-hidden">
              <div className="flex items-center justify-between bg-slate-800 px-4 py-2">
                <h3 className="text-[12px] font-bold uppercase tracking-wide text-white">Sample accounts</h3>
                <span className="text-[11px] text-white/80">password for all: pass123</span>
              </div>
              <div className="max-h-44 divide-y divide-slate-100 overflow-y-auto">
                {users.map((u) => (
                  <button key={u.id} type="button" onClick={() => { setUsername(u.username); setPassword('pass123'); setError(''); }} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-navy-50">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-100 text-[11px] font-bold text-navy-700">{u.name.split(' ').filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]).join('')}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-bold text-slate-800">{u.username}</span>
                      <span className="block truncate text-[11px] text-slate-500">{roles.find((r) => r.id === u.roleId)?.name}</span>
                    </span>
                    {u.status !== 'Active' && <StatusBadge status={u.status} />}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <form onSubmit={submit} className="card h-fit overflow-hidden" noValidate>
            <div className="ncc-navbar px-6 py-3">
              <h2 className="text-[16px] font-extrabold uppercase tracking-wide text-white">Sign in</h2>
              <p className="text-[11px] text-white/80">Module 1 · User Login &amp; Authentication</p>
            </div>
            <div className="p-6">
              {error && (
                <div role="alert" className="mb-4 flex items-start gap-2 rounded-[5px] border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  {error}
                </div>
              )}
              <div>
                <label htmlFor="username" className="label">
                  Username
                </label>
                <div className="relative">
                  <UserIcon size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input id="username" className="input pl-9" value={username} onChange={(e) => { setUsername(e.target.value); setError(''); }} autoComplete="username" placeholder="e.g. admin" />
                </div>
              </div>
              <div className="mt-3">
                <label htmlFor="password" className="label">
                  Password
                </label>
                <div className="relative">
                  <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input id="password" type={show ? 'text' : 'password'} className="input pl-9 pr-10" value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} autoComplete="current-password" />
                  <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              <button type="submit" className="btn btn-primary mt-5 w-full py-2.5 uppercase">
                <LogIn size={16} /> Sign in
              </button>
            </div>
          </form>
        </div>
      </main>
      {/* discreet developer format switch */}
      <div className="mx-auto flex w-full max-w-[1100px] items-center justify-end px-4 pb-4">
        <BankToggle />
      </div>
      <SiteFooter />
    </div>
  );
}

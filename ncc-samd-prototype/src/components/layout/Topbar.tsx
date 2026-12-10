import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Check,
  ChevronDown,
  Download,
  HardDrive,
  KeyRound,
  LogOut,
  Maximize2,
  Menu,
  Minimize2,
  RefreshCw,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  UserCheck,
  UserCircle2,
} from 'lucide-react';
import { GlobalSearch } from './GlobalSearch';
import { BrandLogo } from './BrandLogo';
import { PopoverMenu, type MenuItem } from '../common/PopoverMenu';
import { StatusBadge } from '../common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { useCollection } from '../../hooks/useData';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { findUserForRoleOrPersona, PREDEFINED_PERSONAS } from '../../services/auth';
import { notificationVisibleTo } from '../../services/supervisorNotify';
import { exportAllData, initializeDatabase, resetSampleData } from '../../services/storage';
import { recomputeAllLoans } from '../../services/loanService';
import { createAuditLog } from '../../services/repository';
import { downloadJson } from '../../utils/export';
import { useBank } from '../../theme/bankTheme';
import { displayEID } from '../../utils/format';

interface TopbarProps {
  onOpenNotifications: () => void;
  onOpenMobileNav: () => void;
  wideLayout: boolean;
  onToggleWide: () => void;
}

/** Site header – white band with the NCC Bank logo on the left and utility buttons + Switcher + Tools on the right. */
export function Topbar({ onOpenNotifications, onOpenMobileNav, wideLayout, onToggleWide }: TopbarProps) {
  const bank = useBank();
  const { user, role, persona, logout, switchRole, switchUser } = useAuth();
  const notifications = useCollection('notifications');
  const users = useCollection('users');
  const roles = useCollection('roles');
  const navigate = useNavigate();
  const confirm = useConfirm();
  const toast = useToast();
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  const unread = useMemo(
    () => notifications.filter((n) => !n.read && notificationVisibleTo(n, user, persona)).length,
    [notifications, user, persona],
  );
  const roleMap = useMemo(() => new Map(roles.map((r) => [r.id, r.name])), [roles]);

  const handleSwitchPersona = (p: string) => {
    const res = switchRole(p);
    if (!res.ok) {
      toast.error('Cannot switch role', res.error);
      return;
    }
    toast.success(`Role: ${p}`, `Signed in as ${res.user?.name} (${res.role?.name})`);
  };

  const handleSwitchUser = (userId: string) => {
    const res = switchUser(userId);
    if (!res.ok) {
      toast.error('Cannot switch user', res.error);
      return;
    }
    toast.success('User switched', `Active user: ${res.user?.name} (${res.role?.name})`);
  };

  const toggleBrowserFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      onToggleWide();
      toast.info('Wide layout toggled', 'Browser fullscreen was unavailable; toggled full-width layout instead.');
    }
  };

  const handleReloadSampleData = () => {
    const init = initializeDatabase();
    const rec = recomputeAllLoans({ source: 'Sample data reload', actorSystem: false });
    createAuditLog({
      module: 'System Administration',
      action: 'JOB_RUN',
      entityType: 'Database',
      entityId: 'SAMPLE_RELOAD',
      description: `Sample collections checked (${init.seeded.length} missing seeded); ${rec.checked} loans recomputed (${rec.changed} updated).`,
    });
    toast.success('Sample data verified & refreshed', `${rec.checked} loans recalculated (${rec.changed} updated).`);
  };

  const handleExportData = () => {
    downloadJson(exportAllData(), `ncc_recovery_backup_${new Date().toISOString().slice(0, 10)}.json`);
    createAuditLog({ module: 'System Administration', action: 'EXPORT', entityType: 'Database', entityId: 'ALL', description: 'Full database exported from header' });
    toast.success('JSON backup downloaded', 'All LocalStorage collections exported.');
  };

  const handleResetData = async () => {
    const ok = await confirm({
      title: 'Reset sample data?',
      message: 'All edits in this browser will be discarded and fresh fictional Bangladeshi seed data will be restored.',
      confirmLabel: 'Reset sample data',
      danger: true,
    });
    if (ok === null) return;
    resetSampleData();
    createAuditLog({ module: 'System Administration', action: 'RESET', entityType: 'Database', entityId: 'ALL', description: 'Database reset to initial seed state' });
    toast.success('Sample data reset', 'Initial seed data restored cleanly.');
  };

  const switcherItems = useMemo<MenuItem[]>(() => {
    const roleItems: MenuItem[] = PREDEFINED_PERSONAS.map((p) => {
      const found = findUserForRoleOrPersona(p);
      const active = persona === p;
      return {
        label: `Role: ${p} (${found.user?.name ?? 'User'})`,
        icon: active ? <Check size={14} /> : <Shield size={14} />,
        active,
        disabled: !found.user,
        onClick: () => handleSwitchPersona(p),
      };
    });
    const activeUsers = users
      .filter((u) => u.status === 'Active')
      .slice(0, 10)
      .map<MenuItem>((u, idx) => ({
        label: `User: ${u.name} (${roleMap.get(u.roleId) ?? 'User'})`,
        icon: u.id === user?.id ? <Check size={14} /> : <UserCheck size={14} />,
        active: u.id === user?.id,
        divider: idx === 0,
        onClick: () => handleSwitchUser(u.id),
      }));
    return [...roleItems, ...activeUsers];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persona, users, roleMap, user?.id]);

  const toolsItems: MenuItem[] = [
    {
      label: wideLayout ? 'Standard width (1400px)' : 'Wide presentation layout',
      icon: wideLayout ? <Minimize2 size={14} /> : <Maximize2 size={14} />,
      onClick: onToggleWide,
    },
    {
      label: isFullscreen ? 'Exit browser fullscreen' : 'Enter browser fullscreen',
      icon: isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />,
      onClick: toggleBrowserFullscreen,
    },
    {
      label: 'Reload / verify sample data',
      icon: <RefreshCw size={14} />,
      divider: true,
      onClick: handleReloadSampleData,
    },
    {
      label: 'Export all data (JSON)',
      icon: <Download size={14} />,
      onClick: handleExportData,
    },
    {
      label: 'Open Data & Integrity Tools',
      icon: <HardDrive size={14} />,
      onClick: () => navigate('/administration?tab=data'),
    },
    {
      label: 'Reset sample data',
      icon: <RotateCcw size={14} />,
      danger: true,
      divider: true,
      onClick: handleResetData,
    },
  ];

  return (
    <header className="no-print border-b-2 border-[#eeeeee] bg-white lg:flex lg:h-[72px] lg:items-center">
      <div className="ncc-container mx-auto flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 lg:h-full lg:flex-nowrap lg:overflow-hidden lg:py-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[5px] border border-slate-200 bg-white text-navy-800 shadow-sm transition hover:bg-slate-50 lg:hidden"
        >
          <Menu size={19} />
        </button>
        <div className="min-w-0 shrink lg:hidden">
          <BrandLogo className="h-10" />
        </div>
        <div className="ncc-brand-short min-w-0 shrink leading-none">
          <div className="truncate text-[13px] font-bold uppercase text-navy-700">Recovery</div>
          <div className="mt-0.5 truncate text-[11px] text-slate-500">Loan Recovery</div>
        </div>
        <div className="ncc-brand-full min-w-0 max-w-[22rem] shrink leading-tight">
          <div className="truncate text-[12px] font-bold uppercase text-navy-700" title={bank.division}>{bank.division}</div>
          <div className="truncate text-[11px] text-slate-500" title={bank.system}>{bank.system}</div>
        </div>

        <div className="ml-auto flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2 md:flex-nowrap">
          <div className="hidden min-w-0 max-w-md flex-1 md:flex">
            <GlobalSearch />
          </div>

          <PopoverMenu
            width={320}
            items={switcherItems}
            trigger={({ toggle, ref }) => (
              <button
                ref={ref}
                onClick={toggle}
                aria-label="Role and user switcher"
                title="Switch active role or user"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[5px] border border-navy-200 bg-navy-50 px-2.5 text-xs font-semibold text-navy-800 hover:bg-navy-100"
              >
                <Shield size={14} className="shrink-0 text-navy-700" />
                <span className="hidden font-normal text-slate-500 2xl:inline">Role:</span>
                <StatusBadge status={persona} />
                <ChevronDown size={13} className="text-navy-600" />
              </button>
            )}
          />

          <PopoverMenu
            width={250}
            items={toolsItems}
            trigger={({ toggle, ref }) => (
              <button
                ref={ref}
                onClick={toggle}
                aria-label="System controls"
                title="Presentation & Data Controls"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[5px] border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <SlidersHorizontal size={14} className="shrink-0 text-navy-700" />
                <span className="hidden 2xl:inline">Tools</span>
              </button>
            )}
          />

          <button className="relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[5px] bg-ncc-button px-2.5 text-[13px] font-extrabold uppercase text-white hover:bg-navy-800" onClick={onOpenNotifications} aria-label={`Notifications, ${unread} unread`}>
            <Bell size={16} />
            <span className="hidden 2xl:inline">Alerts</span>
            {unread > 0 && <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{unread}</span>}
          </button>
          <PopoverMenu
            width={260}
            items={[
              { label: 'My profile & security', icon: <UserCircle2 size={15} />, onClick: () => navigate('/authentication?tab=profile') },
              { label: 'Change password', icon: <KeyRound size={15} />, onClick: () => navigate('/authentication?tab=profile') },
              {
                label: 'Sign out',
                icon: <LogOut size={15} />,
                danger: true,
                divider: true,
                onClick: async () => {
                  const ok = await confirm({ title: 'Sign out?', message: 'You will be returned to the login screen. Your data stays saved in this browser.', confirmLabel: 'Sign out' });
                  if (ok !== null) logout();
                },
              },
            ]}
            trigger={({ toggle, ref }) => (
              <button ref={ref} onClick={toggle} className="flex h-9 max-w-[210px] shrink-0 items-center gap-2 rounded-[5px] border border-slate-200 bg-white px-2 hover:bg-slate-50" aria-label="User menu">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-700 text-[11px] font-bold text-white">
                  {(user?.name ?? 'U').split(' ').filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}
                </span>
                <span className="ncc-user-meta min-w-0 max-w-[9rem] text-left leading-tight">
                  <span className="block truncate text-[12px] font-bold text-navy-700">{user?.name}</span>
                  <span className="block truncate text-[10px] text-slate-500">{user?.employeeId ? displayEID(user.employeeId, bank.id) : role?.name}</span>
                </span>
                <ChevronDown size={14} className="ncc-user-meta shrink-0 text-slate-400" />
              </button>
            )}
          />
        </div>
        <div className="w-full md:hidden">
          <GlobalSearch />
        </div>
      </div>
    </header>
  );
}

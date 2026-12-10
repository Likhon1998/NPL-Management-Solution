import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';
import { Topbar } from './Topbar';
import { HeaderSlotContext } from '../common/PageHeader';
import { MainNav } from './MainNav';
import { BrandLogo } from './BrandLogo';
import { NotificationDrawer } from './NotificationDrawer';
import { SupervisorPopupHost } from './SupervisorPopupHost';
import { MODULES } from '../../data/modules';
import { UI_PREFS_KEY } from '../../services/storage';
import { formatDateTime } from '../../utils/format';
import { cn } from '../../utils/cn';
import { useBank } from '../../theme/bankTheme';

function readUiPref(key: 'wideLayout' | 'sidebarCollapsed'): boolean {
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    if (!raw) return false;
    return !!(JSON.parse(raw) as Record<string, unknown>)[key];
  } catch {
    return false;
  }
}

function writeUiPref(key: 'wideLayout' | 'sidebarCollapsed', value: boolean) {
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    const cur = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ ...cur, [key]: value }));
  } catch {
    // ignore storage errors for UI preference
  }
}

function Breadcrumbs({ sectionSlotRef }: { sectionSlotRef: (el: HTMLDivElement | null) => void }) {
  const { pathname } = useLocation();
  const mod = MODULES.find((m) => pathname === m.path || pathname.startsWith(`${m.path}/`));
  return (
    <div className="no-print mb-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-xs text-slate-500">
        <Link to="/" className="inline-flex shrink-0 items-center gap-1 text-navy-700 hover:underline">
          <Home size={13} /> Home
        </Link>
        <ChevronRight size={13} className="shrink-0 text-slate-300" />
        {mod ? (
          mod.nav === false ? (
            <span className="truncate font-bold text-navy-700">{mod.shortTitle}</span>
          ) : (
            <>
              <span className="hidden truncate sm:inline">{mod.group}</span>
              <ChevronRight size={13} className="hidden shrink-0 text-slate-300 sm:inline" />
              <span className="truncate font-bold text-navy-700">{mod.shortTitle}</span>
            </>
          )
        ) : (
          <span className="truncate font-bold text-navy-700">Executive Dashboard</span>
        )}
      </nav>
      {/* Section dropdown + module actions — wrap instead of crushing the breadcrumb */}
      <div ref={sectionSlotRef} className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2" />
    </div>
  );
}

/**
 * Page shell: header and header stay across the top.
 * Module navigation is a left sidebar; page content sits beside it.
 */
export function AppLayout() {
  const bank = useBank();
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sectionSlot, setSectionSlot] = useState<HTMLElement | null>(null);
  const [wideLayout, setWideLayout] = useState<boolean>(() => readUiPref('wideLayout'));
  const [sideCollapsed, setSideCollapsed] = useState<boolean>(() => readUiPref('sidebarCollapsed'));
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);

  useEffect(() => {
    document.documentElement.dataset.wide = wideLayout ? 'true' : 'false';
    writeUiPref('wideLayout', wideLayout);
  }, [wideLayout]);

  useEffect(() => {
    writeUiPref('sidebarCollapsed', sideCollapsed);
  }, [sideCollapsed]);

  return (
    <div className="app-shell flex h-screen flex-col overflow-hidden bg-white">
      <div className="relative z-30 flex shrink-0 items-stretch overflow-hidden">
        <div className={cn('ncc-side-col ncc-logo-cell no-print hidden h-[72px] items-center border-b-2 border-[#eeeeee] bg-white lg:flex', sideCollapsed && 'is-collapsed')}>
          <div className="ncc-logo-clip">
            <BrandLogo className="h-11 max-w-none" />
          </div>
        </div>
        <div className="min-w-0 flex-1 overflow-hidden">
          <Topbar onOpenNotifications={() => setNotifOpen(true)} onOpenMobileNav={() => setMobileNavOpen(true)} wideLayout={wideLayout} onToggleWide={() => setWideLayout((w) => !w)} />
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <MainNav collapsed={sideCollapsed} onToggleCollapsed={() => setSideCollapsed((c) => !c)} mobileOpen={mobileNavOpen} onMobileOpenChange={setMobileNavOpen} />
        <div className="app-scroll flex min-w-0 flex-1 flex-col overflow-y-auto">
          <main className="flex-1">
            <div className="ncc-container mx-auto w-full px-4 py-5 sm:px-6">
              <div className="print-only mb-4 border-b-2 border-navy-800 pb-2">
                <div className="flex items-baseline justify-between gap-4">
                  <div>
                    <div className="text-base font-extrabold uppercase tracking-wide text-navy-900">{bank.legal} — {bank.division}</div>
                    <div className="text-xs text-slate-600">Loan Recovery &amp; Special Asset Management System (Prototype Print View)</div>
                  </div>
                  <div className="text-right text-[11px] text-slate-500">Printed: {formatDateTime(new Date().toISOString())}</div>
                </div>
              </div>
              <HeaderSlotContext.Provider value={sectionSlot}>
                <Breadcrumbs sectionSlotRef={setSectionSlot} />
                <Outlet />
              </HeaderSlotContext.Provider>
            </div>
          </main>
        </div>
      </div>
      <NotificationDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />
      <SupervisorPopupHost />
    </div>
  );
}

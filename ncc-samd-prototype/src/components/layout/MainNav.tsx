import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { BarChart3, ChevronDown, ChevronsLeft, ChevronsRight, Landmark, LayoutDashboard, Scale, Settings2, ShieldCheck, X, type LucideIcon } from 'lucide-react';
import { MODULES, type ModuleDef } from '../../data/modules';
import { useAuth } from '../../hooks/useAuth';
import { cn } from '../../utils/cn';
import { BrandLogo } from './BrandLogo';

const GROUPS: ModuleDef['group'][] = ['Core Recovery', 'Legal & Assets', 'Intelligence', 'Configuration', 'Governance'];

const GROUP_META: Record<ModuleDef['group'], { icon: LucideIcon }> = {
  'Core Recovery': { icon: Landmark },
  'Legal & Assets': { icon: Scale },
  Intelligence: { icon: BarChart3 },
  Configuration: { icon: Settings2 },
  Governance: { icon: ShieldCheck },
};

function useNavGroups() {
  const { can } = useAuth();
  return GROUPS.map((g) => ({
    group: g,
    items: MODULES.filter((m) => m.group === g && can(m.key, 'view')),
  })).filter((g) => g.items.length > 0);
}

function groupIsActive(group: string, pathname: string) {
  return MODULES.some((m) => m.group === group && (pathname === m.path || pathname.startsWith(`${m.path}/`)));
}

function SidebarLinks({
  onNavigate,
  collapsed = false,
  onRequestExpand,
}: {
  onNavigate?: () => void;
  collapsed?: boolean;
  onRequestExpand?: () => void;
}) {
  const { pathname } = useLocation();
  const visibleGroups = useNavGroups();
  const activeGroup = visibleGroups.find((g) => groupIsActive(g.group, pathname))?.group ?? null;
  // Accordion: only one group is open at a time; it follows the current page and is closed on the dashboard.
  const [open, setOpen] = useState<string | null>(activeGroup);

  useEffect(() => {
    setOpen(activeGroup);
  }, [activeGroup]);

  const toggle = (group: string) => {
    if (collapsed) {
      // from the icon rail: widen the sidebar and open the chosen group
      setOpen(group);
      onRequestExpand?.();
      return;
    }
    setOpen((cur) => (cur === group ? null : group));
  };

  return (
    <nav className="flex flex-col gap-0.5" aria-label="Primary navigation">
      <NavLink
        to="/"
        end
        onClick={onNavigate}
        title={collapsed ? 'Dashboard' : undefined}
        aria-label={collapsed ? 'Dashboard' : undefined}
        className={({ isActive }) => cn('ncc-side-link', isActive && 'is-active')}
      >
        <span className="ncc-side-icon">
          <LayoutDashboard size={15} />
        </span>
        <span className="ncc-side-label min-w-0 flex-1 truncate">Dashboard</span>
      </NavLink>

      {visibleGroups.map(({ group, items }) => {
        const expanded = !collapsed && open === group;
        const active = activeGroup === group;
        const Icon = GROUP_META[group].icon;
        return (
          <div key={group}>
            <button
              type="button"
              className={cn('ncc-side-group', active && 'is-active', expanded && 'is-open')}
              aria-expanded={collapsed ? undefined : expanded}
              aria-controls={collapsed ? undefined : `side-group-${group}`}
              aria-label={collapsed ? group : undefined}
              title={collapsed ? group : undefined}
              onClick={() => toggle(group)}
            >
              <span className="ncc-side-icon">
                <Icon size={14} />
              </span>
              <span className="ncc-side-label min-w-0 flex-1 truncate text-left">{group}</span>
              {active && !expanded && <span className="ncc-side-label h-1.5 w-1.5 shrink-0 rounded-full bg-[#ce1f25] ring-2 ring-white/80" aria-label="Current section" />}
              <ChevronDown size={14} className={cn('ncc-side-label shrink-0 text-white/70 transition-transform duration-200', expanded && 'rotate-180')} />
              {active && <span className="ncc-rail-dot" aria-hidden="true" />}
            </button>
            <div id={`side-group-${group}`} className={cn('ncc-side-panel', expanded && 'is-open')} inert={!expanded}>
              <div>
                <ul className="ncc-dropdown ncc-side-list">
                  {items.map((m) => {
                    const ItemIcon = m.icon;
                    return (
                      <li key={m.key}>
                        <NavLink to={m.path} onClick={onNavigate} title={m.shortTitle} aria-label={m.shortTitle} className={({ isActive }) => cn('ncc-dropdown-item', isActive && 'is-active')}>
                          <ItemIcon size={14} className="ncc-side-child-icon shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{m.shortTitle}</span>
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function SidebarFrame({ onClose, showLogo, children }: { onClose?: () => void; showLogo?: boolean; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {showLogo ? (
        <div className="flex shrink-0 items-center justify-between gap-2 bg-white px-4 py-3">
          <BrandLogo className="h-10" />
          {onClose && (
            <button type="button" className="rounded-md p-1.5 text-navy-800 hover:bg-slate-100" onClick={onClose} aria-label="Close navigation">
              <X size={18} />
            </button>
          )}
        </div>
      ) : (
        <div className="shrink-0 whitespace-nowrap px-4 pb-1 pt-4">
          <p className="ncc-side-kicker ncc-side-label text-[10px] font-bold uppercase tracking-[0.16em]">Modules</p>
          <span className="ncc-accent-bar ncc-side-label mt-2 block" />
        </div>
      )}
      <div className="ncc-sidebar-scroll min-h-0 flex-1 overflow-y-auto px-2.5 pb-4 pt-2">{children}</div>
      <div className="ncc-side-foot shrink-0 overflow-hidden whitespace-nowrap px-4 py-2.5">
        <p className="text-[10.5px] font-semibold text-[#eeeeee]">Recovery</p>
      </div>
    </div>
  );
}

/** Left sidebar for the 20 modules. On small screens it opens as an overlay. */
export function MainNav({ collapsed = false, onToggleCollapsed, mobileOpen, onMobileOpenChange }: { collapsed?: boolean; onToggleCollapsed?: () => void; mobileOpen: boolean; onMobileOpenChange: (open: boolean) => void }) {
  const { pathname } = useLocation();

  useEffect(() => {
    onMobileOpenChange(false);
  }, [pathname, onMobileOpenChange]);

  return (
    <>
      <div className={cn('ncc-side-col no-print relative hidden h-full min-h-0 lg:block', collapsed && 'is-collapsed')}>
        <aside className="ncc-sidebar h-full min-h-0 w-full overflow-hidden" aria-label="Module sidebar">
          {/* fixed-width inner panel: collapsing only clips it, so icons never move or re-wrap */}
          <div className="ncc-side-inner h-full min-h-0">
            <SidebarFrame>
              <SidebarLinks collapsed={collapsed} onRequestExpand={onToggleCollapsed} />
            </SidebarFrame>
          </div>
        </aside>
        {onToggleCollapsed && (
          <button
            type="button"
            className="ncc-side-toggle absolute -right-[13px] top-5 z-30"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronsRight size={14} /> : <ChevronsLeft size={14} />}
          </button>
        )}
      </div>

      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden">
          <button type="button" className="absolute inset-0 bg-navy-950/50" aria-label="Close navigation" onClick={() => onMobileOpenChange(false)} />
          <aside className="ncc-sidebar relative h-full w-[min(300px,88vw)] shadow-2xl">
            <SidebarFrame showLogo onClose={() => onMobileOpenChange(false)}>
              <SidebarLinks onNavigate={() => onMobileOpenChange(false)} />
            </SidebarFrame>
          </aside>
        </div>
      )}
    </>
  );
}

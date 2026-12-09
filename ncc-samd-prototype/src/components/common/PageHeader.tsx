import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Lock, Shield, type LucideIcon } from 'lucide-react';
import { MODULE_BY_KEY } from '../../data/modules';
import { useAuth } from '../../hooks/useAuth';
import { cn } from '../../utils/cn';

/** Slot in the breadcrumb line (provided by AppLayout) where the Section dropdown lives. */
export const HeaderSlotContext = createContext<HTMLElement | null>(null);

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  icon?: LucideIcon;
  badge?: string;
  /** Optional status / chips shown beside the title (never crushed by action buttons). */
  titleExtra?: ReactNode;
  actions?: ReactNode;
  className?: string;
  sectionSlotRef?: (el: HTMLDivElement | null) => void;
}

/**
 * Page title block. Title stays full-width and never-crushable; actions wrap on their
 * own row so long button strips (loan details, etc.) cannot squeeze the heading.
 */
export function PageHeader({ title, description, icon: Icon, badge, titleExtra, actions, className, sectionSlotRef }: PageHeaderProps) {
  return (
    <div className={cn('mb-5 space-y-3.5', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {Icon && (
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-[5px] bg-navy-700 text-white shadow-sm">
            <Icon size={20} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <h1 className="ncc-heading max-w-full text-[20px] leading-tight">{title}</h1>
            {badge && <span className="shrink-0 rounded-[5px] bg-ncc-button px-1.5 py-0.5 text-[11px] font-bold text-white">{badge}</span>}
            {titleExtra}
          </div>
          {description && (
            typeof description === 'string'
              ? <p className="mt-2 text-[13px] leading-relaxed text-slate-500">{description}</p>
              : <div className="mt-2 text-[13px] leading-relaxed text-slate-500">{description}</div>
          )}
        </div>
      </div>
      {(actions || sectionSlotRef) && (
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          {sectionSlotRef && <div ref={sectionSlotRef} className="flex items-center" />}
        </div>
      )}
    </div>
  );
}

/** Page wrapper bound to one of the 20 BRD modules – pulls title/description/icon from the module registry and enforces View permission. */
export function ModulePage({ moduleKey, actions, children }: { moduleKey: string; actions?: ReactNode; children: ReactNode }) {
  const m = MODULE_BY_KEY[moduleKey];
  const { can, role, persona, switchRole } = useAuth();
  const sectionSlot = useContext(HeaderSlotContext);
  const hasView = can(moduleKey, 'view');

  if (!hasView) {
    return (
      <div>
        <PageHeader title={m.title} description={m.description} icon={m.icon} />
        <div className="card mx-auto mt-6 max-w-xl p-8 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <Lock size={22} />
          </div>
          <h2 className="text-lg font-bold text-navy-700">Access Restricted for Current Role</h2>
          <p className="mt-2 text-sm text-slate-600">
            Your active role <b>{role?.name ?? persona}</b> ({persona}) does not hold <b>View</b> permission on <b>{m.title}</b>.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Use the Role Switcher in the top bar (or in System Administration → Role Management) to inspect or modify permissions.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link to="/" className="btn btn-secondary">
              Return to Dashboard
            </Link>
            <button type="button" className="btn btn-primary" onClick={() => switchRole('Administrator')}>
              <Shield size={15} /> Switch to Administrator
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* page actions join the Section dropdown in the breadcrumb line (slot provided by AppLayout) */}
      {actions && (sectionSlot
        ? createPortal(<div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>, sectionSlot)
        : <div className="mb-4 flex flex-wrap items-center justify-end gap-2">{actions}</div>)}
      {children}
    </div>
  );
}

import { useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { cn } from '../../utils/cn';
import { PopoverMenu } from './PopoverMenu';
import { HeaderSlotContext } from './PageHeader';

export interface TabDef {
  key: string;
  label: string;
  icon?: LucideIcon;
  count?: number;
}

interface TabsProps {
  tabs: TabDef[];
  active: string;
  onChange: (key: string) => void;
  className?: string;
  /** Portal into the breadcrumb-line slot (page-level selectors). Inner panel tabs (drawers) pass false. */
  headerSlot?: boolean;
}

/**
 * Section selector as a professional dropdown (replaces the old scrolling tab row):
 * the current section is shown in a select-style button, all sections live in the menu.
 */
export function Tabs({ tabs, active, onChange, className, headerSlot = true }: TabsProps) {
  const slot = useContext(HeaderSlotContext);
  const activeTab = tabs.find((t) => t.key === active) ?? tabs[0];
  if (!activeTab) return null;
  const ActiveIcon = activeTab.icon;
  const inHeader = headerSlot && !!slot;
  const selector = (
    <div className={cn(inHeader ? 'flex items-center' : 'mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5', className)}>
      {!inHeader && <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Section</span>}
      <PopoverMenu
        align="left"
        width={320}
        items={tabs.map((t) => {
          const Icon = t.icon;
          return {
            label: t.count !== undefined ? `${t.label} (${t.count})` : t.label,
            icon: Icon ? <Icon size={15} /> : undefined,
            active: t.key === activeTab.key,
            onClick: () => onChange(t.key),
          };
        })}
        trigger={({ open, toggle, ref }) => (
          <button
            ref={ref}
            type="button"
            onClick={toggle}
            aria-haspopup="menu"
            aria-expanded={open}
            title={activeTab.label}
            aria-label={`Select section, current: ${activeTab.label}`}
            className={cn(
              'flex h-10 w-full min-w-0 items-center gap-2.5 rounded-[5px] border bg-white px-3 text-left text-[13px] font-semibold text-navy-800 shadow-sm transition',
              inHeader ? 'w-[168px] min-[480px]:w-[230px] sm:w-[290px]' : 'sm:w-[340px]',
              open ? 'border-navy-500 ring-2 ring-navy-100' : 'border-slate-300 hover:border-navy-400',
            )}
          >
            {ActiveIcon && (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-navy-700 text-white">
                <ActiveIcon size={14} />
              </span>
            )}
            <span className="min-w-0 flex-1 truncate">{activeTab.label}</span>
            <ChevronDown size={15} className={cn('shrink-0 text-slate-500 transition-transform', open && 'rotate-180')} />
          </button>
        )}
      />
    </div>
  );
  return inHeader && slot ? createPortal(selector, slot) : selector;
}

/** Tab state stored in the URL (?tab=key) so tabs are linkable and survive refresh. */
export function useTabParam(tabs: TabDef[], fallback?: string): [string, (key: string) => void] {
  const [params, setParams] = useSearchParams();
  const current = params.get('tab');
  const active = tabs.some((t) => t.key === current) ? (current as string) : fallback ?? tabs[0].key;
  const setTab = (key: string) => {
    const next = new URLSearchParams(params);
    next.set('tab', key);
    next.delete('open');
    setParams(next, { replace: true });
  };
  return [active, setTab];
}

/** Convenience wrapper: renders Tabs + the matching panel. */
export function TabbedPanels({ tabs, panels, fallback }: { tabs: TabDef[]; panels: Record<string, ReactNode>; fallback?: string }) {
  const [active, setActive] = useTabParam(tabs, fallback);
  return (
    <>
      <Tabs tabs={tabs} active={active} onChange={setActive} />
      <div key={active}>{panels[active]}</div>
    </>
  );
}

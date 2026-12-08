import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../../utils/cn';

interface DetailDrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: 'md' | 'lg' | 'xl';
  headerExtra?: ReactNode;
}

const W = { md: 'max-w-md', lg: 'max-w-xl', xl: 'max-w-3xl' } as const;

export function DetailDrawer({ open, title, subtitle, onClose, children, footer, width = 'lg', headerExtra }: DetailDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="no-print fixed inset-0 z-[70] flex justify-end bg-slate-900/40 anim-fade" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-label={title} className={cn('anim-slide-in flex h-full w-full flex-col bg-white shadow-2xl', W[width])}>
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-b from-[#f6f9fc] to-white px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-navy-800">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p>}
            {headerExtra && <div className="mt-2">{headerExtra}</div>}
          </div>
          <button className="btn-icon -mr-1" onClick={onClose} aria-label="Close panel">
            <X size={18} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  );
}

export function DetailGrid({ items }: { items: { label: string; value: ReactNode; wide?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      {items.map((it) => (
        <div key={it.label} className={cn('rounded-lg bg-[#eef4fb] px-3 py-2 ring-1 ring-[#c9daee]', it.wide ? 'sm:col-span-2' : undefined)}>
          <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{it.label}</dt>
          <dd className="mt-0.5 break-words text-[13px] font-medium text-slate-800">{it.value === undefined || it.value === '' ? '—' : it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

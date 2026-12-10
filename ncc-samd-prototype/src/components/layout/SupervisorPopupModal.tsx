import { createPortal } from 'react-dom';
import { BellRing, X } from 'lucide-react';
import type { AppNotification } from '../../types';
import { timeAgo } from '../../utils/format';
import { cn } from '../../utils/cn';

const ACCENT: Record<AppNotification['type'], { ring: string; chip: string; glow: string }> = {
  Info: { ring: 'from-sky-500 to-navy-700', chip: 'bg-sky-100 text-sky-800', glow: 'shadow-sky-900/20' },
  Warning: { ring: 'from-amber-500 to-orange-600', chip: 'bg-amber-100 text-amber-900', glow: 'shadow-amber-900/25' },
  Critical: { ring: 'from-red-500 to-rose-700', chip: 'bg-red-100 text-red-800', glow: 'shadow-red-900/30' },
  Success: { ring: 'from-emerald-500 to-teal-700', chip: 'bg-emerald-100 text-emerald-900', glow: 'shadow-emerald-900/20' },
};

/** Shared centered supervisor alert modal — portaled to body so app-shell overflow cannot hide it. */
export function SupervisorPopupModal({
  current,
  remaining = 0,
  onDismiss,
  onView,
}: {
  current: Pick<AppNotification, 'title' | 'message' | 'type' | 'activityKind' | 'source' | 'createdAt'>;
  remaining?: number;
  onDismiss: () => void;
  onView: () => void;
}) {
  const accent = ACCENT[current.type] ?? ACCENT.Warning;

  return createPortal(
    <div
      className="no-print fixed inset-0 z-[99999] flex items-center justify-center p-4 sm:p-6"
      role="presentation"
      data-supervisor-popup="true"
    >
      <button type="button" className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" aria-label="Dismiss pop-up backdrop" onClick={onDismiss} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="supervisor-popup-title"
        aria-describedby="supervisor-popup-body"
        className={cn(
          'relative z-10 w-full max-w-[420px] animate-[popupIn_0.22s_ease-out] overflow-hidden rounded-2xl bg-white shadow-2xl outline-none',
          accent.glow,
        )}
      >
        <div className={cn('h-1.5 w-full bg-gradient-to-r', accent.ring)} />
        <div className="relative px-6 pb-6 pt-5">
          <button
            type="button"
            className="absolute right-3 top-3 rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close pop-up"
            onClick={onDismiss}
          >
            <X size={18} />
          </button>
          <div className="flex flex-col items-center text-center">
            <div className={cn('mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br text-white shadow-lg', accent.ring)}>
              <BellRing size={26} strokeWidth={2.25} />
            </div>
            <div className={cn('mb-2 inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider', accent.chip)}>
              Supervisor alert
              {remaining > 0 ? ` · +${remaining} more` : ''}
            </div>
            <h2 id="supervisor-popup-title" className="text-lg font-extrabold leading-snug text-navy-950">
              {current.title}
            </h2>
            <p id="supervisor-popup-body" className="mt-2 text-sm leading-relaxed text-slate-600">
              {current.message}
            </p>
            <p className="mt-3 text-[11px] text-slate-400">
              {current.activityKind ?? current.source ?? 'RM Activity'} · {current.createdAt ? timeAgo(current.createdAt) : 'just now'}
            </p>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button type="button" className="btn btn-secondary w-full justify-center" onClick={onDismiss}>
              Dismiss
            </button>
            <button type="button" className="btn btn-primary w-full justify-center" onClick={onView}>
              View details
            </button>
          </div>
        </div>
      </div>
      <style>{`
        @keyframes popupIn {
          from { opacity: 0; transform: translateY(12px) scale(0.96); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
    </div>,
    document.body,
  );
}

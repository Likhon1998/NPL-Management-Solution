import { useMemo, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, CircleAlert, HandCoins, Sparkles } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { getAll, subscribe } from '../../services/storage';
import { isSupervisorPersona } from '../../services/supervisorNotify';
import { isOpenPtp } from '../../services/rmEngine';
import { formatBDT, formatBDTCompact, formatDate, formatNumber, todayISO } from '../../utils/format';
import { cn } from '../../utils/cn';

function sumRemaining(rows: { promisedAmount: number; paidAmount?: number }[]) {
  return rows.reduce((s, p) => s + Math.max(0, p.promisedAmount - (p.paidAmount ?? 0)), 0);
}

/**
 * Highlighted daily system reminder: today's PTP amounts for Supervisor dashboards.
 * Division-wide (unscoped) so the reminder is a true day-wise system view.
 */
export function DayWisePtpReminder() {
  const { persona } = useAuth();
  const ptps = useSyncExternalStore(subscribe, () => getAll('ptps'));
  const nav = useNavigate();
  const today = todayISO();

  const stats = useMemo(() => {
    const open = ptps.filter(isOpenPtp);
    const dueToday = open.filter((p) => p.promisedDate === today);
    const overdue = open.filter((p) => p.promisedDate < today);
    const obtainedToday = ptps.filter((p) => (p.createdAt || '').slice(0, 10) === today);
    return {
      dueTodayCount: dueToday.length,
      dueTodayAmount: sumRemaining(dueToday),
      overdueCount: overdue.length,
      overdueAmount: sumRemaining(overdue),
      obtainedTodayCount: obtainedToday.length,
      obtainedTodayAmount: obtainedToday.reduce((s, p) => s + p.promisedAmount, 0),
    };
  }, [ptps, today]);

  if (!isSupervisorPersona(persona)) return null;

  const hot = stats.dueTodayCount > 0 || stats.overdueCount > 0;

  return (
    <section
      aria-label="System reminder for day-wise PTP amount"
      className={cn(
        'relative mb-4 overflow-hidden rounded-xl border-2 shadow-md',
        hot ? 'border-amber-400 bg-gradient-to-br from-amber-50 via-white to-orange-50' : 'border-navy-200 bg-gradient-to-br from-sky-50 via-white to-navy-50',
      )}
    >
      <div className={cn('absolute inset-y-0 left-0 w-1.5', hot ? 'bg-gradient-to-b from-amber-500 to-orange-600' : 'bg-gradient-to-b from-navy-600 to-sky-500')} />
      <div className="absolute -right-8 -top-8 h-28 w-28 rounded-full bg-amber-200/40 blur-2xl" aria-hidden />

      <div className="relative px-4 py-3.5 sm:px-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-navy-900 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
              <Sparkles size={12} className="text-amber-300" />
              System reminder · Day-wise PTP amount
            </div>
            <h2 className="text-base font-extrabold text-navy-950 sm:text-lg">
              Today&apos;s Promise-to-Pay · {formatDate(today)}
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Daily view of PTP amounts due today for supervisor follow-up (does not change loan balances).
            </p>
          </div>
          <button type="button" className="btn btn-primary btn-sm shrink-0" onClick={() => nav('/ptp-calls?tab=list&filter=due')}>
            <CalendarClock size={14} /> View due today
          </button>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <div
            className={cn(
              'rounded-lg border px-3 py-2.5',
              stats.dueTodayCount ? 'border-amber-300 bg-amber-100/80 ring-2 ring-amber-300/60' : 'border-slate-200 bg-white/80',
            )}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-amber-900">
              <HandCoins size={13} /> Due today
            </div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-navy-950">{formatBDTCompact(stats.dueTodayAmount)}</div>
            <div className="text-[11px] text-slate-600">
              {formatNumber(stats.dueTodayCount)} open promise{stats.dueTodayCount === 1 ? '' : 's'} · {formatBDT(stats.dueTodayAmount)}
            </div>
          </div>

          <div
            className={cn(
              'rounded-lg border px-3 py-2.5',
              stats.overdueCount ? 'border-red-300 bg-red-50 ring-1 ring-red-200' : 'border-slate-200 bg-white/80',
            )}
          >
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-red-800">
              <CircleAlert size={13} /> Overdue (open)
            </div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-navy-950">{formatBDTCompact(stats.overdueAmount)}</div>
            <div className="text-[11px] text-slate-600">
              {formatNumber(stats.overdueCount)} past due · {formatBDT(stats.overdueAmount)}
            </div>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-emerald-900">
              <CalendarClock size={13} /> Obtained today
            </div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-navy-950">{formatBDTCompact(stats.obtainedTodayAmount)}</div>
            <div className="text-[11px] text-slate-600">
              {formatNumber(stats.obtainedTodayCount)} new PTP{stats.obtainedTodayCount === 1 ? '' : 's'} recorded · {formatBDT(stats.obtainedTodayAmount)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

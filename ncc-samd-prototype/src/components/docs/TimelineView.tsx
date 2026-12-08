import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, Building2, CalendarCheck, CheckSquare, FileText, Gavel, Hammer, Handshake, MapPin, MessageSquare, Phone, RefreshCw, Scale, ShieldAlert, Users2, FileMinus, type LucideIcon } from 'lucide-react';
import { ExportMenu } from '../common/ExportMenu';
import { SearchInput } from '../common/SearchInput';
import { EmptyState } from '../common/States';
import { TIMELINE_KINDS, type TimelineEvent, type TimelineKind } from '../../services/infoEngine';
import { useRefs } from '../../hooks/useData';
import { formatBDT, formatDateTime } from '../../utils/format';
import { cn } from '../../utils/cn';

const ICON: Record<TimelineKind, LucideIcon> = {
  Payment: Banknote,
  PTP: CalendarCheck,
  Call: Phone,
  Visit: MapPin,
  Task: CheckSquare,
  Notice: Scale,
  Legal: Gavel,
  Auction: Hammer,
  Settlement: Handshake,
  Restructuring: RefreshCw,
  'Write-off': FileMinus,
  Communication: MessageSquare,
  Document: FileText,
  Escalation: ShieldAlert,
  Allocation: Users2,
};
const TONE: Record<TimelineEvent['tone'], string> = {
  success: 'bg-emerald-100 text-emerald-700 ring-emerald-200',
  danger: 'bg-red-100 text-red-700 ring-red-200',
  warning: 'bg-amber-100 text-amber-700 ring-amber-200',
  info: 'bg-sky-100 text-sky-700 ring-sky-200',
  neutral: 'bg-slate-100 text-slate-600 ring-slate-200',
};

/** Chronological recovery activity for a borrower / loan / the whole portfolio, with kind filters and export. */
export function TimelineView({ events, exportName = 'recovery_timeline', pageSize = 40, showBorrower = true }: { events: TimelineEvent[]; exportName?: string; pageSize?: number; showBorrower?: boolean }) {
  const refs = useRefs();
  const [kinds, setKinds] = useState<Set<TimelineKind>>(new Set());
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const counts = useMemo(() => {
    const m = new Map<TimelineKind, number>();
    events.forEach((e) => m.set(e.kind, (m.get(e.kind) ?? 0) + 1));
    return m;
  }, [events]);
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return events.filter((e) => (kinds.size === 0 || kinds.has(e.kind)) && (!term || `${e.title} ${e.detail} ${e.actor ?? ''} ${refs.loans.get(e.loanId ?? '')?.accountNo ?? ''}`.toLowerCase().includes(term)));
  }, [events, kinds, q, refs.loans]);
  const shown = filtered.slice(0, limit);
  const toggle = (k: TimelineKind) => {
    setLimit(pageSize);
    setKinds((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  };
  const cols = [
    { header: 'Date & time', value: (e: TimelineEvent) => e.at },
    { header: 'Type', value: (e: TimelineEvent) => e.kind },
    { header: 'Borrower', value: (e: TimelineEvent) => refs.customerName(e.customerId) },
    { header: 'Loan account', value: (e: TimelineEvent) => refs.loans.get(e.loanId ?? '')?.accountNo ?? '' },
    { header: 'Activity', value: (e: TimelineEvent) => e.title },
    { header: 'Detail', value: (e: TimelineEvent) => e.detail },
    { header: 'Amount (BDT)', value: (e: TimelineEvent) => e.amount ?? '' },
    { header: 'By', value: (e: TimelineEvent) => e.actor ?? '' },
  ];

  return (
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={(v) => { setQ(v); setLimit(pageSize); }} placeholder="Search activity, notes, account…" className="w-64 max-w-full" />
        <span className="text-xs text-slate-500">{filtered.length} of {events.length} activities</span>
        <div className="ml-auto"><ExportMenu rows={filtered} columns={cols} filename={exportName} moduleName="Information Management & Documentation" /></div>
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {TIMELINE_KINDS.filter((k) => counts.has(k)).map((k) => {
          const Icon = ICON[k];
          const on = kinds.has(k);
          return (
            <button key={k} onClick={() => toggle(k)} aria-pressed={on} className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition', on ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-navy-400')}>
              <Icon size={12} /> {k} <span className={cn('rounded-full px-1 text-[10px]', on ? 'bg-white/20' : 'bg-slate-100 text-slate-500')}>{counts.get(k)}</span>
            </button>
          );
        })}
        {kinds.size > 0 && <button className="btn btn-ghost btn-sm" onClick={() => setKinds(new Set())}>Clear</button>}
      </div>
      {shown.length === 0 ? (
        <EmptyState title="No activity found" message="Try clearing the type filters or the search." />
      ) : (
        <ol className="relative ml-3 space-y-3 border-l-2 border-slate-200 pl-6">
          {shown.map((e) => {
            const Icon = ICON[e.kind] ?? Building2;
            const loan = e.loanId ? refs.loans.get(e.loanId) : undefined;
            return (
              <li key={e.id} className="relative">
                <span className={cn('absolute -left-[37px] top-0.5 flex h-7 w-7 items-center justify-center rounded-full ring-4 ring-white', TONE[e.tone])}><Icon size={14} /></span>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="text-[13px] font-semibold text-slate-800">{e.title}</div>
                  <time className="text-[11px] text-slate-500">{formatDateTime(e.at)}</time>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                  <span className="rounded bg-slate-100 px-1.5 py-px font-semibold text-slate-600">{e.kind}</span>
                  {showBorrower && e.customerId && <Link className="text-navy-700 hover:underline" to={`/documentation/borrowers/${e.customerId}`}>{refs.customerName(e.customerId)}</Link>}
                  {loan && <Link className="text-navy-700 hover:underline" to={`/loan-monitoring/loans/${loan.id}`}>{loan.accountNo}</Link>}
                  {e.amount !== undefined && <b className="text-slate-700">{formatBDT(e.amount)}</b>}
                  {e.actor && <span>by {e.actor}</span>}
                </div>
                {e.detail && <p className="mt-1 text-xs leading-relaxed text-slate-600">{e.detail}</p>}
              </li>
            );
          })}
        </ol>
      )}
      {filtered.length > shown.length && (
        <div className="mt-4 text-center"><button className="btn btn-secondary btn-sm" onClick={() => setLimit(limit + pageSize)}>Show {Math.min(pageSize, filtered.length - shown.length)} more ({filtered.length - shown.length} remaining)</button></div>
      )}
    </div>
  );
}

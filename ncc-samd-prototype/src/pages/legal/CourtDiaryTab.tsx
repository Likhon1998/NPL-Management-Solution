import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, CalendarPlus, CheckCircle2, ChevronLeft, ChevronRight, Gavel, MoreHorizontal, Eye, Undo2, XCircle } from 'lucide-react';
import type { CourtDiaryEntry } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { PopoverMenu } from '../../components/common/PopoverMenu';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Section, SubTabs, useAct, useConfirm } from '../../components/rm/ui';
import { useLegalData } from '../../hooks/useModuleData';
import { DIARY_TYPES, isOpenCase } from '../../services/legalEngine';
import { cancelDiaryEntry, completeDiaryEntry } from '../../services/legalOps';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { addDays, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { cn } from '../../utils/cn';
import { DiaryEntryModal, HearingModal } from './LegalModals';
import type { LegalCase } from '../../types';
import { assignedRmFilter, assignedRmOptions, matchesAssignedRm } from '../../utils/rmFilter';
import { useRefs } from '../../hooks/useData';
import { SearchableSelect } from '../../components/common/SearchableSelect';

type Row = CourtDiaryEntry & { caseNo: string; borrower: string; court: string; lawyerName: string };
const STATUS_STYLE: Record<string, string> = {
  Scheduled: 'bg-sky-100 text-sky-800',
  Completed: 'bg-emerald-100 text-emerald-800',
  Adjourned: 'bg-amber-100 text-amber-800',
  Cancelled: 'bg-slate-100 text-slate-500 line-through',
};
const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
const addMonthsISO = (iso: string, n: number) => {
  const d = new Date(`${iso.slice(0, 7)}-01T00:00:00`);
  d.setMonth(d.getMonth() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
};

export function CourtDiaryTab() {
  const d = useLegalData();
  const refs = useRefs();
  const nav = useNavigate();
  const act = useAct();
  const confirm = useConfirm();
  const stepBack = useStepBack();
  const today = todayISO();
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [month, setMonth] = useState(monthStart(today));
  const [day, setDay] = useState<string>(today);
  const [adding, setAdding] = useState(false);
  const [hearing, setHearing] = useState<{ c: LegalCase; diaryId: string } | null>(null);

  const rows: Row[] = useMemo(() => {
    const caseById = new Map(d.cases.map((c) => [c.id, c]));
    const loanById = new Map(d.loans.map((l) => [l.id, l]));
    const custById = new Map(d.customers.map((c) => [c.id, c]));
    const lawyerById = new Map(d.lawyers.map((l) => [l.id, l.name]));
    return d.diary.map((e) => {
      const c = caseById.get(e.caseId);
      return { ...e, caseNo: c?.caseNo ?? '—', borrower: custById.get(loanById.get(e.loanId)?.customerId ?? '')?.name ?? '—', court: c?.court ?? '', lawyerName: lawyerById.get(e.lawyerId ?? '') ?? c?.lawyer ?? '' };
    });
  }, [d]);
  const byDate = useMemo(() => {
    const m = new Map<string, Row[]>();
    rows.forEach((r) => m.set(r.date, [...(m.get(r.date) ?? []), r]));
    return m;
  }, [rows]);

  const complete = async (e: Row) => {
    const outcome = await confirm({ title: 'Complete diary entry', message: `${e.title} – ${e.caseNo}`, confirmLabel: 'Mark completed', remarks: { label: 'Outcome', required: true } });
    if (outcome === null) return;
    act(() => completeDiaryEntry(e.id, outcome), 'Entry completed');
  };
  const cancel = async (e: Row) => {
    const reason = await confirm({ title: 'Cancel diary entry', message: `${e.title} – ${e.caseNo}`, danger: true, confirmLabel: 'Cancel entry', remarks: { label: 'Reason', required: true } });
    if (reason === null) return;
    act(() => cancelDiaryEntry(e.id, reason), 'Entry cancelled');
  };
  const menu = (e: Row) => {
    const c = d.cases.find((x) => x.id === e.caseId);
    const sched = e.status === 'Scheduled' && !!c && isOpenCase(c);
    return (
      <PopoverMenu
        width={230}
        items={[
          { label: 'Open case', icon: <Eye size={15} />, onClick: () => nav(`/legal/cases/${e.caseId}`) },
          { label: 'Record hearing update', icon: <Gavel size={15} />, hidden: !(sched && e.entryType === 'Hearing' && e.date <= today), onClick: () => c && setHearing({ c, diaryId: e.id }) },
          { label: 'Mark completed', icon: <CheckCircle2 size={15} />, hidden: !(sched && e.entryType !== 'Hearing' && e.date <= today), onClick: () => void complete(e) },
          { label: 'Cancel entry', icon: <XCircle size={15} />, danger: true, hidden: !sched, onClick: () => void cancel(e) },
          { label: 'Step back one stage', icon: <Undo2 size={15} />, hidden: !describeStepBack('diary', e.id), onClick: () => void stepBack('diary', e.id, e.title) },
        ]}
        trigger={({ toggle, ref }) => <button ref={ref} className="btn-icon" aria-label="Diary entry actions" onClick={toggle}><MoreHorizontal size={16} /></button>}
      />
    );
  };

  /* ---- calendar grid ---- */
  const first = new Date(`${month}T00:00:00`);
  const offset = (first.getDay() + 6) % 7; // Monday first
  const gridStart = addDays(month, -offset);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const monthLabel = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const dayRows = (byDate.get(day) ?? []).slice().sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  const monthCount = rows.filter((r) => r.date.startsWith(month.slice(0, 7)) && r.status === 'Scheduled').length;

  const columns: Column<Row>[] = [
    { key: 'date', header: 'Date', accessor: (r) => `${r.date} ${r.time ?? ''}`, render: (r) => <div><div className="font-medium">{formatDate(r.date)}</div>{r.time && <div className="text-[11px] text-slate-500">{r.time}</div>}</div> },
    { key: 'type', header: 'Entry', accessor: (r) => `${r.entryType} ${r.title}`, render: (r) => <div className="max-w-[260px]"><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{r.entryType}</div><div className="text-[13px] font-medium text-slate-800">{r.title}</div></div> },
    { key: 'case', header: 'Case', accessor: (r) => r.caseNo, render: (r) => <button className="font-medium text-navy-700 hover:underline" onClick={() => nav(`/legal/cases/${r.caseId}`)}>{r.caseNo}</button> },
    { key: 'borrower', header: 'Borrower' },
    { key: 'court', header: 'Court', render: (r) => <span className="text-xs">{r.court}</span> },
    { key: 'lawyerName', header: 'Lawyer' },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'outcome', header: 'Outcome / notes', accessor: (r) => r.outcome ?? r.notes, render: (r) => <span className="line-clamp-2 max-w-[260px] text-xs text-slate-600">{r.outcome ?? r.notes ?? '—'}{r.nextDate ? ` · next ${formatDate(r.nextDate)}` : ''}</span> },
  ];
  const filters: FilterDef<Row>[] = [
    { key: 'status', label: 'Status', options: toOptions(['Scheduled', 'Completed', 'Adjourned', 'Cancelled']), accessor: (r) => r.status },
    { key: 'type', label: 'Entry type', options: toOptions(DIARY_TYPES), accessor: (r) => r.entryType },
    { key: 'lawyer', label: 'Lawyer', options: toOptions([...new Set(rows.map((r) => r.lawyerName).filter(Boolean))]), accessor: (r) => r.lawyerName },
    assignedRmFilter(refs.rms.values(), (r) => d.loans.find((l) => l.id === r.loanId)?.rmId),
  ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <SubTabs<'calendar' | 'list'> tabs={[{ key: 'calendar', label: 'Calendar' }, { key: 'list', label: 'List' }]} active={view} onChange={setView} />
        <button className="btn btn-primary btn-sm" onClick={() => setAdding(true)}><CalendarPlus size={14} /> Add diary entry</button>
      </div>
      {view === 'calendar' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="card p-3 xl:col-span-2">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1">
                <button className="btn-icon" aria-label="Previous month" onClick={() => setMonth(addMonthsISO(month, -1))}><ChevronLeft size={16} /></button>
                <h3 className="min-w-[150px] text-center text-sm font-semibold text-navy-900">{monthLabel}</h3>
                <button className="btn-icon" aria-label="Next month" onClick={() => setMonth(addMonthsISO(month, 1))}><ChevronRight size={16} /></button>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500"><CalendarDays size={13} /> {monthCount} scheduled this month <button className="btn btn-ghost btn-sm" onClick={() => { setMonth(monthStart(today)); setDay(today); }}>Today</button></div>
            </div>
            <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 text-xs">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => <div key={w} className="bg-slate-50 py-1.5 text-center text-[10px] font-bold uppercase tracking-wide text-slate-500">{w}</div>)}
              {cells.map((iso) => {
                const items = byDate.get(iso) ?? [];
                const inMonth = iso.slice(0, 7) === month.slice(0, 7);
                const overdue = items.some((x) => x.status === 'Scheduled' && iso < today);
                return (
                  <button key={iso} onClick={() => setDay(iso)} aria-label={`${formatDate(iso)}: ${items.length} entries`} className={cn('flex min-h-[78px] flex-col gap-0.5 bg-white p-1 text-left align-top transition hover:bg-navy-50/60', !inMonth && 'bg-slate-50/70 text-slate-400', day === iso && 'ring-2 ring-inset ring-navy-600')}>
                    <span className={cn('inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold', iso === today ? 'bg-red-600 text-white' : '')}>{Number(iso.slice(8))}</span>
                    {items.slice(0, 2).map((x) => <span key={x.id} className={cn('truncate rounded px-1 py-px text-[10px] font-medium', STATUS_STYLE[x.status])}>{x.entryType === 'Hearing' ? 'Hearing' : x.title}</span>)}
                    {items.length > 2 && <span className="text-[10px] text-slate-500">+{items.length - 2} more</span>}
                    {overdue && <span className="text-[9px] font-bold text-red-600">outcome due</span>}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500">{Object.keys(STATUS_STYLE).map((s) => <span key={s} className="flex items-center gap-1"><span className={cn('inline-block h-2.5 w-2.5 rounded', STATUS_STYLE[s].split(' ')[0])} />{s}</span>)}</div>
          </div>
          <Section title={formatDate(day)} subtitle={`${dayRows.length} entr${dayRows.length === 1 ? 'y' : 'ies'}${day === today ? ' · today' : ''}`}>
            {dayRows.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">Nothing on this day.</p>
            ) : (
              <ul className="space-y-2">
                {dayRows.map((e) => (
                  <li key={e.id} className="rounded-lg border border-slate-200 p-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{e.entryType}{e.time ? ` · ${e.time}` : ''}</div>
                        <div className="text-[13px] font-medium text-slate-800">{e.title}</div>
                        <button className="font-medium text-navy-700 hover:underline" onClick={() => nav(`/legal/cases/${e.caseId}`)}>{e.caseNo}</button>
                        <div className="text-slate-500">{e.borrower} · {e.court}</div>
                        {e.outcome && <div className="mt-1 text-slate-600">{e.outcome}{e.nextDate ? ` · next ${formatDate(e.nextDate)}` : ''}</div>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1"><StatusBadge status={e.status} />{menu(e)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      ) : (
        <DataTable<Row>
          data={rows}
          columns={columns}
          filters={filters}
          actions={menu}
          dateFilter={{ label: 'Date', accessor: (r) => r.date }}
          exportName="court_diary"
          exportModule="Legal Management"
          defaultSort={{ key: 'date', dir: 'desc' }}
          initialFilters={{ status: 'Scheduled' }}
          searchPlaceholder="Search case, borrower, title…"
        />
      )}
      <DiaryEntryModal open={adding} onClose={() => setAdding(false)} />
      {hearing && <HearingModal open caseRec={hearing.c} diaryId={hearing.diaryId} onClose={() => setHearing(null)} />}
    </div>
  );
}

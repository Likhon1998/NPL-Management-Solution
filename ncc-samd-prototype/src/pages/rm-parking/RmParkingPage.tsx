import { useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, ClipboardList, LayoutDashboard, Plus, RotateCcw, Send, Undo2, Wallet } from 'lucide-react';
import type { ParkingEntry, ParkingType } from '../../types';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { Modal } from '../../components/modals/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { useCollection } from '../../hooks/useData';
import { useDataScope, useVisibleLoans } from '../../hooks/useDataScope';
import { useToast } from '../../hooks/useToast';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { isLiveLoan } from '../../services/derived';
import {
  clearParkingEntry,
  createParkingEntry,
  currentParkingMonth,
  monthEndSummary,
  PARKING_TYPES,
  parkingMonthLabel,
  parkingStats,
  postParkingEntries,
  postParkingEntry,
  reverseParkingEntry,
} from '../../services/parkingOps';
import { formatBDT, formatDate, todayISO } from '../../utils/format';
import { loanOptions, rmOptions, toOptions } from '../../utils/options';
import { cn } from '../../utils/cn';

function monthOptions(n = 8): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  const now = new Date(`${todayISO()}T00:00:00`);
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    out.push({ value: ym, label: parkingMonthLabel(ym) });
  }
  return out;
}

export function RmParkingPage() {
  return (
    <ModulePage moduleKey="rm-parking">
      <RmParkingPanel />
    </ModulePage>
  );
}

/** Parking UI — usable as standalone module or as an RM Performance tab. */
export function RmParkingPanel() {
  const toast = useToast();
  const stepBack = useStepBack();
  const scope = useDataScope();
  const loans = useVisibleLoans();
  const rms = useCollection('rms');
  const entriesRaw = useCollection('parking_entries');

  const entries = useMemo(
    () =>
      scope.locked
        ? entriesRaw.filter(
            (e) =>
              (scope.loanIds?.has(e.loanId) ?? false) || (scope.rmIds?.has(e.rmId) ?? false),
          )
        : entriesRaw,
    [entriesRaw, scope],
  );

  const rmById = useMemo(() => new Map(rms.map((r) => [r.id, r])), [rms]);
  const loanById = useMemo(() => new Map(loans.map((l) => [l.id, l])), [loans]);

  const [month, setMonth] = useState(currentParkingMonth());
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [clearId, setClearId] = useState<string | null>(null);
  const [clearNote, setClearNote] = useState('');
  const [reverseId, setReverseId] = useState<string | null>(null);
  const [reverseNote, setReverseNote] = useState('');

  const monthEntries = useMemo(() => entries.filter((e) => e.parkingMonth === month), [entries, month]);
  const draftIds = useMemo(() => monthEntries.filter((e) => e.status === 'Draft').map((e) => e.id), [monthEntries]);
  const stats = useMemo(() => parkingStats(entries, month), [entries, month]);
  const summary = useMemo(() => monthEndSummary(entries, month), [entries, month]);

  const selectedDrafts = [...selected].filter((id) => draftIds.includes(id));
  const allDraftsChecked = draftIds.length > 0 && draftIds.every((id) => selected.has(id));
  const someDraftsChecked = draftIds.some((id) => selected.has(id)) && !allDraftsChecked;

  function toggleAllDrafts() {
    if (allDraftsChecked) setSelected((prev) => {
      const n = new Set(prev);
      draftIds.forEach((id) => n.delete(id));
      return n;
    });
    else setSelected((prev) => {
      const n = new Set(prev);
      draftIds.forEach((id) => n.add(id));
      return n;
    });
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function postSelected() {
    if (!selectedDrafts.length) return toast.warning('Select at least one Draft entry');
    const res = postParkingEntries(selectedDrafts);
    setSelected(new Set());
    if (res.posted) toast.success(`Posted ${res.posted} entr${res.posted === 1 ? 'y' : 'ies'}`);
    if (res.failed.length) toast.error(`${res.failed.length} failed to post`);
  }

  const columns: Column<ParkingEntry>[] = [
    {
      key: '_sel',
      header: '',
      width: '2.5rem',
      sortable: false,
      exportable: false,
      render: (r) =>
        r.status === 'Draft' ? (
          <input
            type="checkbox"
            className="h-3.5 w-3.5 rounded border-slate-300"
            checked={selected.has(r.id)}
            onChange={() => toggleOne(r.id)}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Select ${r.reference}`}
          />
        ) : (
          <span className="inline-block w-3.5" />
        ),
    },
    { key: 'reference', header: 'Ref', accessor: (r) => r.reference },
    {
      key: 'loan',
      header: 'Loan',
      accessor: (r) => loanById.get(r.loanId)?.accountNo ?? r.loanId,
      render: (r) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-navy-800">{loanById.get(r.loanId)?.accountNo ?? r.loanId}</div>
          <div className="truncate text-[11px] text-slate-500">{r.parkingType}</div>
        </div>
      ),
    },
    { key: 'rm', header: 'RM', accessor: (r) => rmById.get(r.rmId)?.name ?? r.rmId },
    { key: 'entryDate', header: 'Date', accessor: (r) => r.entryDate, render: (r) => formatDate(r.entryDate) },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      accessor: (r) => r.amount,
      render: (r) => <span className="font-semibold tabular-nums text-navy-900">{formatBDT(r.amount)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (r) => r.status,
      render: (r) => <StatusBadge status={r.status} />,
    },
  ];

  const filters: FilterDef<ParkingEntry>[] = [
    { key: 'status', label: 'Status', options: toOptions(['Draft', 'Posted', 'Cleared', 'Reversed']), accessor: (r) => r.status },
    { key: 'type', label: 'Type', options: toOptions(PARKING_TYPES), accessor: (r) => r.parkingType },
    {
      key: 'rm',
      label: 'RM',
      options: rms.map((r) => ({ value: r.id, label: r.name })),
      accessor: (r) => r.rmId,
    },
  ];

  const registerPanel = (
    <DataTable
      data={monthEntries}
      columns={columns}
      filters={filters}
      searchPlaceholder="Search ref, remarks…"
      searchText={(r) => `${r.reference} ${r.remarks} ${loanById.get(r.loanId)?.accountNo ?? ''}`}
      exportName="rm-parking-entries"
      exportModule="RM Manual Parking Entry"
      emptyTitle="No parking entries"
      emptyMessage={`Nothing parked for ${parkingMonthLabel(month)} yet.`}
      defaultSort={{ key: 'entryDate', dir: 'desc' }}
      dateFilter={{ label: 'Entry date', accessor: (r) => r.entryDate }}
      rowClassName={(r) => (selected.has(r.id) ? 'bg-navy-50/40' : undefined)}
      toolbar={
        <div className="flex flex-wrap items-center gap-2">
          <label className={cn('inline-flex items-center gap-1.5 text-xs text-slate-600', !draftIds.length && 'opacity-50')}>
            <input
              type="checkbox"
              className="h-3.5 w-3.5 rounded border-slate-300"
              checked={allDraftsChecked}
              ref={(el) => {
                if (el) el.indeterminate = someDraftsChecked;
              }}
              disabled={!draftIds.length}
              onChange={toggleAllDrafts}
            />
            Select all drafts
          </label>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!selectedDrafts.length}
            onClick={postSelected}
          >
            <Send size={14} /> Post selected ({selectedDrafts.length})
          </button>
        </div>
      }
      actions={(r) => (
        <div className="flex flex-wrap gap-1">
          {r.status === 'Draft' && (
            <button
              type="button"
              className="btn btn-ghost px-2 py-1 text-[11px]"
              title="Post"
              onClick={() => {
                try {
                  postParkingEntry(r.id);
                  setSelected((prev) => {
                    const n = new Set(prev);
                    n.delete(r.id);
                    return n;
                  });
                  toast.success('Posted', r.reference);
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : 'Could not post');
                }
              }}
            >
              <Send size={13} />
            </button>
          )}
          {r.status === 'Posted' && (
            <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" title="Clear" onClick={() => { setClearId(r.id); setClearNote(''); }}>
              <CheckCircle2 size={13} />
            </button>
          )}
          {describeStepBack('parking', r.id) && (
            <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" title="Step back one stage" onClick={() => void stepBack('parking', r.id, r.reference)}>
              <Undo2 size={13} />
            </button>
          )}
          {(r.status === 'Draft' || r.status === 'Posted') && (
            <button type="button" className="btn btn-ghost px-2 py-1 text-[11px]" title="Reverse" onClick={() => { setReverseId(r.id); setReverseNote(''); }}>
              <RotateCcw size={13} />
            </button>
          )}
        </div>
      )}
    />
  );

  const summaryPanel = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Period</div>
          <div className="mt-1 text-lg font-bold text-navy-900">{summary.label}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Entries</div>
          <div className="mt-1 text-lg font-bold text-navy-900">{summary.totalCount}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Parked amount</div>
          <div className="mt-1 text-lg font-bold text-navy-900">{formatBDT(summary.totalAmount)}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard title="By Recovery Manager">
          {summary.byRm.length === 0 ? (
            <p className="text-xs text-slate-500">No entries this month.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] uppercase text-slate-500">
                  <th className="py-1.5">RM</th>
                  <th className="py-1.5 text-right">Count</th>
                  <th className="py-1.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.byRm.map((row) => (
                  <tr key={row.rmId}>
                    <td className="py-1.5 font-medium text-slate-800">{rmById.get(row.rmId)?.name ?? row.rmId}</td>
                    <td className="py-1.5 text-right tabular-nums">{row.count}</td>
                    <td className="py-1.5 text-right tabular-nums font-semibold">{formatBDT(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionCard>
        <SectionCard title="By parking type">
          {summary.byType.length === 0 ? (
            <p className="text-xs text-slate-500">No entries this month.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] uppercase text-slate-500">
                  <th className="py-1.5">Type</th>
                  <th className="py-1.5 text-right">Count</th>
                  <th className="py-1.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.byType.map((row) => (
                  <tr key={row.type}>
                    <td className="py-1.5 font-medium text-slate-800">{row.type}</td>
                    <td className="py-1.5 text-right tabular-nums">{row.count}</td>
                    <td className="py-1.5 text-right tabular-nums font-semibold">{formatBDT(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionCard>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
          Parking month
          <span className="min-w-[11rem]">
            <SearchableSelect
              value={month}
              onChange={(v) => {
                setMonth(v);
                setSelected(new Set());
              }}
              options={monthOptions()}
              allowEmpty={false}
              size="sm"
            />
          </span>
        </label>
        <button type="button" className="btn btn-primary btn-sm ml-auto" onClick={() => setCreateOpen(true)}>
          <Plus size={14} /> New parking entry
        </button>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Open parked" value={formatBDT(stats.openAmount)} hint={`${stats.draftCount + stats.postedCount} draft/posted`} icon={Wallet} accent="navy" />
        <StatCard label="Draft" value={stats.draftCount} hint={formatBDT(stats.draftAmount)} icon={ClipboardList} accent="amber" />
        <StatCard label="Posted" value={stats.postedCount} hint={formatBDT(stats.postedAmount)} icon={Send} accent="sky" />
        <StatCard label="Cleared" value={stats.clearedCount} hint={formatBDT(stats.clearedAmount)} icon={CheckCircle2} accent="emerald" />
      </div>

      <TabbedPanels
        tabs={[
          { key: 'register', label: 'Parking register', icon: ClipboardList, count: monthEntries.length },
          { key: 'summary', label: 'Month-end summary', icon: LayoutDashboard },
        ]}
        panels={{
          register: registerPanel,
          summary: summaryPanel,
        }}
      />

      <FormModal
        open={createOpen}
        title="New parking entry"
        subtitle={`Saved as Draft · ${parkingMonthLabel(month)} — select & post from the register`}
        size="md"
        submitLabel="Save as draft"
        fields={[
          { name: 'loanId', label: 'Loan account', type: 'select', required: true, options: () => loanOptions((l) => isLiveLoan(l) || l.status === 'Written Off'), span: 2 },
          { name: 'parkingType', label: 'Parking type', type: 'select', required: true, options: toOptions(PARKING_TYPES) },
          { name: 'amount', label: 'Amount', type: 'number', required: true, min: 1, prefix: '৳', format: 'currency' },
          { name: 'entryDate', label: 'Entry date', type: 'date', required: true },
          { name: 'rmId', label: 'RM', type: 'select', options: rmOptions, hint: 'Defaults to assigned RM' },
          { name: 'reference', label: 'Reference', type: 'text', placeholder: 'Auto if blank' },
          { name: 'remarks', label: 'Remarks', type: 'textarea', required: true, span: 2 },
        ]}
        defaultValues={{
          parkingType: 'Recovery Parking' as ParkingType,
          entryDate: todayISO(),
          amount: '',
        }}
        onClose={() => setCreateOpen(false)}
        onSubmit={(v) => {
          try {
            const row = createParkingEntry({
              loanId: String(v.loanId),
              parkingMonth: month,
              entryDate: String(v.entryDate),
              amount: Number(v.amount),
              parkingType: v.parkingType as ParkingType,
              reference: v.reference ? String(v.reference) : undefined,
              remarks: String(v.remarks),
              rmId: v.rmId ? String(v.rmId) : undefined,
              postNow: false,
            });
            toast.success('Saved as draft', row.reference);
            setCreateOpen(false);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Could not save');
          }
        }}
      />

      <Modal open={!!clearId} onClose={() => setClearId(null)} title="Clear parking entry" size="sm">
        <div className="space-y-3 text-sm">
          <p className="text-xs text-slate-600">Mark as cleared when official / CBS posting is confirmed.</p>
          <textarea className="input" rows={2} value={clearNote} onChange={(e) => setClearNote(e.target.value)} placeholder="Clear remarks (optional)" />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setClearId(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                try {
                  if (!clearId) return;
                  clearParkingEntry(clearId, clearNote);
                  toast.success('Cleared');
                  setClearId(null);
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : 'Could not clear');
                }
              }}
            >
              Confirm clear
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={!!reverseId} onClose={() => setReverseId(null)} title="Reverse parking entry" size="sm">
        <div className="space-y-3 text-sm">
          <p className="text-xs text-slate-600">Reversal remarks are required.</p>
          <textarea className="input" rows={2} value={reverseNote} onChange={(e) => setReverseNote(e.target.value)} placeholder="Reason for reversal" />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setReverseId(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                try {
                  if (!reverseId) return;
                  reverseParkingEntry(reverseId, reverseNote);
                  toast.success('Reversed');
                  setReverseId(null);
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : 'Could not reverse');
                }
              }}
            >
              Confirm reverse
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function SectionCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="mb-3 text-sm font-semibold text-navy-900">{title}</h3>
      {children}
    </div>
  );
}

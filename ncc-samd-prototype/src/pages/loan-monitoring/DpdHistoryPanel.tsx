import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatusBadge } from '../../components/common/StatusBadge';
import { LineChartCard } from '../../components/charts/Charts';
import { useCollection, useRefs } from '../../hooks/useData';
import { useDataScope, useVisibleLoans } from '../../hooks/useDataScope';
import { filterByLoanId } from '../../services/dataScope';
import { ageingBucket } from '../../utils/classification';
import { formatBDT, formatDate, monthKey } from '../../utils/format';
import { overdueMonthMap, overdueMonthRowClass } from '../../utils/overdueMonths';
import { OverdueMonthMark, OverdueMonthStrip } from '../../components/common/OverdueMonthStrip';
import { cn } from '../../utils/cn';
import { assignedRmOptions, matchesAssignedRm } from '../../utils/rmFilter';

/**
 * DPD history of one loan: current DPD & bucket, DPD curve, classification movement and every snapshot.
 * `fixed` hides the account selector (used inside the loan details page).
 */
export function DpdHistoryPanel({ initialLoanId, fixed }: { initialLoanId: string; fixed?: boolean }) {
  const dataScope = useDataScope();
  const loans = useVisibleLoans();
  const history = filterByLoanId(useCollection('dpd_history'), dataScope);
  const refs = useRefs();
  const [loanId, setLoanId] = useState(initialLoanId);
  const [rmFilter, setRmFilter] = useState('');
  const loan = loans.find((l) => l.id === loanId) ?? (dataScope.locked ? undefined : refs.loans.get(loanId));

  const snaps = useMemo(
    () => history.filter((h) => h.loanId === loanId).sort((a, b) => (a.snapshotDate < b.snapshotDate ? -1 : a.snapshotDate > b.snapshotDate ? 1 : a.id < b.id ? -1 : 1)),
    [history, loanId],
  );
  const chart = snaps.map((s) => ({ label: formatDate(s.snapshotDate), dpd: s.dpd }));
  const moves = snaps.reduce<{ date: string; from: string; to: string; dpd: number; source: string }[]>((acc, s, i) => {
    if (i > 0 && snaps[i - 1].classification !== s.classification) acc.push({ date: s.snapshotDate, from: snaps[i - 1].classification, to: s.classification, dpd: s.dpd, source: s.source });
    return acc;
  }, []);
  const options = useMemo(() => [...loans].filter((l) => matchesAssignedRm(l.rmId, rmFilter)).sort((a, b) => b.dpd - a.dpd), [loans, rmFilter]);
  const overdueMonths = useMemo(() => (loan ? overdueMonthMap(loan, snaps) : new Map()), [loan, snaps]);

  return (
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="section-title">Historical DPD – account view</h3>
          <p className="text-[11px] text-slate-500">Snapshots are taken at every month-end, on daily sync, payment, reclassification, manual edit and CBS import.</p>
        </div>
        {!fixed && (
          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              aria-label="RM"
              size="sm"
              className="w-auto max-w-[200px]"
              value={rmFilter}
              onChange={setRmFilter}
              options={assignedRmOptions(refs.rms.values())}
              placeholder="RM: All"
            />
            <SearchableSelect
              aria-label="Select loan account"
              size="sm"
              className="w-auto max-w-[360px]"
              allowEmpty={false}
              value={loanId}
              onChange={setLoanId}
              options={options.map((l) => ({
                value: l.id,
                label: `${l.accountNo} – ${refs.customerName(l.customerId)} · ${refs.rmName(l.rmId)} (${l.dpd} DPD)`,
              }))}
              placeholder="Select loan…"
              searchThreshold={0}
            />
          </div>
        )}
      </div>

      {!loan ? (
        <p className="py-6 text-center text-xs text-slate-400">Select a loan account.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Current DPD', `${loan.dpd} days`],
              ['DPD bucket', `${ageingBucket(loan.dpd)} days`],
              ['Peak DPD (12 m)', `${loan.peakDpd} days`],
            ].map(([l, v]) => (
              <div key={l} className="rounded-lg bg-slate-50 p-2.5"><div className="text-[11px] text-slate-500">{l}</div><div className="text-base font-semibold text-navy-900">{v}</div></div>
            ))}
            <div className="rounded-lg bg-slate-50 p-2.5"><div className="text-[11px] text-slate-500">Classification now / worst (12 m)</div><div className="mt-0.5 flex items-center gap-1"><StatusBadge status={loan.classification} /><ArrowRight size={11} className="text-slate-300" /><StatusBadge status={loan.historicalClassification} /></div></div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <LineChartCard title={`DPD over time – ${loan.accountNo}`} subtitle={`${snaps.length} snapshot(s)`} data={chart} xKey="label" height={220} area series={[{ key: 'dpd', label: 'DPD', color: '#173a74' }]} />
            <div>
              <h4 className="section-title mb-2">Classification movement</h4>
              {moves.length === 0 ? <p className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">No classification change recorded in the snapshot history.</p> : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {[...moves].reverse().map((m) => (
                    <li key={m.date + m.to} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <span className="inline-flex items-center gap-1.5"><StatusBadge status={m.from} /><ArrowRight size={12} className="text-slate-400" /><StatusBadge status={m.to} /></span>
                      <span className="text-right text-slate-500">{formatDate(m.date)} · {m.dpd} DPD<div className="text-[10px] text-slate-400">{m.source}</div></span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {!fixed && (
            <div className="mt-4">
              <OverdueMonthStrip months={overdueMonths} since={loan.dpd > 0 ? loan.oldestUnpaidDueDate : undefined} />
            </div>
          )}

          <h4 className="section-title mb-2 mt-4">Snapshot history</h4>
          <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-max border-collapse">
              <thead className="sticky top-0 bg-slate-50"><tr><th className="th">Date</th><th className="th text-right">DPD</th><th className="th">Bucket</th><th className="th">Classification</th><th className="th text-right">Outstanding</th><th className="th text-right">Overdue</th><th className="th">Source</th></tr></thead>
              <tbody>
                {[...snaps].reverse().map((s) => (
                  <tr key={s.id} className={cn(overdueMonthRowClass(overdueMonths.get(monthKey(s.snapshotDate))))} data-overdue-month={overdueMonths.get(monthKey(s.snapshotDate)) ?? 'none'}>
                    <td className="td"><OverdueMonthMark state={overdueMonths.get(monthKey(s.snapshotDate))} dateLabel={formatDate(s.snapshotDate)} /></td>
                    <td className="td text-right tabular-nums">{s.dpd}</td>
                    <td className="td">{ageingBucket(s.dpd)}</td>
                    <td className="td"><StatusBadge status={s.classification} /></td>
                    <td className="td text-right tabular-nums">{formatBDT(s.outstanding)}</td>
                    <td className="td text-right tabular-nums">{formatBDT(s.overdue)}</td>
                    <td className="td text-slate-500">{s.source}</td>
                  </tr>
                ))}
                {snaps.length === 0 && <tr><td className="td text-center text-slate-400" colSpan={7}>No snapshots yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

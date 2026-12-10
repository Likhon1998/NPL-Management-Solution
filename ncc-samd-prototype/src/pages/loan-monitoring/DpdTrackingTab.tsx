import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Gauge, ShieldAlert, TrendingDown, TrendingUp } from 'lucide-react';
import type { Loan, LoanClassification } from '../../types';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BarChartCard, LineChartCard, currencyFmt } from '../../components/charts/Charts';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { useCollection, useRefs } from '../../hooks/useData';
import { useDataScope, useVisibleLoans } from '../../hooks/useDataScope';
import { filterByLoanId } from '../../services/dataScope';
import { AGEING_BUCKETS, ageingBucket, CLASSIFICATION_COLORS, CLASSIFICATIONS } from '../../utils/classification';
import { addDays, addMonths, formatBDT, formatDate, monthLabel, todayISO } from '../../utils/format';
import { buildSnapIndex, snapshotAsOf } from '../../services/monitoring';
import { isLiveLoan } from '../../services/derived';
import { loanDetailsPath } from '../../components/monitoring/links';
import { assignedRmFilter } from '../../utils/rmFilter';
import { DpdHistoryPanel } from './DpdHistoryPanel';

interface Move {
  id: string;
  loan: Loan;
  from: LoanClassification;
  to: LoanClassification;
  dpdFrom: number;
  dpdTo: number;
  direction: 'Downgrade' | 'Upgrade';
  changedOn: string;
}

const idx = (c: LoanClassification) => CLASSIFICATIONS.indexOf(c);
const WINDOWS = [{ d: 30, l: 'Last 30 days' }, { d: 90, l: 'Last 90 days' }, { d: 180, l: 'Last 6 months' }, { d: 365, l: 'Last 12 months' }];

/** Historical DPD tracking: portfolio ageing over time, classification migration and per-loan DPD history. */
export function DpdTrackingTab() {
  const dataScope = useDataScope();
  const loans = useVisibleLoans();
  const history = filterByLoanId(useCollection('dpd_history'), dataScope);
  const refs = useRefs();
  const [params] = useSearchParams();
  const [win, setWin] = useState(90);
  const today = todayISO();
  const snaps = useMemo(() => buildSnapIndex(history), [history]);
  const live = useMemo(() => loans.filter(isLiveLoan), [loans]);

  /* ---- portfolio: accounts per classification at every month-end ---- */
  const monthly = useMemo(() => {
    const first = `${today.slice(0, 8)}01`;
    return Array.from({ length: 12 }, (_, i) => {
      const monthStart = addMonths(first, i - 11);
      const end = i === 11 ? today : addDays(addMonths(monthStart, 1), -1);
      const row: Record<string, number | string> = { month: monthLabel(monthStart.slice(0, 7)) };
      CLASSIFICATIONS.forEach((c) => (row[c] = 0));
      let dpdSum = 0;
      let n = 0;
      loans.forEach((l) => {
        const s = i === 11 && isLiveLoan(l) ? { classification: l.classification, dpd: l.dpd, outstanding: l.outstanding } : snapshotAsOf(snaps.get(l.id), end);
        if (!s || s.outstanding <= 0) return;
        row[s.classification] = (row[s.classification] as number) + 1;
        dpdSum += s.dpd;
        n += 1;
      });
      row.avgDpd = n ? Math.round(dpdSum / n) : 0;
      return row;
    });
  }, [loans, snaps, today]);

  /* ---- migration over the selected window ---- */
  const { moves, matrix } = useMemo(() => {
    const from = addDays(today, -win);
    const moves: Move[] = [];
    const matrix = CLASSIFICATIONS.map(() => CLASSIFICATIONS.map(() => 0));
    live.forEach((l) => {
      const list = snaps.get(l.id);
      const then = snapshotAsOf(list, from);
      if (!then || then.outstanding <= 0) return;
      matrix[idx(then.classification)][idx(l.classification)] += 1;
      if (then.classification === l.classification) return;
      const changedOn = (list ?? []).filter((s) => s.snapshotDate > from).find((s) => s.classification === l.classification)?.snapshotDate ?? today;
      moves.push({ id: l.id, loan: l, from: then.classification, to: l.classification, dpdFrom: then.dpd, dpdTo: l.dpd, direction: idx(l.classification) > idx(then.classification) ? 'Downgrade' : 'Upgrade', changedOn });
    });
    return { moves, matrix };
  }, [live, snaps, win, today]);

  const down = moves.filter((m) => m.direction === 'Downgrade').length;
  const up = moves.length - down;
  const over30 = live.filter((l) => l.dpd >= 30).length;
  const over90 = live.filter((l) => l.dpd >= 90).length;
  const avgDpd = live.length ? Math.round(live.reduce((s, l) => s + l.dpd, 0) / live.length) : 0;
  const buckets = AGEING_BUCKETS.map((b) => {
    const mine = live.filter((l) => ageingBucket(l.dpd) === b);
    return { bucket: b, count: mine.length, outstanding: mine.reduce((s, l) => s + l.outstanding, 0) };
  });

  const columns: Column<Move>[] = [
    { key: 'account', header: 'Account', width: '8.5rem', accessor: (m) => m.loan.accountNo, render: (m) => <Link to={loanDetailsPath(m.id, 'overview')} className="block truncate font-semibold text-navy-700 hover:underline">{m.loan.accountNo}</Link> },
    { key: 'borrower', header: 'Borrower', width: '10rem', accessor: (m) => refs.customerName(m.loan.customerId), render: (m) => <span className="line-clamp-2 font-medium text-slate-800">{refs.customerName(m.loan.customerId)}</span> },
    { key: 'branch', header: 'Branch', width: '7.5rem', accessor: (m) => refs.branchName(m.loan.branchId), render: (m) => <span className="line-clamp-2 text-[11px]">{refs.branchName(m.loan.branchId)}</span> },
    { key: 'movement', header: 'Classification movement', width: '12rem', accessor: (m) => `${m.from} ${m.to}`, render: (m) => <span className="inline-flex items-center gap-1.5"><StatusBadge status={m.from} /><ArrowRight size={12} className="text-slate-400" /><StatusBadge status={m.to} /></span> },
    { key: 'direction', header: 'Direction', width: '6.5rem', accessor: (m) => m.direction, render: (m) => <span className={`inline-flex items-center gap-1 text-xs font-semibold ${m.direction === 'Downgrade' ? 'text-red-600' : 'text-emerald-600'}`}>{m.direction === 'Downgrade' ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} />}{m.direction}</span> },
    { key: 'dpd', header: 'DPD then → now', width: '5.5rem', align: 'right', accessor: (m) => m.dpdTo, render: (m) => `${m.dpdFrom} → ${m.dpdTo}` },
    { key: 'out', header: 'Outstanding', width: '7.5rem', align: 'right', accessor: (m) => m.loan.outstanding, render: (m) => formatBDT(m.loan.outstanding) },
    { key: 'on', header: 'Changed on', width: '7rem', align: 'right', accessor: (m) => m.changedOn, render: (m) => formatDate(m.changedOn) },
  ];

  const defaultLoan = params.get('loan') ?? [...live].sort((a, b) => b.dpd - a.dpd)[0]?.id ?? '';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Average DPD (live accounts)" value={`${avgDpd} days`} hint={`${live.length} live accounts`} icon={Gauge} accent="navy" />
        <StatCard label="Accounts at 30+ DPD" value={over30} hint={`${over90} at 90+ DPD`} icon={ShieldAlert} accent="amber" />
        <StatCard label={`Downgrades · ${WINDOWS.find((w) => w.d === win)?.l.toLowerCase()}`} value={down} hint="Moved to a worse class" icon={TrendingDown} accent="red" />
        <StatCard label={`Upgrades · ${WINDOWS.find((w) => w.d === win)?.l.toLowerCase()}`} value={up} hint="Moved to a better class" icon={TrendingUp} accent="emerald" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <BarChartCard title="Classification history" subtitle="Live accounts by classification at each month-end (DPD snapshots)" data={monthly} xKey="month" stacked series={CLASSIFICATIONS.map((c) => ({ key: c, label: c, color: CLASSIFICATION_COLORS[c] }))} />
        </div>
        <BarChartCard title="Current DPD buckets" subtitle="Outstanding by days past due" data={buckets} xKey="bucket" valueFormatter={currencyFmt} series={[{ key: 'outstanding', label: 'Outstanding', color: '#173a74' }]} />
      </div>

      <LineChartCard title="Average DPD trend" subtitle="Portfolio average days past due at each month-end" data={monthly} xKey="month" area height={200} series={[{ key: 'avgDpd', label: 'Average DPD', color: '#f59e0b' }]} />

      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="section-title">Classification migration matrix</h3>
            <p className="text-[11px] text-slate-500">Rows: class at the start of the window · columns: class today · live accounts only</p>
          </div>
          <select aria-label="Window" className="input w-auto py-1.5 text-xs" value={win} onChange={(e) => setWin(Number(e.target.value))}>
            {WINDOWS.map((w) => <option key={w.d} value={w.d}>{w.l}</option>)}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-max text-center text-xs">
            <thead>
              <tr><th className="th text-left">From ↓ / To →</th>{CLASSIFICATIONS.map((c) => <th key={c} className="th text-center">{c}</th>)}</tr>
            </thead>
            <tbody>
              {CLASSIFICATIONS.map((from, i) => (
                <tr key={from}>
                  <td className="td text-left"><StatusBadge status={from} /></td>
                  {CLASSIFICATIONS.map((to, j) => {
                    const v = matrix[i][j];
                    const tone = v === 0 ? 'text-slate-300' : i === j ? 'bg-slate-50 font-semibold text-slate-700' : j > i ? 'bg-red-50 font-semibold text-red-700' : 'bg-emerald-50 font-semibold text-emerald-700';
                    return <td key={to} className={`td tabular-nums ${tone}`}>{v}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="section-title mb-2">Accounts that changed classification ({moves.length})</h3>
        <DataTable<Move> data={moves} columns={columns} exportName="classification_movement" exportModule="Loan Monitoring" searchPlaceholder="Search account or borrower…" pageSize={10} defaultSort={{ key: 'on', dir: 'desc' }} emptyTitle="No classification changes in this window" filters={[{ key: 'dir', label: 'Direction', options: [{ value: 'Downgrade', label: 'Downgrade' }, { value: 'Upgrade', label: 'Upgrade' }], accessor: (m) => m.direction }]} />
      </div>

      <DpdHistoryPanel key={defaultLoan} initialLoanId={defaultLoan} />
    </div>
  );
}

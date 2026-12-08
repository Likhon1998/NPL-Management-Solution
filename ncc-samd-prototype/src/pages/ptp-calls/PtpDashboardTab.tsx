import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlarmClock, Banknote, CalendarClock, CheckCircle2, Handshake, Hourglass, Percent, ThumbsUp, TriangleAlert } from 'lucide-react';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BarChartCard, DonutChartCard, LineChartCard, currencyFmt } from '../../components/charts/Charts';
import { Banner, KpiGrid, LoanCell, MiniTable, RmFilterBar, Section, useRmData } from '../../components/rm/ui';
import { useRefs } from '../../hooks/useData';
import { computePtpAnalytics, EMPTY_RM_FILTERS, isOpenPtp, type RmFilters } from '../../services/rmEngine';
import type { Ptp } from '../../types';
import { addDays, formatBDT, formatBDTCompact, formatDate, formatNumber, formatPercent, todayISO } from '../../utils/format';

export function PtpDashboardTab() {
  const data = useRmData();
  const refs = useRefs();
  const nav = useNavigate();
  const today = todayISO();
  const [f, setF] = useState<RmFilters>({ ...EMPTY_RM_FILTERS });
  const a = useMemo(() => computePtpAnalytics(data, f, today), [data, f, today]);
  const k = a.kpi;
  const ids = useMemo(() => new Set(data.rms.filter((r) => (!f.rmId || r.id === f.rmId) && (!f.regionId || r.regionId === f.regionId) && (!f.branchId || r.branchId === f.branchId) && (!f.supervisorId || r.supervisorId === f.supervisorId)).map((r) => r.id)), [data.rms, f]);
  const open = data.ptps.filter((p) => ids.has(p.rmId) && isOpenPtp(p));
  const dueToday = open.filter((p) => p.promisedDate === today);
  const overdue = open.filter((p) => p.promisedDate < today).sort((x, y) => (x.promisedDate < y.promisedDate ? -1 : 1));
  const upcoming = open.filter((p) => p.promisedDate > today && p.promisedDate <= addDays(today, 7)).sort((x, y) => (x.promisedDate < y.promisedDate ? -1 : 1));
  const callsToday = data.schedules.filter((s) => s.status === 'Scheduled' && ids.has(s.rmId) && s.scheduledFor.slice(0, 10) <= today).length;

  const cols = (flag: string) => [
    { header: 'Loan / borrower', cell: (p: Ptp) => <LoanCell loanId={p.loanId} /> },
    { header: 'Promised', right: true, cell: (p: Ptp) => formatBDT(p.promisedAmount - p.paidAmount) },
    { header: flag, cell: (p: Ptp) => <span className={p.promisedDate < today ? 'font-medium text-red-600' : ''}>{formatDate(p.promisedDate)}</span> },
    { header: 'Confidence', cell: (p: Ptp) => (p.confidence ? <StatusBadge status={p.confidence} /> : '—') },
    { header: 'RM', cell: (p: Ptp) => refs.rmName(p.rmId) },
  ];
  const list = (rows: Ptp[], label: string, filter: string, empty: string) => (
    <Section title={`${label} (${rows.length})`} action={<button className="btn btn-ghost btn-sm" onClick={() => nav(`/ptp-calls?tab=list&filter=${filter}${f.rmId ? `&rm=${f.rmId}` : ''}`)}>View all</button>}>
      <MiniTable rows={rows.slice(0, 5)} cols={cols(label === 'Overdue promises' ? 'Was due' : 'Due')} empty={empty} />
      {rows.length > 5 && <div className="pt-2 text-center text-[11px] text-slate-500">+ {rows.length - 5} more</div>}
    </Section>
  );

  return (
    <div>
      <RmFilterBar value={f} onChange={setF} windowLabel={`Ratios for promises created ${formatDate(a.window.from)} – ${formatDate(a.window.to)}`} />
      <KpiGrid>
        <StatCard label="Open promises" value={formatNumber(k.open)} hint={`${formatBDTCompact(k.openAmount)} still expected`} icon={Hourglass} accent="sky" onClick={() => nav('/ptp-calls?tab=list&filter=pending')} />
        <StatCard label="Due today" value={formatNumber(k.dueToday)} hint={`${callsToday} call(s) to make`} icon={CalendarClock} accent="amber" onClick={() => nav('/ptp-calls?tab=list&filter=due')} />
        <StatCard label="Overdue promises" value={formatNumber(k.overdue)} hint="past date, not closed" icon={AlarmClock} accent={k.overdue ? 'red' : 'emerald'} onClick={() => nav('/ptp-calls?tab=list&filter=overdue')} />
        <StatCard label="Promises obtained" value={formatNumber(k.total)} hint={`${formatBDTCompact(k.promised)} promised (closed)`} icon={Handshake} accent="violet" />
        <StatCard label="PTP kept ratio" value={formatPercent(k.keptRatio, 1)} hint={`${k.kept} kept · ${k.broken} broken`} icon={ThumbsUp} accent="emerald" />
        <StatCard label="PTP conversion" value={formatPercent(k.conversion, 1)} hint="kept ÷ all promises obtained" icon={CheckCircle2} accent="navy" />
        <StatCard label="Cash realised" value={formatBDTCompact(k.paid)} hint={`${formatPercent(k.realization, 0)} of promised amount`} icon={Banknote} accent="emerald" />
        <StatCard label="Kept – no payment posted" value={formatNumber(k.paymentNotPosted)} hint="marked kept without a recorded payment" icon={TriangleAlert} accent={k.paymentNotPosted ? 'amber' : 'emerald'} />
      </KpiGrid>
      {k.paymentNotPosted > 0 && (
        <Banner tone="warning" className="mb-4" title="Kept promises without a recorded payment">
          {k.paymentNotPosted} promise(s) are marked “Kept” but no payment was recorded, so their loan balances are unchanged. “Cash realised” counts only payments explicitly recorded.
        </Banner>
      )}
      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <BarChartCard title="Promises obtained, kept and broken" subtitle="Last 6 months by creation month" data={a.monthly as unknown as Record<string, unknown>[]} xKey="month" series={[{ key: 'obtained', label: 'Obtained', color: '#38bdf8' }, { key: 'kept', label: 'Kept', color: '#10b981' }, { key: 'broken', label: 'Broken', color: '#ef4444' }]} />
        </div>
        <DonutChartCard title="Promise status" subtitle="Promises obtained in the period" data={a.status.filter((s) => s.value > 0)} />
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <LineChartCard title="Kept ratio & conversion trend" subtitle="Percent, by month" data={a.monthly as unknown as Record<string, unknown>[]} xKey="month" series={[{ key: 'keptRatio', label: 'Kept ratio %', color: '#10b981' }, { key: 'conversion', label: 'Conversion %', color: '#173a74' }]} valueFormatter={(v) => `${v}%`} />
        <BarChartCard title="Cash realised by confidence level" subtitle="Promised vs paid on closed promises" data={a.byConfidence as unknown as Record<string, unknown>[]} xKey="name" series={[{ key: 'promised', label: 'Promised', color: '#cbd5e1' }, { key: 'paid', label: 'Paid', color: '#10b981' }]} valueFormatter={currencyFmt} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {list(dueToday, 'Due today', 'due', 'Nothing falls due today.')}
        {list(overdue, 'Overdue promises', 'overdue', 'No overdue promises.')}
        {list(upcoming, 'Upcoming (7 days)', 'upcoming', 'Nothing due in the next 7 days.')}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-secondary" onClick={() => nav('/ptp-calls?tab=analytics')}><Percent size={14} /> Full analytics</button>
        <button className="btn btn-primary" onClick={() => nav('/ptp-calls?tab=new')}><Handshake size={14} /> Record new PTP</button>
      </div>
    </div>
  );
}

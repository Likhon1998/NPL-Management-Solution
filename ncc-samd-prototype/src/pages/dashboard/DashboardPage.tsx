import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Banknote, Briefcase, Gavel, Landmark, ShieldAlert, Trash2, TrendingDown, Wallet } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { StatCard } from '../../components/common/StatCard';
import { Banner } from '../../components/rm/ui';
import { BarChartCard, DonutChartCard, LineChartCard, currencyFmt } from '../../components/charts/Charts';
import { PortfolioFilterBar } from '../../components/monitoring/PortfolioFilterBar';
import { HearingsTable, PriorityTable, PtpTable, RmActivityTable, SystemActivityTable, TopOverdueTable } from '../../components/monitoring/MonitoringTables';
import { loanListLink } from '../../components/monitoring/links';
import { useDashboard } from '../../hooks/useDashboard';
import { useAuth } from '../../hooks/useAuth';
import { EMPTY_FILTERS, hasAnyFilter, type PortfolioFilters } from '../../services/monitoring';
import { formatBDT, formatBDTCompact, formatDate, formatNumber, todayISO } from '../../utils/format';

export function DashboardPage() {
  const [filters, setFilters] = useState<PortfolioFilters>({ ...EMPTY_FILTERS });
  const d = useDashboard(filters);
  const navigate = useNavigate();
  const { user } = useAuth();
  const k = d.kpi;
  const firstName = (user?.name ?? '').split(' ').find((p) => !/^(dr|mr|mrs|ms|md|engr)\.?$/i.test(p)) ?? '';
  const achievement = d.monthly.reduce((s, m) => s + m.target, 0);
  const recoveredInWindow = d.monthly.reduce((s, m) => s + m.recovered, 0);
  const pct = achievement ? Math.round((recoveredInWindow / achievement) * 100) : 0;
  const historical = !!filters.to && filters.to < todayISO();

  return (
    <div>
      <PageHeader title="Head Office Dashboard" badge="Recovery" description={`Welcome back, ${firstName}. Every figure below is calculated live from LocalStorage and responds to the filters.`} />

      <PortfolioFilterBar value={filters} onChange={setFilters} extended />

      <Banner tone="info" className="mb-3" dismissKey="dashboard-scope-note">
        Portfolio balances (accounts, outstanding, overdue, NPL, SMA) are shown <b>as of {historical ? formatDate(d.asOf) : 'today'}</b>{historical ? ' (read from DPD history snapshots)' : ''}; recoveries, write-offs and activities are totalled <b>{filters.from || filters.to ? `for ${filters.from ? formatDate(filters.from) : 'the start'} – ${filters.to ? formatDate(filters.to) : 'today'}` : 'across all time (charts: last 12 months)'}</b>.
        {hasAnyFilter(filters) ? ' Filters are active.' : ''}
      </Banner>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total loan accounts" value={formatNumber(k.accounts)} hint={`Avg ${k.avgDpd} DPD`} icon={Landmark} accent="navy" onClick={() => navigate(loanListLink(filters))} />
        <StatCard label="Total outstanding" value={formatBDTCompact(k.outstanding)} hint={`Claim ${formatBDTCompact(k.totalClaim)}`} icon={Wallet} accent="sky" onClick={() => navigate(loanListLink(filters))} />
        <StatCard label="Total overdue" value={formatBDTCompact(k.overdue)} hint={k.outstanding ? `${((k.overdue / k.outstanding) * 100).toFixed(1)}% of outstanding` : '—'} icon={AlertTriangle} accent="amber" onClick={() => navigate(loanListLink(filters, 'overdue'))} />
        <StatCard label="Total recovery" value={formatBDTCompact(k.recovery)} hint={`${formatNumber(k.recoveryCount)} receipts`} icon={Banknote} accent="emerald" onClick={() => navigate('/rm-performance?tab=recoveries')} />
        <StatCard label="NPL accounts" value={formatNumber(k.npl.count)} hint={`${formatBDTCompact(k.npl.outstanding)} · ${k.nplRatio.toFixed(1)}% NPL ratio`} icon={ShieldAlert} accent="red" onClick={() => navigate(loanListLink(filters, 'npl'))} />
        <StatCard label="SMA accounts" value={formatNumber(k.sma.count)} hint={`${formatBDTCompact(k.sma.outstanding)} special mention`} icon={TrendingDown} accent="amber" onClick={() => navigate(loanListLink(filters, 'sma'))} />
        <StatCard label="Total written-off" value={formatBDTCompact(k.writtenOff.amount)} hint={`${formatNumber(k.writtenOff.count)} accounts`} icon={Trash2} accent="violet" onClick={() => navigate('/write-off')} />
        <StatCard label="Active legal cases" value={formatNumber(k.activeCases)} hint="Open / on hold" icon={Gavel} accent="violet" onClick={() => navigate('/legal')} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <LineChartCard title="Monthly recovery trend" subtitle={`Recovered amount per month · ${d.monthly.length} months`} data={d.monthly} xKey="month" area valueFormatter={currencyFmt} series={[{ key: 'recovered', label: 'Recovered', color: '#173a74' }]} />
        <BarChartCard title="Collection vs target" subtitle={achievement ? `${pct}% of aggregate RM target achieved in the period` : 'No RM target in scope'} data={d.monthly} xKey="month" valueFormatter={currencyFmt} series={[{ key: 'recovered', label: 'Collected', color: '#173a74' }, { key: 'target', label: 'Target', color: '#bae6fd' }]} />
        <LineChartCard title="NPL vs SMA trend" subtitle="Number of accounts at each month-end (from DPD history)" data={d.trend} xKey="month" series={[{ key: 'npl', label: 'NPL accounts', color: '#ef4444' }, { key: 'sma', label: 'SMA accounts', color: '#f59e0b' }]} />
        <BarChartCard title="Branch-wise recovery performance" subtitle="Recovered vs target in the period · BDT" data={d.branchPerf} xKey="branch" horizontal height={Math.max(260, d.branchPerf.length * 34)} valueFormatter={currencyFmt} series={[{ key: 'recovered', label: 'Recovered', color: '#173a74' }, { key: 'target', label: 'Target', color: '#bae6fd' }]} />
        <DonutChartCard title="Product-wise loan distribution" subtitle="Outstanding by loan product" data={d.productDist} valueFormatter={currencyFmt} />
        <BarChartCard title="DPD bucket distribution" subtitle="Outstanding by days past due" data={d.dpdBuckets} xKey="bucket" valueFormatter={currencyFmt} series={[{ key: 'outstanding', label: 'Outstanding', color: '#173a74' }]} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <TopOverdueTable rows={d.topOverdue} to={loanListLink(filters, 'overdue')} />
        <PriorityTable rows={d.priority} />
        <PtpTable rows={d.upcomingPtps} />
        <HearingsTable rows={d.hearings} />
        <RmActivityTable rows={d.rmActivities} />
        <SystemActivityTable rows={d.systemActivities} />
      </div>

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400"><Briefcase size={12} /> Total recovery in view: {formatBDT(k.recovery)} · Total claim in view: {formatBDT(k.totalClaim)} (outstanding + unapplied interest)</p>
    </div>
  );
}



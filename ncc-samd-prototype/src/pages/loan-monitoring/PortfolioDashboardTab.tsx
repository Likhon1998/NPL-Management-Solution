import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, BellRing, Calculator, Gauge, Landmark, Percent, ReceiptText, Wallet } from 'lucide-react';
import { StatCard } from '../../components/common/StatCard';
import { BarChartCard, DonutChartCard, LineChartCard, currencyFmt } from '../../components/charts/Charts';
import { PortfolioFilterBar } from '../../components/monitoring/PortfolioFilterBar';
import { PriorityTable, TopOverdueTable } from '../../components/monitoring/MonitoringTables';
import { loanListLink } from '../../components/monitoring/links';
import { useCollection } from '../../hooks/useData';
import { useDashboard } from '../../hooks/useDashboard';
import { EMPTY_FILTERS, type PortfolioFilters } from '../../services/monitoring';
import { formatBDT, formatBDTCompact, formatNumber } from '../../utils/format';

/** Loan Portfolio Dashboard – the same engine as the Head Office dashboard, focused on the loan book. */
export function PortfolioDashboardTab() {
  const [filters, setFilters] = useState<PortfolioFilters>({ ...EMPTY_FILTERS });
  const d = useDashboard(filters);
  const warnings = useCollection('early_warnings');
  const navigate = useNavigate();
  const k = d.kpi;
  const ids = useMemo(() => new Set(d.rows.map((r) => r.loan.id)), [d.rows]);
  const openAlerts = warnings.filter((w) => w.status !== 'Resolved' && ids.has(w.loanId));
  const critical = openAlerts.filter((w) => w.severity === 'Critical').length;

  return (
    <div>
      <PortfolioFilterBar value={filters} onChange={setFilters} extended />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Live loan accounts" value={formatNumber(k.accounts)} hint={`Avg ${k.avgDpd} DPD`} icon={Landmark} accent="navy" onClick={() => navigate(loanListLink(filters))} />
        <StatCard label="Total outstanding" value={formatBDTCompact(k.outstanding)} hint={formatBDT(k.outstanding)} icon={Wallet} accent="sky" onClick={() => navigate(loanListLink(filters))} />
        <StatCard label="Total claim (incl. unapplied interest)" value={formatBDTCompact(k.totalClaim)} hint={`+ ${formatBDTCompact(k.totalClaim - k.outstanding)} unapplied interest`} icon={ReceiptText} accent="violet" onClick={() => navigate(loanListLink(filters))} />
        <StatCard label="Total overdue" value={formatBDTCompact(k.overdue)} hint={k.outstanding ? `${((k.overdue / k.outstanding) * 100).toFixed(1)}% of outstanding` : '—'} icon={AlertTriangle} accent="amber" onClick={() => navigate(loanListLink(filters, 'overdue'))} />
        <StatCard label="NPL ratio" value={`${k.nplRatio.toFixed(1)}%`} hint={`${k.npl.count} accounts · ${formatBDTCompact(k.npl.outstanding)}`} icon={Percent} accent="red" onClick={() => navigate(loanListLink(filters, 'npl'))} />
        <StatCard label="SMA accounts" value={formatNumber(k.sma.count)} hint={formatBDTCompact(k.sma.outstanding)} icon={Gauge} accent="amber" onClick={() => navigate(loanListLink(filters, 'sma'))} />
        <StatCard label="Provision required" value={formatBDTCompact(k.provision)} hint="By classification rate (parameters)" icon={Calculator} accent="emerald" />
        <StatCard label="Open early warnings" value={formatNumber(openAlerts.length)} hint={`${critical} critical`} icon={BellRing} accent="red" onClick={() => navigate('/loan-monitoring?tab=alerts')} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <DonutChartCard title="Outstanding by classification" subtitle="Standard · SMA · SS · DF · BL" data={d.classDist.filter((x) => x.value > 0)} valueFormatter={currencyFmt} />
        <BarChartCard title="DPD bucket distribution" subtitle="Outstanding by days past due" data={d.dpdBuckets} xKey="bucket" valueFormatter={currencyFmt} series={[{ key: 'outstanding', label: 'Outstanding', color: '#173a74' }]} />
        <DonutChartCard title="Borrower type mix" subtitle="Outstanding by borrower type" data={d.borrowerTypeDist} valueFormatter={currencyFmt} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <BarChartCard title="Branch exposure – regular vs classified" subtitle="Outstanding by branch" data={d.branchExposure} xKey="branch" stacked valueFormatter={currencyFmt} series={[{ key: 'regular', label: 'Standard / SMA', color: '#38bdf8' }, { key: 'classified', label: 'Classified (SS/DF/BL)', color: '#ef4444' }]} />
        <LineChartCard title="NPL vs SMA accounts" subtitle="Month-end history from DPD snapshots" data={d.trend} xKey="month" series={[{ key: 'npl', label: 'NPL accounts', color: '#ef4444' }, { key: 'sma', label: 'SMA accounts', color: '#f59e0b' }]} />
        <BarChartCard title="Product-wise exposure" subtitle="Outstanding by loan product" data={d.productDist.map((p) => ({ ...p, product: p.name }))} xKey="product" horizontal height={Math.max(240, d.productDist.length * 36)} valueFormatter={currencyFmt} series={[{ key: 'value', label: 'Outstanding', color: '#173a74' }]} />
        <LineChartCard title="Outstanding at risk" subtitle="NPL + SMA outstanding by month-end" data={d.trend} xKey="month" area valueFormatter={currencyFmt} series={[{ key: 'nplOutstanding', label: 'NPL outstanding', color: '#ef4444' }, { key: 'smaOutstanding', label: 'SMA outstanding', color: '#f59e0b' }]} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <TopOverdueTable rows={d.topOverdue} to={loanListLink(filters, 'overdue')} />
        <PriorityTable rows={d.priority} />
      </div>
    </div>
  );
}

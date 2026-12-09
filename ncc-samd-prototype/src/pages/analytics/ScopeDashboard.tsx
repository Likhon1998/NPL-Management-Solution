import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Coins, Gauge, Gavel, Landmark, Percent, Scale, Target, TrendingDown, TrendingUp } from 'lucide-react';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BarChartCard, DonutChartCard, LineChartCard, currencyFmt } from '../../components/charts/Charts';
import { PortfolioFilterBar } from '../../components/monitoring/PortfolioFilterBar';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { Banner, KpiGrid, Meter, Section, toneForPct } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { useAuth } from '../../hooks/useAuth';
import { useScopeDashboard } from '../../hooks/useDashboard';
import type { Scope, UnitRow } from '../../services/analyticsEngine';
import { EMPTY_FILTERS, hasLoanFilters, type PortfolioFilters } from '../../services/monitoring';
import { getProvisionRate } from '../../services/derived';
import { formatBDT, formatBDTCompact, formatNumber } from '../../utils/format';

const COPY: Record<Scope, { title: string; blurb: string }> = {
  head: { title: 'Head Office dashboard', blurb: 'Bank-wide view. Every figure is computed from LocalStorage records for the selected period and filters.' },
  region: { title: 'Regional Office dashboard', blurb: 'One region and its branches. Pick the region below; the other filters narrow it further.' },
  branch: { title: 'Branch dashboard', blurb: 'One branch and its Recovery Managers. Pick the branch below; the other filters narrow it further.' },
};

/** Head Office / Regional Office / Branch dashboard – same engine, different scope. */
export function ScopeDashboard({ scope }: { scope: Scope }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const regions = useCollection('regions');
  const branches = useCollection('branches');
  const userBranch = branches.find((b) => b.id === user?.branchId);
  const defaults = useMemo<Partial<PortfolioFilters>>(() => {
    if (scope === 'region') return { regionId: userBranch?.regionId ?? regions[0]?.id ?? '' };
    if (scope === 'branch') return { branchId: userBranch?.id ?? branches[0]?.id ?? '', regionId: '' };
    return {};
  }, [scope, userBranch, regions, branches]);
  const [filters, setFilters] = useState<PortfolioFilters>({ ...EMPTY_FILTERS, ...defaults });
  const { d, insights: s } = useScopeDashboard(filters, scope);
  const k = d.kpi;
  const fixedKeys = scope === 'region' ? (['region'] as const) : scope === 'branch' ? (['region', 'branch'] as const) : [];
  const fixed: Partial<PortfolioFilters> = scope === 'region' ? { regionId: filters.regionId } : scope === 'branch' ? { branchId: filters.branchId } : {};
  const scopeName = scope === 'region' ? regions.find((r) => r.id === filters.regionId)?.name : scope === 'branch' ? branches.find((b) => b.id === filters.branchId)?.name : 'All regions';

  const prov = d.classDist.map((c) => ({ id: c.name, classification: c.name, accounts: c.count, outstanding: c.value, rate: getProvisionRate(c.name as never), provision: (c.value * getProvisionRate(c.name as never)) / 100 }));
  const provCols: Column<(typeof prov)[number]>[] = [
    { key: 'classification', header: 'Classification', render: (r) => <StatusBadge status={r.classification} /> },
    { key: 'accounts', header: 'Accounts', align: 'right' },
    { key: 'outstanding', header: 'Outstanding', align: 'right', render: (r) => formatBDT(r.outstanding) },
    { key: 'rate', header: 'Provision rate', align: 'right', render: (r) => `${r.rate}%` },
    { key: 'provision', header: 'Provision required', align: 'right', render: (r) => <span className="font-medium">{formatBDT(r.provision)}</span> },
  ];
  const unitCols: Column<UnitRow>[] = [
    { key: 'name', header: s.unitLabel },
    { key: 'accounts', header: 'Accounts', align: 'right' },
    { key: 'outstanding', header: 'Outstanding', align: 'right', render: (u) => formatBDTCompact(u.outstanding), accessor: (u) => u.outstanding },
    { key: 'nplRatio', header: 'NPL %', align: 'right', render: (u) => <span className={u.nplRatio > 20 ? 'font-semibold text-red-600' : ''}>{u.nplRatio.toFixed(1)}%</span>, accessor: (u) => u.nplRatio },
    { key: 'smaCount', header: 'SMA accts', align: 'right' },
    { key: 'overdue', header: 'Overdue', align: 'right', render: (u) => formatBDTCompact(u.overdue), accessor: (u) => u.overdue },
    { key: 'collected', header: 'Collected', align: 'right', render: (u) => formatBDTCompact(u.collected), accessor: (u) => u.collected },
    { key: 'target', header: 'Target', align: 'right', render: (u) => formatBDTCompact(u.target), accessor: (u) => u.target },
    { key: 'variance', header: 'Variance', align: 'right', render: (u) => <span className={u.variance >= 0 ? 'text-emerald-600' : 'text-red-600'}>{u.variance >= 0 ? '+' : '−'}{formatBDTCompact(Math.abs(u.variance))}</span>, accessor: (u) => u.variance },
    { key: 'achievement', header: 'Achievement', accessor: (u) => u.achievement, render: (u) => <div className="flex min-w-[110px] items-center gap-2"><div className="w-14"><Meter pct={u.achievement} tone={toneForPct(u.achievement)} /></div><span className="text-xs tabular-nums">{u.target ? `${u.achievement.toFixed(0)}%` : '—'}</span></div> },
    { key: 'openCases', header: 'Open cases', align: 'right' },
  ];
  const selector = scope === 'region'
    ? (
        <SearchableSelect
          aria-label="Select region"
          className="w-auto py-1.5 text-sm font-medium"
          allowEmpty={false}
          value={filters.regionId}
          onChange={(regionId) => setFilters({ ...filters, regionId, branchId: '', rmId: '' })}
          options={regions.map((r) => ({ value: r.id, label: r.name }))}
          placeholder="Select region…"
        />
      )
    : scope === 'branch'
      ? (
          <SearchableSelect
            aria-label="Select branch"
            className="w-auto max-w-[260px] py-1.5 text-sm font-medium"
            allowEmpty={false}
            value={filters.branchId}
            onChange={(branchId) => setFilters({ ...filters, branchId, rmId: '' })}
            options={branches.map((b) => ({ value: b.id, label: b.name }))}
            placeholder="Select branch…"
          />
        )
      : null;
  const filtered = hasLoanFilters({ ...filters, regionId: '', branchId: '', rmId: '' });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-navy-800">{COPY[scope].title}{scopeName ? <span className="text-slate-500"> – {scopeName}</span> : null}</h2>
          <p className="text-xs text-slate-500">{COPY[scope].blurb}</p>
        </div>
        {selector}
      </div>
      <PortfolioFilterBar value={filters} onChange={setFilters} extended hide={[...fixedKeys]} fixed={fixed} />
      {filtered && <Banner tone="info" className="mb-4">Product / segment / size / classification / DPD filters are active. Collections are filtered to matching loans; the target is prorated by each Recovery Manager's share of the filtered portfolio.</Banner>}

      <KpiGrid cols={5}>
        <StatCard label="Collected" value={formatBDTCompact(s.collected)} hint={`${formatNumber(k.recoveryCount)} receipts in period`} icon={Coins} accent="emerald" />
        <StatCard label="Target" value={formatBDTCompact(s.target)} hint={`${d.window.months.length} month(s) · Σ RM targets`} icon={Target} accent="navy" />
        <StatCard label="Variance" value={`${s.variance >= 0 ? '+' : '−'}${formatBDTCompact(Math.abs(s.variance))}`} hint="Collected − target" icon={s.variance >= 0 ? TrendingUp : TrendingDown} accent={s.variance >= 0 ? 'emerald' : 'red'} />
        <StatCard label="Achievement" value={s.target ? `${s.achievement.toFixed(1)}%` : '—'} hint="Collected ÷ target" icon={Gauge} accent={s.achievement >= 90 ? 'emerald' : s.achievement >= 60 ? 'amber' : 'red'} />
        <StatCard label="Recovery effectiveness" value={`${s.effectiveness.toFixed(1)}%`} hint="Collected ÷ (collected + overdue)" icon={Percent} accent="violet" />
      </KpiGrid>
      <KpiGrid cols={5}>
        <StatCard label="Live portfolio" value={formatBDTCompact(k.outstanding)} hint={`${formatNumber(k.accounts)} accounts`} icon={Landmark} accent="navy" onClick={() => navigate('/loan-monitoring?tab=accounts')} />
        <StatCard label="Overdue" value={formatBDTCompact(k.overdue)} hint={k.outstanding ? `${((k.overdue / k.outstanding) * 100).toFixed(1)}% of outstanding` : '—'} icon={AlertTriangle} accent="amber" />
        <StatCard label="NPL ratio" value={`${k.nplRatio.toFixed(1)}%`} hint={`${k.npl.count} accounts · ${formatBDTCompact(k.npl.outstanding)}`} icon={Percent} accent="red" />
        <StatCard label="SMA accounts" value={formatNumber(k.sma.count)} hint={formatBDTCompact(k.sma.outstanding)} icon={Gauge} accent="amber" />
        <StatCard label="Provision required" value={formatBDTCompact(k.provision)} hint="By classification rate" icon={Scale} accent="violet" />
      </KpiGrid>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <LineChartCard title="Collection vs target" subtitle="Monthly receipts against Σ RM monthly targets" data={s.monthly} xKey="month" area valueFormatter={currencyFmt} series={[{ key: 'recovered', label: 'Collected', color: '#173a74' }, { key: 'target', label: 'Target', color: '#38bdf8' }]} />
        <BarChartCard title="Monthly variance" subtitle="Collected − target (negative = shortfall)" data={s.monthly} xKey="month" valueFormatter={currencyFmt} series={[{ key: 'variance', label: 'Variance', color: '#10b981' }]} />
        <LineChartCard title="NPL and SMA trend" subtitle="Accounts at month-end, from DPD snapshots" data={d.trend} xKey="month" series={[{ key: 'npl', label: 'NPL accounts', color: '#ef4444' }, { key: 'sma', label: 'SMA accounts', color: '#f59e0b' }]} />
        <LineChartCard title="Outstanding at risk" subtitle="NPL and SMA outstanding by month-end" data={d.trend} xKey="month" area valueFormatter={currencyFmt} series={[{ key: 'nplOutstanding', label: 'NPL outstanding', color: '#ef4444' }, { key: 'smaOutstanding', label: 'SMA outstanding', color: '#f59e0b' }]} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <DonutChartCard title="Outstanding by classification" data={d.classDist.filter((x) => x.value > 0)} valueFormatter={currencyFmt} />
        <DonutChartCard title="Recovery by source" subtitle="Collected in the period" data={s.bySource} valueFormatter={currencyFmt} />
        <BarChartCard title="DPD bucket distribution" data={d.dpdBuckets} xKey="bucket" valueFormatter={currencyFmt} series={[{ key: 'outstanding', label: 'Outstanding', color: '#173a74' }]} />
      </div>

      <Section className="mt-4" title="Legal progress" subtitle="Cases on loans in this scope" action={<button className="btn btn-ghost btn-sm" onClick={() => navigate('/legal')}><Gavel size={14} /> Open Legal Management</button>}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {[
            ['Open cases', s.legal.open, 'text-navy-800'],
            ['On hold', s.legal.onHold, 'text-amber-600'],
            ['Filed in period', s.legal.filedInPeriod, 'text-navy-800'],
            ['Hearings next 7 days', s.legal.hearingsNext7, 'text-sky-700'],
            ['Overdue hearings', s.legal.overdueHearings, s.legal.overdueHearings ? 'text-red-600' : 'text-slate-700'],
            ['NPL under legal action', `${s.legal.nplUnderLegalPct.toFixed(1)}%`, 'text-navy-800'],
          ].map(([label, value, tone]) => (
            <div key={String(label)} className="rounded-lg bg-slate-50 p-3 text-center">
              <div className="text-[11px] text-slate-500">{label}</div>
              <div className={`text-xl font-bold ${tone}`}>{value}</div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">Open claim value {formatBDT(s.legal.claim)}. NPL under legal action = classified outstanding that has an open case ÷ total classified outstanding.</p>
        <div className="mt-3">
          <BarChartCard title="Open cases by stage" data={s.legal.byStage} xKey="stage" valueFormatter={(v) => String(v)} series={[{ key: 'count', label: 'Cases', color: '#7c3aed' }]} />
        </div>
      </Section>

      <div className="mt-4">
        <h3 className="section-title mb-2">{s.unitLabel}-wise comparison</h3>
        <DataTable data={s.units} columns={unitCols} pageSize={10} exportName={`${scope}_${s.unitLabel.toLowerCase().replace(/\s+/g, '_')}_comparison`} exportModule="Analytics & Reporting" searchPlaceholder={`Search ${s.unitLabel.toLowerCase()}…`} defaultSort={{ key: 'outstanding', dir: 'desc' }} />
      </div>
      <div className="mt-4">
        <h3 className="section-title mb-2">Provision requirement by classification</h3>
        <DataTable data={prov} columns={provCols} hideToolbar exportName={`${scope}_provision_summary`} />
      </div>
    </div>
  );
}

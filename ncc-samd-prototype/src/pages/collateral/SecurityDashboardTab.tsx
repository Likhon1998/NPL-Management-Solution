import { useMemo } from 'react';
import { AlertTriangle, Building2, Clock, Landmark, ShieldAlert, ShieldCheck, TrendingUp } from 'lucide-react';
import { BarChartCard, DonutChartCard, currencyFmt } from '../../components/charts/Charts';
import { StatCard } from '../../components/common/StatCard';
import { MiniTable, Section } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { buildSecurityRows, summarizeSecurityDashboard } from '../../services/collateralEngine';
import { getParamNumber } from '../../services/derived';
import { formatBDT, formatBDTCompact, formatDate, todayISO } from '../../utils/format';
import { useNavigate } from 'react-router-dom';

export function SecurityDashboardTab({ onOpenTab }: { onOpenTab: (tab: string) => void }) {
  const collaterals = useCollection('collaterals');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const valuations = useCollection('collateral_valuations');
  const navigate = useNavigate();

  const valMonths = getParamNumber('COL_VALUATION_VALIDITY', 36);
  const rows = useMemo(
    () => buildSecurityRows(collaterals, loans, customers, valuations, todayISO(), valMonths),
    [collaterals, loans, customers, valuations, valMonths],
  );
  const summary = useMemo(() => summarizeSecurityDashboard(rows, loans), [rows, loans]);

  const expiringSoonList = useMemo(
    () =>
      rows
        .filter((r) => r.insuranceStatus === 'Expired' || r.insuranceStatus === 'Expiring (≤60d)' || r.insuranceStatus === 'Expiring (61–90d)')
        .sort((a, b) => (a.daysToExpiry ?? 999) - (b.daysToExpiry ?? 999))
        .slice(0, 6),
    [rows],
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Securities held"
          value={summary.heldSecurities}
          hint={`${summary.totalSecurities} total in register`}
          icon={ShieldCheck}
          accent="navy"
          onClick={() => onOpenTab('list')}
        />
        <StatCard
          label="Present market value"
          value={formatBDTCompact(summary.totalPresentMarketValue)}
          hint={`FSV: ${formatBDTCompact(summary.totalForcedSaleValue)}`}
          icon={Landmark}
          accent="sky"
        />
        <StatCard
          label="Portfolio security cover"
          value={`${summary.portfolioCoverPct}%`}
          hint="FSV ÷ live outstanding"
          icon={TrendingUp}
          accent="emerald"
        />
        <StatCard
          label="Insurance expiring ≤90d"
          value={summary.expiring90Count}
          hint={`${summary.expiring60Count} within 60d · ${summary.expiredInsuranceCount} expired`}
          icon={ShieldAlert}
          accent={summary.expiring60Count + summary.expiredInsuranceCount > 0 ? 'amber' : 'emerald'}
          onClick={() => onOpenTab('insurance')}
        />
        <StatCard
          label="BB revaluation due"
          value={summary.revaluationDueCount}
          hint={`Validity ${valMonths} months`}
          icon={Clock}
          accent={summary.revaluationDueCount > 0 ? 'red' : 'emerald'}
          onClick={() => onOpenTab('bb-valuation')}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <DonutChartCard
          title="Insurance status distribution"
          subtitle="Active, 60d / 90d expiring, expired & uninsured"
          data={summary.insuranceBreakdown}
        />
        <DonutChartCard
          title="Loans by security coverage"
          subtitle="Forced-sale value vs live outstanding"
          data={summary.coverageBands}
        />
        <BarChartCard
          title="Present market value by security type"
          subtitle="Held securities"
          data={summary.bySecurityType}
          xKey="type"
          horizontal
          height={280}
          valueFormatter={currencyFmt}
          series={[{ key: 'marketValue', label: 'Market Value', color: '#173a74' }]}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BarChartCard
          title="Largest security shortfalls"
          subtitle="Outstanding minus FSV on under-secured loans"
          data={summary.shortfalls}
          xKey="name"
          valueFormatter={currencyFmt}
          series={[{ key: 'shortfall', label: 'Shortfall', color: '#ef4444' }]}
        />

        <Section
          title="Urgent insurance expiry queue"
          subtitle="Expired and upcoming within 90 days"
          action={
            <button className="text-xs font-medium text-navy-600 hover:underline" onClick={() => onOpenTab('insurance')}>
              Open Insurance Expiry Dashboard
            </button>
          }
        >
          <MiniTable
            rows={expiringSoonList}
            empty="No expired or expiring insurance policies within 90 days."
            onRowClick={(r) => navigate(`/collateral/securities/${r.securityId}`)}
            cols={[
              {
                header: 'Security / CIF',
                cell: (r) => (
                  <div>
                    <div className="font-medium text-navy-800">{r.securityId} · {r.collateral.type}</div>
                    <div className="text-[11px] text-slate-500">{r.customerName} ({r.cif})</div>
                  </div>
                ),
              },
              { header: 'Policy No.', cell: (r) => r.collateral.insurancePolicyNo ?? '—' },
              { header: 'Expiry', cell: (r) => formatDate(r.collateral.insuranceExpiry) },
              {
                header: 'Window',
                right: true,
                cell: (r) => (
                  <span className={r.daysToExpiry! < 0 ? 'font-semibold text-red-600' : r.daysToExpiry! <= 60 ? 'font-semibold text-amber-600' : 'text-sky-700'}>
                    {r.daysToExpiry! < 0 ? `${-r.daysToExpiry!}d overdue` : `${r.daysToExpiry}d left`}
                  </span>
                ),
              },
            ]}
          />
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Security Portfolio Summary by Type">
          <MiniTable
            rows={summary.bySecurityType}
            empty="No held securities."
            cols={[
              { header: 'Security Type', cell: (t) => <span className="inline-flex items-center gap-1.5 font-medium"><Building2 size={13} className="text-navy-600" />{t.type}</span> },
              { header: 'Items', right: true, cell: (t) => t.count },
              { header: 'Market Value', right: true, cell: (t) => formatBDT(t.marketValue) },
              { header: 'Forced Sale Value', right: true, cell: (t) => formatBDT(t.fsv) },
            ]}
          />
        </Section>
        <div className="card p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-navy-900">
              <AlertTriangle size={16} className="text-amber-600" /> Quick Security Workflows
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Register new borrower collateral securities, record periodic Bangladesh Bank (BB) enlisted valuations, search across CIF / Loan Account / Customer, or configure 60-day &amp; 90-day insurance expiry reminders.
            </p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm" onClick={() => onOpenTab('add')}>+ Add Security</button>
            <button className="btn btn-secondary btn-sm" onClick={() => onOpenTab('bb-valuation')}>+ Add BB Valuation Security</button>
            <button className="btn btn-secondary btn-sm" onClick={() => onOpenTab('list')}>Security List</button>
            <button className="btn btn-secondary btn-sm" onClick={() => onOpenTab('insurance')}>Insurance Expiry Dashboard</button>
          </div>
        </div>
      </div>
    </div>
  );
}

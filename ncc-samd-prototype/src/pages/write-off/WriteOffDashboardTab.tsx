import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, CheckCircle2, Coins, FileMinus, Receipt, TrendingUp } from 'lucide-react';
import { BarChartCard, DonutChartCard, currencyFmt } from '../../components/charts/Charts';
import { StatCard } from '../../components/common/StatCard';
import { MiniTable, Section } from '../../components/rm/ui';
import { useCollection } from '../../hooks/useData';
import { summarizeWriteOffDashboard } from '../../services/writeOffEngine';
import { formatBDT, formatBDTCompact } from '../../utils/format';
import { useBank } from '../../theme/bankTheme';

const CHART_COLORS = ['#173a74', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444'];
const NRB_CHART_COLORS = ['#004a90', '#e31937', '#0b4d80', '#0080ff', '#901d2e', '#8eb4d4'];
const ASIA_CHART_COLORS = ['#1b498a', '#e65636', '#2162af', '#f89721', '#002a64', '#7aa3d4'];

export function WriteOffDashboardTab({ onOpenTab }: { onOpenTab: (tab: string) => void }) {
  const bankId = useBank().id;
  const palette = bankId === 'nrb' ? NRB_CHART_COLORS : bankId === 'asia' ? ASIA_CHART_COLORS : CHART_COLORS;
  const writeOffs = useCollection('write_offs');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const branches = useCollection('branches');
  const rms = useCollection('rms');
  const recoveries = useCollection('recoveries');
  const expenses = useCollection('write_off_expenses');
  const followUps = useCollection('write_off_followups');
  const navigate = useNavigate();

  const summary = useMemo(
    () => summarizeWriteOffDashboard(writeOffs, loans, customers, branches, rms, recoveries, expenses, followUps),
    [writeOffs, loans, customers, branches, rms, recoveries, expenses, followUps],
  );

  const productChart = useMemo(
    () =>
      summary.loanTypeDistribution.map((p, i) => ({
        name: p.product,
        value: p.writtenOff,
        color: palette[i % palette.length],
      })),
    [summary.loanTypeDistribution, palette],
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Total portfolio written-off"
          value={formatBDTCompact(summary.totalWrittenOff)}
          hint={`${summary.totalWrittenOffCount} executed accounts`}
          icon={FileMinus}
          accent="navy"
          onClick={() => onOpenTab('customers')}
        />
        <StatCard
          label="Total recovery amount"
          value={formatBDTCompact(summary.totalRecovered)}
          hint={`Net after expenses: ${formatBDTCompact(summary.netRecovery)}`}
          icon={Coins}
          accent="emerald"
          onClick={() => onOpenTab('payments')}
        />
        <StatCard
          label="Recovery rate"
          value={`${summary.recoveryRatePct}%`}
          hint={`Target achievement: ${summary.targetAchievementPct}% (Target ${formatBDTCompact(summary.totalTarget)})`}
          icon={TrendingUp}
          accent="sky"
        />
        <StatCard
          label="Active write-off cases"
          value={summary.activeWriteOffCases}
          hint={`${summary.pipelineCount} proposal(s) in pipeline (${formatBDTCompact(summary.pipelineAmount)})`}
          icon={Activity}
          accent="amber"
          onClick={() => onOpenTab('customers')}
        />
        <StatCard
          label="Recovery & legal expenses"
          value={formatBDTCompact(summary.totalExpenses)}
          hint="Legal, recovery & operational"
          icon={Receipt}
          accent="violet"
          onClick={() => onOpenTab('expenses')}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BarChartCard
          title="Target vs actual recovery (by branch)"
          subtitle="Post-write-off recovery target vs actual collected & expenses"
          data={summary.targetVsActual}
          xKey="label"
          valueFormatter={currencyFmt}
          series={[
            { key: 'target', label: 'Target recovery', color: '#94a3b8' },
            { key: 'actual', label: 'Actual recovered', color: '#10b981' },
            { key: 'expenses', label: 'Expenses', color: '#ef4444' },
          ]}
        />
        <DonutChartCard
          title="Loan type distribution (written-off portfolio)"
          subtitle="Share of written-off exposure by loan product"
          data={productChart}
          valueFormatter={currencyFmt}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section
          title="Branch-wise recovery performance"
          subtitle="Written-off exposure, recovery target, actual recovery and expenses per branch"
        >
          <MiniTable
            rows={summary.branchPerformance}
            empty="No branch write-off recovery data available."
            cols={[
              { header: 'Branch', cell: (b) => <span className="font-medium text-navy-800">{b.branch}</span> },
              { header: 'Cases', right: true, cell: (b) => b.count },
              { header: 'Written-off', right: true, cell: (b) => formatBDT(b.writtenOff) },
              { header: 'Target', right: true, cell: (b) => formatBDT(b.target) },
              { header: 'Recovered', right: true, cell: (b) => <span className="font-semibold text-emerald-700">{formatBDT(b.recovered)}</span> },
              { header: 'Rate', right: true, cell: (b) => `${b.ratePct}%` },
            ]}
          />
        </Section>

        <Section
          title="Loan type recovery breakdown"
          subtitle="Written-off portfolio and recovery rate by product"
        >
          <MiniTable
            rows={summary.loanTypeDistribution}
            empty="No product breakdown available."
            cols={[
              { header: 'Loan product', cell: (p) => <span className="font-medium text-slate-800">{p.product}</span> },
              { header: 'Cases', right: true, cell: (p) => p.count },
              { header: 'Written-off', right: true, cell: (p) => formatBDT(p.writtenOff) },
              { header: 'Recovered', right: true, cell: (p) => <span className="font-semibold text-emerald-700">{formatBDT(p.recovered)}</span> },
              { header: 'Rate', right: true, cell: (p) => `${p.ratePct}%` },
            ]}
          />
        </Section>
      </div>

      <Section
        title="Active written-off accounts requiring follow-up"
        subtitle="Click any customer to open their full Customer Write-Off Profile"
        action={
          <button className="text-xs font-medium text-navy-600 hover:underline" onClick={() => onOpenTab('customers')}>
            View all customers
          </button>
        }
      >
        <MiniTable
          rows={summary.rows.filter((r) => r.writeOff.status === 'Written Off').slice(0, 6)}
          empty="No executed write-off accounts yet."
          onRowClick={(r) => navigate(`/write-off/customers/${r.writeOff.id}`)}
          cols={[
            {
              header: 'Account / Borrower',
              cell: (r) => (
                <Link to={`/write-off/customers/${r.writeOff.id}`} className="font-medium text-navy-800 hover:underline">
                  {r.loan.accountNo} · {r.customer?.name ?? '—'}
                </Link>
              ),
            },
            { header: 'Branch', cell: (r) => r.branch?.name ?? '—' },
            { header: 'Product', cell: (r) => r.loan.product },
            { header: 'Written-off', right: true, cell: (r) => formatBDT(r.writtenOffAmount) },
            { header: 'Recovered', right: true, cell: (r) => <span className="text-emerald-700 font-medium">{formatBDT(r.recovered)}</span> },
            {
              header: 'Remaining',
              right: true,
              cell: (r) => (
                <span className="inline-flex items-center gap-1">
                  {r.remaining === 0 && <CheckCircle2 size={13} className="text-emerald-600" />}
                  {formatBDT(r.remaining)}
                </span>
              ),
            },
          ]}
        />
      </Section>
    </div>
  );
}

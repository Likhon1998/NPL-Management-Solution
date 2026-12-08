import { useMemo } from 'react';
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CheckCircle2, ClipboardCheck, FileText, Handshake, Layers, Play, RefreshCw, ShieldAlert } from 'lucide-react';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Banner, MiniTable, Section } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { summarizeProposalDashboard } from '../../services/restructuringEngine';
import { formatBDT, formatDate } from '../../utils/format';

export function ProposalDashboardTab({
  onOpenTab,
  onOpenMemo,
}: {
  onOpenTab: (tab: string) => void;
  onOpenMemo: (id: string) => void;
}) {
  const proposals = useCollection('restructurings');
  const loans = useCollection('loans');
  const refs = useRefs();

  const summary = useMemo(() => summarizeProposalDashboard(proposals, loans), [proposals, loans]);
  const recent = useMemo(
    () => [...proposals].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, 8),
    [proposals],
  );

  return (
    <div className="space-y-4">
      <Banner tone="warning" title="Simulated Rescheduling, Restructuring & OTS Environment">
        All proposal calculations, supervisor approvals, OTS compromises and simulated implementations are strictly simulated and NEVER modify original loan ledger balances. Every state transition is persisted and recorded in the audit log.
      </Banner>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Proposals"
          value={summary.totalProposals}
          hint={`Exposure: ${formatBDT(summary.totalExistingExposure)}`}
          icon={Layers}
          accent="navy"
          onClick={() => onOpenTab('rescheduling')}
        />
        <StatCard
          label="Rescheduling / Restructuring"
          value={`${summary.reschedulingCount} / ${summary.restructuringCount}`}
          hint={`${summary.otsCount} OTS / Compromise proposals`}
          icon={RefreshCw}
          accent="violet"
          onClick={() => onOpenTab('restructuring')}
        />
        <StatCard
          label="Supervisor Approval Queue"
          value={summary.underReviewCount}
          hint={`${summary.draftCount} Draft · ${summary.approvedCount} Approved`}
          icon={ClipboardCheck}
          accent="amber"
          onClick={() => onOpenTab('approvals')}
        />
        <StatCard
          label="Simulated Implemented"
          value={summary.simulatedImplementedCount}
          hint={`Proposed down pay: ${formatBDT(summary.totalProposedDownPayment)}`}
          icon={Play}
          accent="emerald"
          onClick={() => onOpenTab('memos')}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Proposals by Category" subtitle="Rescheduling, Restructuring & OTS / Compromise distribution">
          <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={summary.byType} dataKey="count" nameKey="name" innerRadius={48} outerRadius={80} paddingAngle={2}>
                    {summary.byType.map((d) => (
                      <Cell key={d.name} fill={d.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val) => `${val} proposal(s)`} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-2 text-xs">
              {summary.byType.map((d) => (
                <div key={d.name} className="flex items-center justify-between rounded-md border border-slate-100 px-3 py-2">
                  <span className="flex items-center gap-2 font-medium text-slate-700">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                    {d.name}
                  </span>
                  <div className="text-right">
                    <div className="font-bold text-navy-900">{d.count}</div>
                    <div className="text-[10px] text-slate-400">{formatBDT(d.exposure)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Workflow Status Pipeline" subtitle="Draft → Under Review → Approved → Simulated Implemented">
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.byStatus} margin={{ left: 0, right: 12, top: 8, bottom: 8 }}>
                <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => [`${v} proposal(s)`, 'Count']} />
                <Bar dataKey="count" fill="#173a74" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Section>
      </div>

      <Section
        title="Quick Actions & Recent Proposals"
        action={
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-secondary btn-sm" onClick={() => onOpenTab('create-rescheduling')}>
              + Create Rescheduling
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => onOpenTab('create-restructuring')}>
              + Create Restructuring
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => onOpenTab('ots')}>
              <Handshake size={14} /> OTS / Compromise
            </button>
          </div>
        }
      >
        <MiniTable
          rows={recent}
          empty="No proposals recorded yet."
          cols={[
            { header: 'Proposal', cell: (r) => <span className="font-semibold text-navy-800">{r.id}</span> },
            { header: 'Type', cell: (r) => <StatusBadge status={r.type} /> },
            {
              header: 'Loan & Borrower',
              cell: (r) => (
                <div>
                  <div className="font-medium text-slate-800">{refs.loanAccount(r.loanId)}</div>
                  <div className="text-[11px] text-slate-500">{refs.loanCustomer(r.loanId)}</div>
                </div>
              ),
            },
            { header: 'Existing Outst.', right: true, cell: (r) => formatBDT(r.existingOutstanding ?? 0) },
            { header: 'Down Pay', right: true, cell: (r) => `${formatBDT(r.downPaymentAmount ?? 0)} (${r.downPaymentPct}%)` },
            { header: 'EMI / Tenure', cell: (r) => `${formatBDT(r.newEmi)} · ${r.newTenureMonths}m` },
            { header: 'Adj. Date', cell: (r) => formatDate(r.adjustmentDate ?? r.requestDate) },
            { header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
            {
              header: 'Memo',
              cell: (r) => (
                <button className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline" onClick={() => onOpenMemo(r.id)}>
                  <FileText size={13} /> Memo
                </button>
              ),
            },
          ]}
        />
      </Section>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
        <div className="card flex items-start gap-2.5 p-3">
          <ShieldAlert size={16} className="mt-0.5 shrink-0 text-amber-600" />
          <div>
            <div className="font-semibold text-navy-900">Original Balance Guarantee</div>
            <p className="mt-0.5 text-slate-500">Original loan balances remain untouched across all proposal workflows.</p>
          </div>
        </div>
        <div className="card flex items-start gap-2.5 p-3">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />
          <div>
            <div className="font-semibold text-navy-900">Supervisor Control</div>
            <p className="mt-0.5 text-slate-500">Proposals move through Draft → Under Review → Approved / Rejected → Simulated Implemented.</p>
          </div>
        </div>
        <div className="card flex items-start gap-2.5 p-3">
          <FileText size={16} className="mt-0.5 shrink-0 text-navy-700" />
          <div>
            <div className="font-semibold text-navy-900">Audit &amp; Credit Memos</div>
            <p className="mt-0.5 text-slate-500">Formatted memos include all 17 proposal parameters and approval logs.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

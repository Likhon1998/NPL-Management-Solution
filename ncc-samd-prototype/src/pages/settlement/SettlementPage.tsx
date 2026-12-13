import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Banknote,
  Calculator,
  CheckCheck,
  CheckCircle2,
  Eye,
  FilePlus2,
  FileSignature,
  Handshake,
  LayoutDashboard,
  ListChecks,
  Percent,
  Printer,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { Settlement } from '../../types';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { ModulePage } from '../../components/common/PageHeader';
import { TabbedPanels } from '../../components/common/Tabs';
import { StatCard } from '../../components/common/StatCard';
import { Banner } from '../../components/rm/ui';
import { StatusBadge } from '../../components/common/StatusBadge';
import { BarChartCard, DonutChartCard, currencyFmt } from '../../components/charts/Charts';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { FormModal } from '../../components/modals/FormModal';
import { useCollection } from '../../hooks/useData';
import { useDataScope, useVisibleCustomers, useVisibleLoans } from '../../hooks/useDataScope';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { useToast } from '../../hooks/useToast';
import { filterByLoanId } from '../../services/dataScope';
import { getParamNumber, isLiveLoan } from '../../services/derived';
import {
  advanceSettlementWorkflow,
  recordSettlementPayment,
  submitDraftSettlement,
} from '../../services/settlementOps';
import { formatBDT, formatBDTCompact, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { SettlementCalculatorForm } from './SettlementCalculatorForm';
import { assignedRmFilter } from '../../utils/rmFilter';
import { useRefs } from '../../hooks/useData';
import {
  PrintableSummaryModal,
  SettlementDetailDrawer,
  SettlementSummaryContent,
} from './SettlementDetailsView';

const STATUSES: Settlement['status'][] = [
  'Draft',
  'Proposed',
  'Branch Approved',
  'Approved',
  'Partially Paid',
  'Settled',
  'Rejected',
];
const TYPES: ('NPL' | 'Write-Off')[] = ['NPL', 'Write-Off'];
const MODES = ['Bank Transfer', 'Cheque', 'Cash', 'Mobile Banking'] as const;

const recoveryPct = (s: Pick<Settlement, 'settlementAmount' | 'finalSettlementAmount' | 'outstandingAtProposal'>) => {
  const amt = s.finalSettlementAmount ?? s.settlementAmount;
  return s.outstandingAtProposal ? (amt / s.outstandingAtProposal) * 100 : 0;
};

export function SettlementPage() {
  const scope = useDataScope();
  const settlementsRaw = useCollection('settlements');
  const settlements = filterByLoanId(settlementsRaw, scope);
  const loans = useVisibleLoans();
  const customers = useVisibleCustomers();
  const refs = useRefs();
  const { can } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const [, setSearchParams] = useSearchParams();

  const [inspectId, setInspectId] = useState<string | null>(null);
  const [detailTabId, setDetailTabId] = useState<string>(settlements[0]?.id ?? '');
  const [paying, setPaying] = useState<Settlement | null>(null);
  const [printing, setPrinting] = useState<Settlement | null>(null);

  const canPropose = can('settlement', 'create') || can('settlement', 'edit');
  const canApprove = can('settlement', 'approve');
  const minPct = getParamNumber('SETTLE_MIN_RECOVERY', 60);

  const loanById = useMemo(() => new Map(loans.map((l) => [l.id, l])), [loans]);
  const custById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const openLoanIds = useMemo(
    () => new Set(settlements.filter((s) => !['Rejected', 'Settled'].includes(s.status)).map((s) => s.loanId)),
    [settlements],
  );

  const inspecting = useMemo(
    () => (inspectId ? settlements.find((s) => s.id === inspectId) ?? null : null),
    [settlements, inspectId],
  );

  const detailTarget = useMemo(
    () => settlements.find((s) => s.id === detailTabId) ?? settlements[0] ?? null,
    [settlements, detailTabId],
  );

  const stats = useMemo(() => {
    const active = settlements.filter((s) => !['Rejected', 'Settled'].includes(s.status));
    const settled = settlements.filter((s) => s.status === 'Settled');
    const collected = settlements.reduce((a, s) => a + s.paidAmount, 0);
    const waived = settled.reduce((a, s) => a + Math.max(0, s.outstandingAtProposal - (s.finalSettlementAmount ?? s.settlementAmount)), 0);
    const eligible = loans.filter((l) => isLiveLoan(l) && ['Doubtful', 'Bad/Loss'].includes(l.classification) && !openLoanIds.has(l.id)).length;
    return { active, settled, collected, waived, eligible };
  }, [settlements, loans, openLoanIds]);

  const handleMove = async (
    s: Settlement,
    target: 'Branch Approved' | 'Approved' | 'Rejected',
    o: { title: string; message: string; confirmLabel: string; required?: boolean; danger?: boolean },
  ) => {
    const remarks = await confirm({
      title: o.title,
      message: o.message,
      confirmLabel: o.confirmLabel,
      danger: o.danger,
      remarks: { label: 'Decision Remarks', required: o.required },
    });
    if (remarks === null) return;
    try {
      advanceSettlementWorkflow(s.id, target, remarks || undefined);
      toast.success(`Settlement ${s.id} → ${target}`, 'Original loan balance unchanged until simulated payment.');
    } catch (e) {
      toast.error('Action blocked', (e as Error).message);
    }
  };

  const columns: Column<Settlement>[] = [
    {
      key: 'id',
      header: 'Proposal ID',
      width: '7rem',
      accessor: (s) => `${s.id} ${s.settlementType ?? 'NPL'}`,
      render: (s) => (
        <div className="min-w-0">
          <div className="truncate font-mono text-xs font-semibold text-navy-900">{s.id}</div>
          <div className="mt-0.5"><StatusBadge status={s.settlementType ?? 'NPL'} /></div>
        </div>
      ),
    },
    {
      key: 'loanId',
      header: 'Loan / Borrower',
      width: '11rem',
      accessor: (s) => `${loanById.get(s.loanId)?.accountNo ?? s.loanId} ${custById.get(loanById.get(s.loanId)?.customerId ?? '')?.name ?? ''}`,
      render: (s) => {
        const l = loanById.get(s.loanId);
        const c = l ? custById.get(l.customerId) : undefined;
        return (
          <div className="min-w-0">
            <div className="truncate font-medium text-navy-800">{l?.accountNo ?? s.loanId}</div>
            <div className="truncate text-[11px] text-slate-500">{c?.name ?? '—'}</div>
          </div>
        );
      },
    },
    {
      key: 'outstandingAtProposal',
      header: 'Outstanding',
      width: '7.5rem',
      align: 'right',
      accessor: (s) => s.outstandingAtProposal,
      render: (s) => formatBDT(s.outstandingAtProposal),
    },
    {
      key: 'waivedInterest',
      header: 'Waived Interest',
      width: '7.5rem',
      align: 'right',
      accessor: (s) => s.waivedInterest ?? s.interestWaiver + s.penaltyWaiver,
      render: (s) => formatBDT(s.waivedInterest ?? s.interestWaiver + s.penaltyWaiver),
    },
    {
      key: 'settlementAmount',
      header: 'Final Settlement',
      width: '8rem',
      align: 'right',
      accessor: (s) => s.finalSettlementAmount ?? s.settlementAmount,
      render: (s) => (
        <div>
          <div className="font-semibold text-navy-900">{formatBDT(s.finalSettlementAmount ?? s.settlementAmount)}</div>
          <div className="text-[11px] text-slate-400">{s.installmentCount ?? 1}x · {recoveryPct(s).toFixed(0)}%</div>
        </div>
      ),
    },
    {
      key: 'paidAmount',
      header: 'Paid',
      width: '7rem',
      align: 'right',
      accessor: (s) => s.paidAmount,
      render: (s) => formatBDT(s.paidAmount),
    },
    {
      key: 'expiryDate',
      header: 'Start / Expiry',
      width: '7.5rem',
      align: 'right',
      accessor: (s) => s.expiryDate ?? s.proposedDate,
      render: (s) => (
        <div className="text-[11px] text-slate-600">
          <div>{formatDate(s.startDate ?? s.proposedDate)}</div>
          <div className="text-slate-400">to {formatDate(s.expiryDate)}</div>
        </div>
      ),
    },
    { key: 'assignedRm', header: 'RM', width: '7rem', accessor: (s) => refs.rmName(loanById.get(s.loanId)?.rmId), render: (s) => <span className="line-clamp-2 text-[11px]">{loanById.get(s.loanId)?.rmId ? refs.rmName(loanById.get(s.loanId)?.rmId) : 'Unassigned'}</span> },
    { key: 'status', header: 'Status', width: '6.75rem', render: (s) => <StatusBadge status={s.status} /> },
  ];

  const listFilters: FilterDef<Settlement>[] = [
    { key: 'status', label: 'Status', options: toOptions(STATUSES), accessor: (s) => s.status },
    { key: 'settlementType', label: 'Type', options: toOptions(TYPES), accessor: (s) => s.settlementType ?? 'NPL' },
    assignedRmFilter(refs.rms.values(), (s) => loanById.get(s.loanId)?.rmId),
  ];

  const rowActionButtons = (s: Settlement) => (
    <div className="flex flex-wrap items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
      <button className="btn btn-ghost px-2 py-1 text-[11px]" title="Inspect details" onClick={() => setInspectId(s.id)}>
        <Eye size={13} /> Details
      </button>
      {s.status === 'Draft' && canPropose && (
        <button
          className="btn btn-ghost px-2 py-1 text-[11px] text-navy-700"
          onClick={() => {
            try {
              submitDraftSettlement(s.id);
              toast.success('Submitted for approval', s.id);
            } catch (e) {
              toast.error('Submit blocked', (e as Error).message);
            }
          }}
        >
          <Send size={13} /> Submit
        </button>
      )}
      {s.status === 'Proposed' && canApprove && (
        <button
          className="btn btn-ghost px-2 py-1 text-[11px] text-sky-700"
          onClick={() =>
            void handleMove(s, 'Branch Approved', {
              title: 'Branch Approve Settlement?',
              message: `Forward ${s.id} (${formatBDT(s.finalSettlementAmount ?? s.settlementAmount)}) to Head Office final approval?`,
              confirmLabel: 'Branch Approve',
            })
          }
        >
          <CheckCircle2 size={13} /> Branch
        </button>
      )}
      {s.status === 'Branch Approved' && canApprove && (
        <button
          className="btn btn-ghost px-2 py-1 text-[11px] text-emerald-700"
          onClick={() =>
            void handleMove(s, 'Approved', {
              title: 'Final Approve Settlement?',
              message: `Approve ${s.id} (${formatBDT(s.finalSettlementAmount ?? s.settlementAmount)})? Original loan balance remains unchanged until simulated payment.`,
              confirmLabel: 'Final Approve',
            })
          }
        >
          <CheckCheck size={13} /> Approve
        </button>
      )}
      {(s.status === 'Proposed' || s.status === 'Branch Approved') && canApprove && (
        <button
          className="btn btn-ghost px-2 py-1 text-[11px] text-red-600"
          onClick={() =>
            void handleMove(s, 'Rejected', {
              title: 'Reject Settlement Proposal?',
              message: `Reject ${s.id}?`,
              confirmLabel: 'Reject',
              danger: true,
              required: true,
            })
          }
        >
          <XCircle size={13} /> Reject
        </button>
      )}
      {(s.status === 'Approved' || s.status === 'Partially Paid') && (
        <button className="btn btn-ghost px-2 py-1 text-[11px] text-emerald-700" onClick={() => setPaying(s)}>
          <Banknote size={13} /> Pay
        </button>
      )}
      <button className="btn btn-ghost px-2 py-1 text-[11px]" title="Printable summary" onClick={() => setPrinting(s)}>
        <Printer size={13} />
      </button>
    </div>
  );

  const dashboardPanel = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active / Draft Proposals" value={stats.active.length} hint={formatBDT(stats.active.reduce((a, s) => a + (s.finalSettlementAmount ?? s.settlementAmount), 0))} icon={FileSignature} accent="amber" />
        <StatCard label="Settled Accounts" value={stats.settled.length} hint={`${settlements.filter((s) => s.settlementType === 'Write-Off').length} Write-Off · ${settlements.filter((s) => (s.settlementType ?? 'NPL') === 'NPL').length} NPL`} icon={ShieldCheck} accent="emerald" />
        <StatCard label="Collected via Settlements" value={formatBDTCompact(stats.collected)} icon={Banknote} accent="navy" />
        <StatCard label="Waivers on Settled" value={formatBDTCompact(stats.waived)} hint={`${stats.eligible} DF/BL accounts without open proposal`} icon={Percent} accent="violet" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DonutChartCard
          title="Proposals by Workflow Status"
          data={STATUSES.map((st) => ({ name: st, value: settlements.filter((x) => x.status === st).length })).filter((x) => x.value > 0)}
        />
        <BarChartCard
          title="Outstanding vs Final Settlement vs Paid"
          subtitle="Latest proposals (NPL & Write-Off)"
          data={settlements
            .filter((s) => s.status !== 'Rejected')
            .slice(-8)
            .map((s) => ({
              name: s.id,
              Outstanding: s.outstandingAtProposal,
              Settlement: s.finalSettlementAmount ?? s.settlementAmount,
              Paid: s.paidAmount,
            }))}
          xKey="name"
          valueFormatter={currencyFmt}
          series={[
            { key: 'Outstanding', label: 'Outstanding', color: '#94a3b8' },
            { key: 'Settlement', label: 'Settlement', color: '#173a74' },
            { key: 'Paid', label: 'Paid', color: '#10b981' },
          ]}
        />
      </div>
    </div>
  );

  const listPanel = (
    <DataTable
      data={settlements}
      columns={columns}
      filters={listFilters}
      dateFilter={{ label: 'Proposed Date', accessor: (s) => s.proposedDate }}
      exportName="settlement_proposals"
      exportModule="Settlement Management"
      defaultSort={{ key: 'proposedDate', dir: 'desc' }}
      onRowClick={(s) => setInspectId(s.id)}
      actions={rowActionButtons}
      actionsWidth="14rem"
    />
  );

  const workflowData = useMemo(
    () => settlements.filter((s) => ['Draft', 'Proposed', 'Branch Approved', 'Approved', 'Partially Paid'].includes(s.status)),
    [settlements],
  );

  const workflowPanel = (
    <div className="space-y-4">
      <div className="card border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
        <strong>Approval & Payment Workflow:</strong> <code>Draft</code> → <code>Proposed</code> → <code>Branch Approved</code> → <code>Approved</code> → <code>Partially Paid</code> / <code>Settled</code>. Step back one stage returns a proposal to its previous status. A reason is required, and the change is written to the audit log.
        {!canApprove && ' (Approval controls require Supervisor / Head Office / Admin role.)'}
      </div>
      <DataTable<Settlement>
        data={workflowData}
        columns={columns}
        filters={listFilters}
        exportName="settlement_approval_workflow"
        exportModule="Settlement Management"
        onRowClick={(s) => setInspectId(s.id)}
        actions={rowActionButtons}
        actionsWidth="14rem"
      />
    </div>
  );

  const detailsPanel = detailTarget ? (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-500">Select Settlement Proposal</label>
          <SearchableSelect
            className="h-9 min-w-[300px]"
            allowEmpty={false}
            value={detailTarget.id}
            onChange={setDetailTabId}
            options={settlements.map((s) => ({
              value: s.id,
              label: `${s.id} · ${loanById.get(s.loanId)?.accountNo ?? s.loanId} (${s.settlementType ?? 'NPL'} · ${s.status})`,
            }))}
            placeholder="Select settlement…"
          />
        </div>
        <div className="text-xs text-slate-500">
          Minimum recovery threshold: <strong className="text-navy-800">{minPct}%</strong>
        </div>
      </div>

      <div className="card p-4">
        <SettlementSummaryContent
          s={detailTarget}
          loan={loanById.get(detailTarget.loanId)}
          customer={custById.get(loanById.get(detailTarget.loanId)?.customerId ?? '')}
          onPayClick={() => setPaying(detailTarget)}
          onPrintClick={() => setPrinting(detailTarget)}
        />
      </div>
    </div>
  ) : (
    <div className="card p-6 text-center text-xs text-slate-400">No settlement records found.</div>
  );

  const payingLoan = paying ? loanById.get(paying.loanId) : undefined;
  const payingRemaining = paying ? Math.max(0, (paying.finalSettlementAmount ?? paying.settlementAmount) - paying.paidAmount) : 0;

  return (
    <ModulePage
      moduleKey="settlement"
      actions={
        <button className="btn btn-primary text-xs" onClick={() => setSearchParams({ tab: 'create' }, { replace: true })}>
          <FilePlus2 size={14} /> Create Settlement
        </button>
      }
    >
      <Banner tone="info" title="Balance Protection Rule:" className="mb-3" dismissKey="settlement-balance-protection">
        Creating or approving a settlement proposal does <strong>not</strong> modify the original CBS loan balance. Only a separately recorded <strong>Simulated Payment</strong> posts a recovery entry and updates loan balances.
      </Banner>

      <TabbedPanels
        tabs={[
          { key: 'dashboard', label: 'Settlement Dashboard', icon: LayoutDashboard },
          { key: 'list', label: 'Settlement Proposal List', icon: ListChecks, count: settlements.length },
          { key: 'create', label: 'Create Settlement', icon: FilePlus2 },
          { key: 'calculator', label: 'Settlement Calculator', icon: Calculator },
          { key: 'details', label: 'Settlement Details', icon: Eye },
          { key: 'workflow', label: 'Approval Workflow', icon: Handshake, count: workflowData.length },
        ]}
        panels={{
          dashboard: dashboardPanel,
          list: listPanel,
          create: (
            <SettlementCalculatorForm
              mode="create"
              loans={loans}
              customerNameOf={(id) => custById.get(id)?.name ?? id}
              existingLoanIds={openLoanIds}
              onCreated={(newId) => {
                setDetailTabId(newId);
                setSearchParams({ tab: 'details' }, { replace: true });
              }}
            />
          ),
          calculator: (
            <SettlementCalculatorForm
              mode="calculator"
              loans={loans}
              customerNameOf={(id) => custById.get(id)?.name ?? id}
              existingLoanIds={openLoanIds}
              onCreated={(newId) => {
                setDetailTabId(newId);
                setSearchParams({ tab: 'details' }, { replace: true });
              }}
            />
          ),
          details: detailsPanel,
          workflow: workflowPanel,
        }}
      />

      <SettlementDetailDrawer
        settlement={inspecting}
        loan={inspecting ? loanById.get(inspecting.loanId) : undefined}
        customer={inspecting ? custById.get(loanById.get(inspecting.loanId)?.customerId ?? '') : undefined}
        onClose={() => setInspectId(null)}
      />

      {paying && (
        <FormModal
          open={!!paying}
          title="Record Simulated Settlement Payment"
          subtitle={`${paying.id} · ${payingLoan?.accountNo ?? paying.loanId} · Remaining: ${formatBDT(payingRemaining)}`}
          size="md"
          submitLabel="Post Simulated Payment"
          fields={[
            { name: 'amount', label: 'Payment Amount (৳)', type: 'number', required: true, min: 1, max: payingRemaining, prefix: '৳', format: 'currency' },
            { name: 'date', label: 'Payment Date', type: 'date', required: true, validate: (v) => (v > todayISO() ? 'Cannot be in the future' : undefined) },
            { name: 'mode', label: 'Payment Mode', type: 'select', required: true, options: toOptions([...MODES]) },
            { name: 'reference', label: 'Receipt / Reference #', type: 'text', required: true },
            { name: 'remarks', label: 'Remarks', type: 'textarea' },
          ]}
          defaultValues={{ amount: payingRemaining, date: todayISO(), mode: 'Bank Transfer', reference: `SETTLE-${paying.id}` }}
          onClose={() => setPaying(null)}
          onSubmit={(v) => {
            try {
              const res = recordSettlementPayment(
                paying.id,
                Number(v.amount),
                String(v.date),
                v.mode as (typeof MODES)[number],
                String(v.reference),
                String(v.remarks ?? ''),
              );
              toast.success(
                res.done ? 'Settlement fully paid & loan settled' : 'Simulated payment recorded',
                `${paying.id} · Paid ${formatBDT(res.settlement.paidAmount)}`,
              );
              setPaying(null);
            } catch (err) {
              toast.error('Payment error', err instanceof Error ? err.message : 'Invalid payment');
            }
          }}
        />
      )}

      <PrintableSummaryModal
        open={!!printing}
        s={printing}
        loan={printing ? loanById.get(printing.loanId) : undefined}
        customer={printing ? custById.get(loanById.get(printing.loanId)?.customerId ?? '') : undefined}
        onClose={() => setPrinting(null)}
      />
    </ModulePage>
  );
}

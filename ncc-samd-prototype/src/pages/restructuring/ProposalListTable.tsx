import { useMemo, useState } from 'react';
import { Eye, FileText, Pencil, Plus, RefreshCcw, Send, Undo2 } from 'lucide-react';
import type { ProposalType, Restructuring } from '../../types';
import { DataTable, type Column, type FilterDef } from '../../components/tables/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/modals/Modal';
import { KV, useAct } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { PROPOSAL_STATUSES } from '../../services/restructuringEngine';
import { reopenProposal, submitProposal } from '../../services/restructuringOps';
import { formatBDT, formatDate } from '../../utils/format';
import { toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';
import { ProposalForm } from './ProposalForm';

interface ProposalListTableProps {
  proposalType: ProposalType;
  onCreateClick?: () => void;
  onOpenMemo: (proposalId: string) => void;
  createLabel?: string;
}

export function ProposalListTable({
  proposalType,
  onCreateClick,
  onOpenMemo,
  createLabel,
}: ProposalListTableProps) {
  const proposals = useCollection('restructurings');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const refs = useRefs();
  const confirm = useConfirm();
  const act = useAct();
  const { can } = useAuth();
  const canPropose = can('restructuring', 'create') || can('restructuring', 'edit');

  const [viewing, setViewing] = useState<Restructuring | null>(null);
  const [editing, setEditing] = useState<Restructuring | null>(null);

  const loanMap = useMemo(() => new Map(loans.map((l) => [l.id, l])), [loans]);
  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const rows = useMemo(
    () =>
      proposals
        .filter((p) => p.type === proposalType)
        .sort((a, b) => (a.requestDate < b.requestDate ? 1 : -1)),
    [proposals, proposalType],
  );

  const columns: Column<Restructuring>[] = [
    {
      key: 'id',
      header: 'Proposal / Memo',
      accessor: (r) => `${r.id} ${r.memoRef ?? ''}`,
      render: (r) => (
        <div>
          <div className="font-semibold text-navy-900">{r.id}</div>
          <div className="text-[10px] text-slate-400">{r.memoRef ?? 'Draft Memo'}</div>
        </div>
      ),
    },
    {
      key: 'borrower',
      header: 'Loan Account & Borrower',
      accessor: (r) => `${refs.loanAccount(r.loanId)} ${refs.loanCustomer(r.loanId)}`,
      render: (r) => {
        const loan = loanMap.get(r.loanId);
        const cust = loan ? custMap.get(loan.customerId) : undefined;
        return (
          <div>
            <div className="font-medium text-navy-800">{loan?.accountNo ?? r.loanId}</div>
            <div className="text-[11px] text-slate-500">
              {cust?.name ?? refs.loanCustomer(r.loanId)} ({cust?.cif ?? '—'})
            </div>
          </div>
        );
      },
    },
    {
      key: 'existingOutstanding',
      header: 'Existing Outstanding',
      align: 'right',
      accessor: (r) => r.existingOutstanding ?? loanMap.get(r.loanId)?.outstanding ?? 0,
      render: (r) => formatBDT(r.existingOutstanding ?? loanMap.get(r.loanId)?.outstanding ?? 0),
    },
    {
      key: 'downPayment',
      header: 'Down Payment',
      align: 'right',
      accessor: (r) => r.downPaymentPct,
      render: (r) => {
        const base = r.existingOutstanding ?? loanMap.get(r.loanId)?.outstanding ?? 0;
        const amt = r.downPaymentAmount ?? Math.round((base * r.downPaymentPct) / 100);
        return (
          <div className="text-right">
            <div className="font-medium">{formatBDT(amt)}</div>
            <div className="text-[10px] text-slate-400">{r.downPaymentPct}%</div>
          </div>
        );
      },
    },
    {
      key: 'grace',
      header: 'Grace & Treatment',
      accessor: (r) => r.gracePeriodMonths ?? 0,
      render: (r) => (
        <div className="text-xs">
          <div>{r.gracePeriodMonths ?? 0} mo {r.gracePeriodExpiryDate ? `(${formatDate(r.gracePeriodExpiryDate)})` : ''}</div>
          <div className="text-[10px] text-slate-500">{r.graceInterestTreatment ?? 'Capitalised'}</div>
        </div>
      ),
    },
    ...(proposalType === 'Restructuring'
      ? [
          {
            key: 'newDisbursement',
            header: 'New Disb.',
            align: 'right' as const,
            accessor: (r: Restructuring) => r.newDisbursementAmount ?? 0,
            render: (r: Restructuring) => (r.newDisbursementAmount ? formatBDT(r.newDisbursementAmount) : '—'),
          },
        ]
      : proposalType === 'OTS / Compromise'
        ? [
            {
              key: 'otsOffer',
              header: 'OTS Offer / Waiver',
              align: 'right' as const,
              accessor: (r: Restructuring) => r.otsOfferAmount ?? 0,
              render: (r: Restructuring) => (
                <div className="text-right">
                  <div className="font-semibold text-teal-800">{formatBDT(r.otsOfferAmount ?? 0)}</div>
                  <div className="text-[10px] text-amber-700">Waiver {formatBDT(r.otsWaiverAmount ?? 0)}</div>
                </div>
              ),
            },
          ]
        : []),
    {
      key: 'terms',
      header: 'Rate / Tenure / EMI',
      accessor: (r) => r.newEmi,
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-navy-900">{formatBDT(r.newEmi)} / mo</div>
          <div className="text-[10px] text-slate-500">
            {r.newTenureMonths} mo @ {r.newInterestRate}% · Cycle #{r.rescheduleCount ?? 1}
          </div>
        </div>
      ),
    },
    {
      key: 'adjustmentDate',
      header: 'Adjustment Date',
      accessor: (r) => r.adjustmentDate ?? r.requestDate,
      render: (r) => formatDate(r.adjustmentDate ?? r.requestDate),
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (r) => r.status,
      render: (r) => (
        <div className="flex flex-col items-start gap-0.5">
          <StatusBadge status={r.status} />
          <span className="text-[9px] uppercase tracking-wide text-amber-700">Simulated</span>
        </div>
      ),
    },
  ];

  const filters: FilterDef<Restructuring>[] = [
    { key: 'status', label: 'Status', options: toOptions(PROPOSAL_STATUSES), accessor: (r) => r.status },
    assignedRmFilter(refs.rms.values(), (r) => loanMap.get(r.loanId)?.rmId),
  ];

  return (
    <div className="space-y-4">
      <DataTable<Restructuring>
        data={rows}
        columns={columns}
        filters={filters}
        exportName={`${proposalType.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_proposals`}
        exportModule="Rescheduling & Restructuring"
        searchPlaceholder="Search by proposal ID, borrower, loan account, memo ref or remarks…"
        searchText={(r) => `${r.id} ${r.memoRef ?? ''} ${refs.loanAccount(r.loanId)} ${refs.loanCustomer(r.loanId)} ${r.proposedTerms ?? ''} ${r.remarks ?? r.reason}`}
        onRowClick={(r) => setViewing(r)}
        toolbar={
          onCreateClick ? (
            <button className="btn btn-primary btn-sm" onClick={onCreateClick}>
              <Plus size={14} /> {createLabel ?? `Create ${proposalType} Proposal`}
            </button>
          ) : undefined
        }
        actions={(r) => (
          <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <button className="btn-icon" title="Inspect details" onClick={() => setViewing(r)}>
              <Eye size={15} />
            </button>
            <button className="btn-icon" title="Preview memo" onClick={() => onOpenMemo(r.id)}>
              <FileText size={15} />
            </button>
            {['Draft', 'Rejected'].includes(r.status) && canPropose && (
              <button className="btn-icon" title="Edit proposal" onClick={() => setEditing(r)}>
                <Pencil size={15} />
              </button>
            )}
            {r.status === 'Draft' && canPropose && (
              <button
                className="btn-icon text-navy-700"
                title="Submit for supervisor approval"
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Submit proposal for supervisor approval?',
                    message: `${r.id} (${refs.loanAccount(r.loanId)}) will move to Under Review. Original loan balance remains untouched.`,
                    confirmLabel: 'Submit',
                  });
                  if (ok === null) return;
                  act(() => submitProposal(r.id), 'Proposal submitted for supervisor approval');
                }}
              >
                <Send size={15} />
              </button>
            )}
            {r.status === 'Rejected' && canPropose && (
              <button
                className="btn-icon"
                title="Re-open as Draft"
                onClick={() => act(() => reopenProposal(r.id), 'Proposal re-opened as Draft')}
              >
                <RefreshCcw size={15} />
              </button>
            )}
          </div>
        )}
      />

      {/* Detail Inspection Modal */}
      <Modal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing ? `${viewing.type} Proposal — ${viewing.id}` : ''}
        subtitle={viewing ? `${refs.loanLabel(viewing.loanId)} · Memo ${viewing.memoRef ?? 'Pending'} · Simulated` : ''}
        size="lg"
        footer={
          viewing && (
            <div className="flex gap-2">
              <button className="btn btn-secondary" onClick={() => setViewing(null)}>
                Close
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const id = viewing.id;
                  setViewing(null);
                  onOpenMemo(id);
                }}
              >
                <FileText size={14} /> Open Memo Preview
              </button>
            </div>
          )
        }
      >
        {viewing && (() => {
          const loan = loanMap.get(viewing.loanId);
          const cust = loan ? custMap.get(loan.customerId) : undefined;
          const existing = viewing.existingOutstanding ?? loan?.outstanding ?? 0;
          const downAmt = viewing.downPaymentAmount ?? Math.round((existing * viewing.downPaymentPct) / 100);
          return (
            <div className="space-y-3">
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <b>Simulated Record:</b> Original loan balance ({formatBDT(loan?.outstanding ?? existing)}) is preserved unchanged.
              </div>
              <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                <KV label="Loan Account" value={loan?.accountNo ?? viewing.loanId} />
                <KV label="Borrower & CIF" value={`${cust?.name ?? '—'} (${cust?.cif ?? '—'})`} />
                <KV label="Proposal Type" value={viewing.type} />
                <KV label="Status" value={<StatusBadge status={viewing.status} />} />
                <KV label="Existing Outstanding" value={formatBDT(existing)} />
                <KV label="Adjustment Date" value={formatDate(viewing.adjustmentDate ?? viewing.requestDate)} />
                <KV label="Grace Period" value={`${viewing.gracePeriodMonths ?? 0} months`} />
                <KV label="Grace Period Expiry" value={formatDate(viewing.gracePeriodExpiryDate)} />
                <KV label="Grace Interest Treatment" value={viewing.graceInterestTreatment ?? 'Capitalised'} />
                <KV label="New Disbursement Amount" value={formatBDT(viewing.newDisbursementAmount ?? 0)} />
                <KV label="Rescheduling Times" value={`Attempt #${viewing.rescheduleCount ?? 1}`} />
                <KV label="Down Payment" value={`${formatBDT(downAmt)} (${viewing.downPaymentPct}%)`} />
                <KV label="Interest Rate & Tenure" value={`${viewing.newInterestRate}% p.a. · ${viewing.newTenureMonths} months`} />
                <KV label="Installment Amount (EMI)" value={formatBDT(viewing.newEmi)} />
                {viewing.type === 'OTS / Compromise' && (
                  <>
                    <KV label="OTS Offer Amount" value={formatBDT(viewing.otsOfferAmount ?? 0)} />
                    <KV label="OTS Waiver" value={formatBDT(viewing.otsWaiverAmount ?? 0)} />
                  </>
                )}
                <KV label="Approver / Decision" value={viewing.approver ? `${viewing.approver} (${viewing.approvalRemarks ?? '—'})` : 'Pending supervisor decision'} />
              </div>
              <div className="rounded-lg bg-slate-50 p-3 text-xs">
                <div className="font-semibold text-slate-700">Proposed Terms</div>
                <p className="mt-0.5 text-slate-600">{viewing.proposedTerms ?? viewing.reason}</p>
                <div className="mt-2 font-semibold text-slate-700">Remarks</div>
                <p className="mt-0.5 text-slate-600">{viewing.remarks ?? viewing.reason}</p>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Edit Modal */}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? `Edit Proposal — ${editing.id}` : ''}
        size="xl"
      >
        {editing && (
          <ProposalForm
            defaultType={editing.type}
            existing={editing}
            onSaved={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
        )}
      </Modal>
    </div>
  );
}

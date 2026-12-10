import { useMemo, useState } from 'react';
import { CheckCircle2, FileText, Play, RefreshCcw, Send, Undo2, XCircle } from 'lucide-react';
import type { Restructuring } from '../../types';
import { DataTable, type Column } from '../../components/tables/DataTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/modals/Modal';
import { Banner, KV, useAct, useCan } from '../../components/rm/ui';
import { useCollection, useRefs } from '../../hooks/useData';
import { useConfirm } from '../../hooks/useConfirm';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import {
  approveProposal,
  rejectProposal,
  reopenProposal,
  simulateImplementProposal,
  submitProposal,
} from '../../services/restructuringOps';
import { formatBDT, formatDate } from '../../utils/format';
import { assignedRmFilter } from '../../utils/rmFilter';

type QueueFilter = 'Under Review' | 'Approved' | 'Draft' | 'Implemented' | 'Rejected' | 'All';

export function ApprovalQueueTab({ onOpenMemo }: { onOpenMemo: (id: string) => void }) {
  const proposals = useCollection('restructurings');
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const refs = useRefs();
  const confirm = useConfirm();
  const act = useAct();
  const stepBack = useStepBack();
  const can = useCan();
  const canPropose = can('restructuring', 'create') || can('restructuring', 'edit');
  const canApprove = can('restructuring', 'approve');

  const [statusFilter, setStatusFilter] = useState<QueueFilter>('Under Review');
  const [inspecting, setInspecting] = useState<Restructuring | null>(null);

  const loanMap = useMemo(() => new Map(loans.map((l) => [l.id, l])), [loans]);
  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const counts = useMemo(() => {
    const c: Record<QueueFilter, number> = {
      'Under Review': 0,
      Approved: 0,
      Draft: 0,
      Implemented: 0,
      Rejected: 0,
      All: proposals.length,
    };
    proposals.forEach((p) => {
      c[p.status] += 1;
    });
    return c;
  }, [proposals]);

  const visible = useMemo(
    () =>
      proposals
        .filter((p) => (statusFilter === 'All' ? true : p.status === statusFilter))
        .sort((a, b) => (a.requestDate < b.requestDate ? 1 : -1)),
    [proposals, statusFilter],
  );

  const handleSubmit = async (r: Restructuring) => {
    const res = await confirm({
      title: `Submit ${r.id} for Supervisor Approval?`,
      message: `${r.type} proposal on ${refs.loanAccount(r.loanId)} moves to Under Review. Original loan balance remains untouched.`,
      confirmLabel: 'Submit',
      remarks: { label: 'Submission remarks (optional)', required: false },
    });
    if (res === null) return;
    act(() => submitProposal(r.id, res), 'Proposal submitted to supervisor queue');
  };

  const handleApprove = async (r: Restructuring) => {
    const res = await confirm({
      title: `Approve ${r.type} Proposal (${r.id})?`,
      message: `Supervisor approval marks ${r.id} as Approved (Simulated) and stamps credit memo ${r.memoRef ?? ''}. Original loan balance is NOT altered.`,
      confirmLabel: 'Approve (Simulated)',
      remarks: { label: 'Supervisor approval remarks', required: true, placeholder: 'Approved by / Credit Committee subject to down-payment clearance…' },
    });
    if (res === null) return;
    act(() => approveProposal(r.id, res), 'Proposal approved (Simulated — original loan balance preserved)');
  };

  const handleReject = async (r: Restructuring) => {
    const res = await confirm({
      title: `Reject ${r.type} Proposal (${r.id})?`,
      message: `Provide rejection reasons for audit log.`,
      confirmLabel: 'Reject Proposal',
      danger: true,
      remarks: { label: 'Rejection reason', required: true },
    });
    if (res === null) return;
    act(() => rejectProposal(r.id, res), 'Proposal rejected');
  };

  const handleSimulateImplement = async (r: Restructuring) => {
    const loan = loanMap.get(r.loanId);
    const res = await confirm({
      title: `Simulate Execution for ${r.id}?`,
      message: `Marks proposal ${r.id} as Implemented (Simulated) and finalises the credit memo. IMPORTANT: Original loan ledger balance (${formatBDT(loan?.outstanding ?? r.existingOutstanding ?? 0)}) will NOT be modified.`,
      confirmLabel: 'Mark Implemented (Simulated)',
      remarks: { label: 'Simulated execution note (optional)', required: false },
    });
    if (res === null) return;
    act(() => simulateImplementProposal(r.id, res), 'Simulated execution recorded — original loan balance untouched');
  };

  const columns: Column<Restructuring>[] = [
    {
      key: 'id',
      header: 'Proposal / Type',
      accessor: (r) => `${r.id} ${r.type}`,
      render: (r) => (
        <div>
          <div className="font-semibold text-navy-900">{r.id}</div>
          <StatusBadge status={r.type} />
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
            <div className="text-[11px] text-slate-500">{cust?.name ?? '—'} ({cust?.cif ?? '—'})</div>
          </div>
        );
      },
    },
    {
      key: 'existing',
      header: 'Original Outstanding',
      align: 'right',
      accessor: (r) => r.existingOutstanding ?? loanMap.get(r.loanId)?.outstanding ?? 0,
      render: (r) => (
        <div className="text-right">
          <div className="font-medium">{formatBDT(r.existingOutstanding ?? loanMap.get(r.loanId)?.outstanding ?? 0)}</div>
          <div className="text-[10px] text-slate-400">Preserved untouched</div>
        </div>
      ),
    },
    {
      key: 'proposed',
      header: 'Proposed Structure',
      accessor: (r) => r.newEmi,
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-navy-900">
            DP {r.downPaymentPct}% ({formatBDT(r.downPaymentAmount ?? 0)}) · EMI {formatBDT(r.newEmi)}
          </div>
          <div className="text-[10px] text-slate-500">
            {r.newTenureMonths}m @ {r.newInterestRate}% · Grace {r.gracePeriodMonths ?? 0}m ({r.graceInterestTreatment ?? 'Capitalised'})
          </div>
        </div>
      ),
    },
    {
      key: 'requestDate',
      header: 'Requested / Adj.',
      accessor: (r) => r.requestDate,
      render: (r) => (
        <div className="text-xs">
          <div>Req: {formatDate(r.requestDate)}</div>
          <div className="text-[10px] text-slate-400">Adj: {formatDate(r.adjustmentDate ?? r.requestDate)}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      accessor: (r) => r.status,
      render: (r) => (
        <div>
          <StatusBadge status={r.status} />
          {r.approver && <div className="mt-0.5 text-[10px] text-slate-500">By {r.approver}</div>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Banner tone="info" title="Supervisor Approval Queue & Simulated Execution">
        Supervisors review pending Rescheduling, Restructuring and OTS proposals here. Approving, rejecting, or simulating implementation is persisted and audited while leaving the original loan ledger balance intact.
      </Banner>

      <div className="flex flex-wrap gap-1.5">
        {(['Under Review', 'Approved', 'Draft', 'Implemented', 'Rejected', 'All'] as QueueFilter[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setStatusFilter(k)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
              statusFilter === k ? 'border-navy-700 bg-navy-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {k} ({counts[k]})
          </button>
        ))}
      </div>

      <DataTable<Restructuring>
        data={visible}
        columns={columns}
        filters={[assignedRmFilter(refs.rms.values(), (r) => loanMap.get(r.loanId)?.rmId)]}
        exportName="restructuring_approval_queue"
        exportModule="Rescheduling & Restructuring"
        searchPlaceholder="Search approval queue by ID, borrower, loan account or memo…"
        searchText={(r) => `${r.id} ${r.type} ${r.memoRef ?? ''} ${refs.loanAccount(r.loanId)} ${refs.loanCustomer(r.loanId)} ${r.approvalRemarks ?? ''}`}
        onRowClick={(r) => setInspecting(r)}
        actions={(r) => (
          <div className="flex flex-wrap justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            {r.status === 'Draft' && canPropose && (
              <button className="btn btn-secondary btn-sm" onClick={() => void handleSubmit(r)}>
                <Send size={13} /> Submit
              </button>
            )}
            {r.status === 'Under Review' && canApprove && (
              <>
                <button className="btn btn-primary btn-sm" onClick={() => void handleApprove(r)}>
                  <CheckCircle2 size={13} /> Approve
                </button>
                <button className="btn btn-danger btn-sm" onClick={() => void handleReject(r)}>
                  <XCircle size={13} /> Reject
                </button>
              </>
            )}
            {r.status === 'Approved' && canApprove && (
              <button className="btn btn-primary btn-sm" onClick={() => void handleSimulateImplement(r)}>
                <Play size={13} /> Simulate Execution
              </button>
            )}
            {r.status === 'Rejected' && canPropose && (
              <button className="btn btn-secondary btn-sm" onClick={() => act(() => reopenProposal(r.id), 'Proposal re-opened as Draft')}>
                <RefreshCcw size={13} /> Re-open
              </button>
            )}
            {describeStepBack('restructuring', r.id) && (
              <button className="btn btn-secondary btn-sm" title="Step back one stage" onClick={() => void stepBack('restructuring', r.id, r.id)}>
                <Undo2 size={13} /> Step back
              </button>
            )}
            <button className="btn-icon" title="Open memo preview" onClick={() => onOpenMemo(r.id)}>
              <FileText size={15} />
            </button>
          </div>
        )}
        actionsWidth="16rem"
      />

      {/* Side-by-side comparison modal */}
      <Modal
        open={!!inspecting}
        onClose={() => setInspecting(null)}
        title={inspecting ? `Supervisor Review — ${inspecting.id} (${inspecting.type})` : ''}
        subtitle={inspecting ? `${refs.loanLabel(inspecting.loanId)} · Simulated` : ''}
        size="lg"
        footer={
          inspecting && (
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-secondary" onClick={() => setInspecting(null)}>
                Close
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => {
                  const id = inspecting.id;
                  setInspecting(null);
                  onOpenMemo(id);
                }}
              >
                <FileText size={14} /> Memo Preview
              </button>
              {inspecting.status === 'Under Review' && canApprove && (
                <>
                  <button
                    className="btn btn-danger"
                    onClick={() => {
                      const target = inspecting;
                      setInspecting(null);
                      void handleReject(target);
                    }}
                  >
                    Reject
                  </button>
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      const target = inspecting;
                      setInspecting(null);
                      void handleApprove(target);
                    }}
                  >
                    Approve (Simulated)
                  </button>
                </>
              )}
              {inspecting.status === 'Approved' && canApprove && (
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    const target = inspecting;
                    setInspecting(null);
                    void handleSimulateImplement(target);
                  }}
                >
                  Simulate Execution
                </button>
              )}
            </div>
          )
        }
      >
        {inspecting && (() => {
          const loan = loanMap.get(inspecting.loanId);
          return (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="section-title mb-2">Current Original Loan (Preserved)</div>
                <KV label="Account No" value={loan?.accountNo ?? inspecting.loanId} />
                <KV label="Original Outstanding" value={formatBDT(loan?.outstanding ?? 0)} />
                <KV label="Current Tenure / Rate" value={loan ? `${loan.tenureMonths} mo @ ${loan.interestRate}%` : '—'} />
                <KV label="Current EMI" value={loan ? formatBDT(loan.emi) : '—'} />
                <KV label="DPD / Classification" value={loan ? `${loan.dpd} DPD (${loan.classification})` : '—'} />
              </div>
              <div className="rounded-lg border border-navy-200 bg-navy-50/40 p-3">
                <div className="section-title mb-2">Proposed Terms (Simulated)</div>
                <KV label="Down Payment" value={`${formatBDT(inspecting.downPaymentAmount ?? 0)} (${inspecting.downPaymentPct}%)`} />
                <KV label="Proposed Tenure / Rate" value={`${inspecting.newTenureMonths} mo @ ${inspecting.newInterestRate}%`} />
                <KV label="Proposed Installment" value={formatBDT(inspecting.newEmi)} />
                <KV label="Grace & Treatment" value={`${inspecting.gracePeriodMonths ?? 0} mo · ${inspecting.graceInterestTreatment ?? 'Capitalised'}`} />
                <KV label="New Disbursement" value={formatBDT(inspecting.newDisbursementAmount ?? 0)} />
                <KV label="Rescheduling Count" value={`#${inspecting.rescheduleCount ?? 1}`} />
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}

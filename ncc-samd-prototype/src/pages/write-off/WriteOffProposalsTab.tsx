import { Ban, CheckCircle2, Eye, RotateCcw, Send, Stamp, Undo2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { WriteOff } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { useCollection, useRefs } from '../../hooks/useData';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import { useStepBack } from '../../hooks/useStepBack';
import { useToast } from '../../hooks/useToast';
import { pushNotification } from '../../services/repository';
import { getAll, getItem } from '../../services/storage';
import { calculateWriteOffRecovery } from '../../services/business';
import { getParamNumber, getParamValue, getProvisionRate } from '../../services/derived';
import { describeStepBack } from '../../services/workflowBack';
import { advanceWriteOffStatus, executeWriteOffAccount } from '../../services/writeOffOps';
import { formatBDT, formatDate, todayISO } from '../../utils/format';
import { loanOptions, toOptions } from '../../utils/options';
import { assignedRmFilter } from '../../utils/rmFilter';

const STATUSES: WriteOff['status'][] = ['Proposed', 'Under Review', 'Approved', 'Written Off', 'Rejected'];
const REASONS = [
  'No recoverable assets',
  'Borrower untraceable',
  'Legal recovery exhausted',
  'Cost of recovery exceeds benefit',
  'Borrower deceased – no legal heir',
  'Business closed / insolvent',
];

const fields: FieldDef[] = [
  { name: 'loanId', label: 'Loan account', type: 'select', required: true, span: 2, options: () => loanOptions((l) => l.status !== 'Written Off' && l.status !== 'Closed' && l.status !== 'Settled'), disabled: (_v, isEdit) => isEdit },
  { name: 'proposedAmount', label: 'Proposed write-off amount', type: 'number', required: true, min: 1, prefix: '৳', format: 'currency', hint: 'Normally the loan outstanding at proposal date.' },
  { name: 'interestSuspense', label: 'Interest suspense held', type: 'number', required: true, min: 0, prefix: '৳', format: 'currency' },
  { name: 'provisionHeld', label: 'Provision held', type: 'number', min: 0, prefix: '৳', format: 'currency', hint: 'Leave blank to auto-calculate from classification provision rate.' },
  { name: 'targetRecoveryAmount', label: 'Post-WO recovery target', type: 'number', min: 0, prefix: '৳', format: 'currency', hint: 'Defaults to 30% of proposed write-off amount.' },
  { name: 'proposedDate', label: 'Proposal date', type: 'date', required: true },
  { name: 'reason', label: 'Reason for write-off', type: 'select', required: true, options: toOptions(REASONS), span: 2 },
  { name: 'boardRef', label: 'Board / committee reference', type: 'text', placeholder: 'e.g. BRC-2026/45' },
  { name: 'status', label: 'Workflow status', type: 'select', options: toOptions(STATUSES), format: 'status', hidden: () => true },
  { name: 'proposedBy', label: 'Proposed by', type: 'text', hidden: () => true },
  { name: 'approver', label: 'Reviewed / approved by', type: 'text', hidden: () => true },
  { name: 'approvalDate', label: 'Decision date', type: 'date', format: 'date', hidden: () => true },
  { name: 'approvalRemarks', label: 'Decision remarks', type: 'textarea', hidden: () => true },
];

export function WriteOffProposalsTab() {
  const refs = useRefs();
  const confirm = useConfirm();
  const stepBack = useStepBack();
  const toast = useToast();
  const { user, can } = useAuth();
  const actor = user?.name ?? 'User';
  const canPropose = can('write-off', 'create') || can('write-off', 'edit');
  const canApprove = can('write-off', 'approve');
  const recoveries = useCollection('recoveries');
  const navigate = useNavigate();

  const columns: Column<WriteOff>[] = [
    {
      key: 'loan',
      header: 'Loan / borrower',
      width: '11rem',
      accessor: (w) => `${refs.loanLabel(w.loanId)} ${w.id}`,
      render: (w) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-navy-800">{refs.loanAccount(w.loanId)}</div>
          <div className="truncate text-[11px] text-slate-500">
            {refs.loanCustomer(w.loanId)} · {w.id}
          </div>
        </div>
      ),
    },
    { key: 'proposedAmount', header: 'Amount', width: '7.5rem', align: 'right', accessor: (w) => w.proposedAmount, render: (w) => formatBDT(w.proposedAmount) },
    { key: 'provisionHeld', header: 'Provision', width: '7rem', align: 'right', accessor: (w) => w.provisionHeld, render: (w) => formatBDT(w.provisionHeld) },
    {
      key: 'postWoRecovery',
      header: 'Post-WO recovered',
      width: '8rem',
      align: 'right',
      accessor: (w) => calculateWriteOffRecovery(w, recoveries).recovered,
      render: (w) => {
        const r = calculateWriteOffRecovery(w, recoveries);
        return w.status === 'Written Off' ? `${formatBDT(r.recovered)} (${r.recoveryRate.toFixed(1)}%)` : '—';
      },
    },
    { key: 'reason', header: 'Reason', width: '12rem', render: (w) => <span className="line-clamp-2 text-[11px]">{w.reason}</span> },
    { key: 'proposedDate', header: 'Proposed', width: '7rem', align: 'right', accessor: (w) => w.proposedDate, render: (w) => formatDate(w.proposedDate) },
    { key: 'approver', header: 'Decision by', width: '8.5rem', accessor: (w) => w.approver ?? '', render: (w) => <span className="line-clamp-2">{w.approver ?? '—'}</span> },
    { key: 'assignedRm', header: 'RM', width: '7rem', accessor: (w) => refs.rmName(refs.loans.get(w.loanId)?.rmId), render: (w) => <span className="line-clamp-2 text-[11px]">{refs.loans.get(w.loanId)?.rmId ? refs.rmName(refs.loans.get(w.loanId)?.rmId) : 'Unassigned'}</span> },
    { key: 'status', header: 'Status', width: '6.75rem', render: (w) => <StatusBadge status={w.status} /> },
  ];

  const filters: FilterDef<WriteOff>[] = [
    { key: 'status', label: 'Status', options: toOptions(STATUSES), accessor: (w) => w.status },
    assignedRmFilter(refs.rms.values(), (w) => refs.loans.get(w.loanId)?.rmId),
  ];

  const move = async (
    w: WriteOff,
    status: WriteOff['status'],
    opts: { title: string; message: string; confirmLabel: string; requireRemarks?: boolean; danger?: boolean; action: string },
  ) => {
    const remarks = await confirm({
      title: opts.title,
      message: opts.message,
      confirmLabel: opts.confirmLabel,
      danger: opts.danger,
      remarks: { label: 'Remarks', required: opts.requireRemarks, placeholder: 'Enter decision remarks…' },
    });
    if (remarks === null) return false;
    try {
      advanceWriteOffStatus(w.id, status, remarks || undefined);
      return true;
    } catch (e) {
      toast.error('Action blocked', (e as Error).message);
      return false;
    }
  };

  return (
    <CrudView
      collection="write_offs"
      entityLabel="Write-off proposal"
      columns={columns}
      fields={fields}
      filters={filters}
      dateFilter={{ label: 'Proposed', accessor: (w) => w.proposedDate }}
      exportName="write_off_proposals"
      nameOf={(w) => `${w.id} – ${refs.loanAccount(w.loanId)}`}
      createLabel="New write-off proposal"
      modalSize="lg"
      defaultSort={{ key: 'proposedDate', dir: 'desc' }}
      defaults={() => ({ proposedDate: todayISO(), interestSuspense: 0 })}
      editGuard={(w) =>
        w.status === 'Written Off'
          ? 'Executed write-offs are locked'
          : w.status === 'Approved'
            ? 'Approved proposals are locked – use Execute write-off'
            : undefined
      }
      deleteGuard={(w) =>
        w.status === 'Written Off'
          ? 'Executed write-offs form part of the register and cannot be deleted'
          : undefined
      }
      prepare={(v, existing) => {
        const loan = getItem('loans', String(v.loanId ?? existing?.loanId));
        if (!loan) throw new Error('Select a valid loan.');
        const amount = Number(v.proposedAmount);
        if (!existing) {
          const min = getParamNumber('WO_MIN_DPD', 360);
          if (loan.dpd < min) {
            throw new Error(`Loan ${loan.accountNo} has ${loan.dpd} DPD; minimum ${min} DPD required (WO_MIN_DPD).`);
          }
          if (getAll('write_offs').some((x) => x.loanId === loan.id && x.status !== 'Rejected')) {
            throw new Error(`Loan ${loan.accountNo} already has an active write-off proposal.`);
          }
        }
        if (amount > loan.outstanding && !existing) {
          throw new Error(`Proposed amount exceeds loan outstanding (${formatBDT(loan.outstanding)}).`);
        }
        const provision =
          v.provisionHeld === undefined || v.provisionHeld === null || Number.isNaN(Number(v.provisionHeld))
            ? Math.round((amount * getProvisionRate(loan.classification)) / 100)
            : Number(v.provisionHeld);
        const targetRecoveryAmount =
          v.targetRecoveryAmount && Number(v.targetRecoveryAmount) > 0
            ? Number(v.targetRecoveryAmount)
            : Math.round(amount * 0.3);
        const base = { ...(v as Partial<WriteOff>), provisionHeld: provision, targetRecoveryAmount };
        return existing ? base : { ...base, status: 'Proposed' as const, proposedBy: actor };
      }}
      onCreated={(w) =>
        pushNotification({
          title: 'Write-off proposal raised',
          message: `${w.id} for ${refs.loanAccount(w.loanId)} (${formatBDT(w.proposedAmount)}) is Proposed — submit for Head Office review when ready.`,
          route: '/write-off?tab=proposals',
          source: 'Write-Off',
          type: 'Info',
        })
      }
      rowActions={[
        {
          label: 'Open Customer Profile',
          icon: <Eye size={15} />,
          onClick: (w) => navigate(`/write-off/customers/${w.id}`),
        },
        {
          label: 'Submit for review',
          icon: <Send size={15} />,
          hidden: (w) => w.status !== 'Proposed',
          disabledReason: () => (!canPropose ? 'Requires Create or Edit on Write-Off' : undefined),
          onClick: async (w) => {
            if (!canPropose) return toast.error('Not allowed', 'Requires Create or Edit on Write-Off');
            if (await move(w, 'Under Review', { title: 'Submit for committee review?', message: 'The proposal will move to Under Review for Head Office / Recovery Head decision.', confirmLabel: 'Submit', action: 'SUBMIT' })) {
              toast.success('Submitted for review', w.id);
            }
          },
        },
        {
          label: 'Approve…',
          icon: <CheckCircle2 size={15} className="text-emerald-600" />,
          hidden: (w) => w.status !== 'Under Review',
          disabledReason: (w) =>
            !canApprove
              ? 'Requires Approve permission on Write-Off (Recovery Head / Head Office / Admin)'
              : getParamValue('WO_FULL_PROVISION', 'true') === 'true' && w.provisionHeld < w.proposedAmount
                ? `Full provision required: held ${formatBDT(w.provisionHeld)} < ${formatBDT(w.proposedAmount)} (WO_FULL_PROVISION)`
                : undefined,
          onClick: async (w) => {
            if (!canApprove) return toast.error('Not allowed', 'Requires Approve permission on Write-Off');
            if (
              await move(w, 'Approved', {
                title: 'Approve write-off?',
                message: `${formatBDT(w.proposedAmount)} will be approved for write-off.`,
                confirmLabel: 'Approve',
                requireRemarks: true,
                action: 'APPROVE',
              })
            ) {
              toast.success('Proposal approved', w.id);
            }
          },
        },
        {
          label: 'Reject…',
          icon: <Ban size={15} />,
          danger: true,
          hidden: (w) => w.status !== 'Under Review',
          disabledReason: () =>
            !canApprove ? 'Requires Approve permission on Write-Off (Recovery Head / Head Office / Admin)' : undefined,
          onClick: async (w) => {
            if (!canApprove) return toast.error('Not allowed', 'Requires Approve permission on Write-Off');
            if (
              await move(w, 'Rejected', {
                title: 'Reject proposal?',
                message: 'Provide the reason for rejection.',
                confirmLabel: 'Reject',
                requireRemarks: true,
                danger: true,
                action: 'REJECT',
              })
            ) {
              toast.warning('Proposal rejected', w.id);
            }
          },
        },
        {
          label: 'Execute write-off',
          icon: <Stamp size={15} className="text-navy-700" />,
          hidden: (w) => w.status !== 'Approved',
          disabledReason: () =>
            !canApprove ? 'Requires Approve permission on Write-Off (Recovery Head / Head Office / Admin)' : undefined,
          onClick: async (w) => {
            if (!canApprove) return toast.error('Not allowed', 'Requires Approve permission on Write-Off');
            const loan = getItem('loans', w.loanId);
            if (!loan) return toast.error('Loan not found');
            const remarks = await confirm({
              title: 'Execute write-off?',
              message: `Loan ${loan.accountNo} will be marked Written Off and moved to the Write-Off Customer Register.`,
              confirmLabel: 'Execute write-off',
              danger: true,
              remarks: { label: 'Execution remarks' },
            });
            if (remarks === null) return;
            try {
              executeWriteOffAccount(w.id, remarks);
              toast.success('Write-off executed', `${loan.accountNo} moved to Written Off.`);
            } catch (e) {
              toast.error('Execution blocked', (e as Error).message);
            }
          },
        },
        {
          label: 'Step back one stage',
          icon: <Undo2 size={15} />,
          hidden: (w) => !describeStepBack('writeOff', w.id),
          disabledReason: () => (!canPropose && !canApprove ? 'Requires Edit or Approve on Write-Off' : undefined),
          onClick: (w) => void stepBack('writeOff', w.id, w.id),
        },
        {
          label: 'Re-open as proposal',
          icon: <RotateCcw size={15} />,
          hidden: (w) => w.status !== 'Rejected',
          disabledReason: () => (!canPropose ? 'Requires Create or Edit on Write-Off' : undefined),
          onClick: async (w) => {
            if (!canPropose) return toast.error('Not allowed', 'Requires Create or Edit on Write-Off');
            if (await move(w, 'Proposed', { title: 'Re-open proposal?', message: 'The proposal returns to Proposed status.', confirmLabel: 'Re-open', action: 'REOPEN' })) {
              toast.info('Proposal re-opened', w.id);
            }
          },
        },
      ]}
    />
  );
}

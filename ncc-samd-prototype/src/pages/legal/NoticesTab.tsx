import { Send, Undo2 } from 'lucide-react';
import type { LegalNotice } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useAuth } from '../../hooks/useAuth';
import { useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { updateRecord } from '../../services/repository';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { addDays, formatDate, todayISO } from '../../utils/format';
import { lawyerOptions, loanOptions, toOptions } from '../../utils/options';
import { getItem } from '../../services/storage';
import { assignedRmFilter } from '../../utils/rmFilter';

export const NOTICE_TYPES = ['Demand Notice', 'Legal Notice (Pre-suit)', 'Section 138 Notice', 'Auction Notice', 'Final Reminder Notice'];
const DELIVERY = ['Draft', 'Issued', 'Served', 'Returned'];
const fields: FieldDef[] = [
  { name: 'loanId', label: 'Loan account', type: 'select', required: true, options: () => loanOptions(), span: 2 },
  { name: 'noticeType', label: 'Notice type', type: 'select', required: true, options: toOptions(NOTICE_TYPES) },
  { name: 'deliveryStatus', label: 'Delivery status', type: 'select', required: true, options: toOptions(DELIVERY), format: 'status' },
  { name: 'issuedDate', label: 'Issue date', type: 'date', required: true },
  { name: 'dueDate', label: 'Compliance due date', type: 'date', required: true, validate: (v, all) => (all.issuedDate && v < all.issuedDate ? 'Due date must be on/after the issue date' : undefined) },
  { name: 'lawyerId', label: 'Issuing panel lawyer', type: 'select', required: true, options: lawyerOptions },
  { name: 'remarks', label: 'Remarks', type: 'textarea' },
];

export function NoticesTab() {
  const refs = useRefs();
  const toast = useToast();
  const { can } = useAuth();
  const canEditLegal = can('legal', 'create') || can('legal', 'edit');
  const stepBack = useStepBack();
  const columns: Column<LegalNotice>[] = [
    { key: 'noticeType', header: 'Notice type', render: (n) => <span className="font-medium text-slate-800">{n.noticeType}</span> },
    { key: 'loan', header: 'Borrower / loan', accessor: (n) => refs.loanLabel(n.loanId), render: (n) => <div><div className="font-medium">{refs.loanCustomer(n.loanId)}</div><div className="text-[11px] text-slate-500">{refs.loanAccount(n.loanId)}</div></div> },
    { key: 'issuedDate', header: 'Issued', accessor: (n) => n.issuedDate, render: (n) => formatDate(n.issuedDate) },
    { key: 'dueDate', header: 'Due', accessor: (n) => n.dueDate, render: (n) => formatDate(n.dueDate) },
    { key: 'lawyer', header: 'Lawyer' },
    { key: 'deliveryStatus', header: 'Delivery', render: (n) => <StatusBadge status={n.deliveryStatus} /> },
  ];
  const filters: FilterDef<LegalNotice>[] = [
    { key: 'type', label: 'Type', options: toOptions(NOTICE_TYPES), accessor: (n) => n.noticeType },
    { key: 'delivery', label: 'Delivery', options: toOptions(DELIVERY), accessor: (n) => n.deliveryStatus },
    assignedRmFilter(refs.rms.values(), (n) => refs.loans.get(n.loanId)?.rmId),
  ];
  return (
    <CrudView
      collection="legal_notices"
      entityLabel="Legal notice"
      columns={columns}
      fields={fields}
      filters={filters}
      dateFilter={{ label: 'Issued', accessor: (n) => n.issuedDate }}
      exportName="legal_notices"
      nameOf={(n) => `${n.noticeType} – ${refs.loanAccount(n.loanId)}`}
      createLabel="Draft notice"
      defaultSort={{ key: 'issuedDate', dir: 'desc' }}
      defaults={() => ({ deliveryStatus: 'Draft', issuedDate: todayISO(), dueDate: addDays(todayISO(), 15) })}
      prepare={(v) => ({ ...(v as Partial<LegalNotice>), lawyer: getItem('panel_lawyers', String(v.lawyerId))?.name ?? '', remarks: String(v.remarks ?? '') })}
      rowActions={[
        {
          label: 'Mark as issued',
          icon: <Send size={15} />,
          hidden: (n) => n.deliveryStatus !== 'Draft',
          disabledReason: () => (!canEditLegal ? 'Requires Create or Edit on Legal' : undefined),
          onClick: (n) => {
            if (!canEditLegal) return toast.error('Not allowed', 'Requires Create or Edit on Legal');
            updateRecord('legal_notices', n.id, { deliveryStatus: 'Issued', issuedDate: todayISO(), dueDate: addDays(todayISO(), 15) }, { action: 'NOTICE_ISSUED', description: `${n.noticeType} issued` });
            toast.success('Notice issued (simulated dispatch)');
          },
        },
        {
          label: 'Mark as served',
          hidden: (n) => n.deliveryStatus !== 'Issued',
          disabledReason: () => (!canEditLegal ? 'Requires Create or Edit on Legal' : undefined),
          onClick: (n) => {
            if (!canEditLegal) return toast.error('Not allowed', 'Requires Create or Edit on Legal');
            updateRecord('legal_notices', n.id, { deliveryStatus: 'Served' }, { action: 'NOTICE_SERVED', description: `${n.noticeType} served` });
            toast.success('Notice marked as served');
          },
        },
        {
          label: 'Step back one stage',
          icon: <Undo2 size={15} />,
          hidden: (n) => !describeStepBack('notice', n.id),
          disabledReason: () => (!canEditLegal ? 'Requires Create or Edit on Legal' : undefined),
          onClick: (n) => void stepBack('notice', n.id, n.noticeType),
        },
      ]}
    />
  );
}

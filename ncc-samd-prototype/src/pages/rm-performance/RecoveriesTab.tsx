import type { Recovery } from '../../types';
import { CrudView } from '../../components/tables/CrudView';
import type { Column, FilterDef } from '../../components/tables/DataTable';
import type { FieldDef } from '../../components/forms/types';
import { useRefs } from '../../hooks/useData';
import { applyRecoveryEffect } from '../../services/loanOps';
import { getItem } from '../../services/storage';
import { formatBDT, formatDate, todayISO } from '../../utils/format';
import { loanOptions, rmOptions, toOptions } from '../../utils/options';
import { isLiveLoan } from '../../services/derived';

const MODES = ['Cash', 'Cheque', 'Bank Transfer', 'Auto-debit', 'Mobile Banking'];

const fields: FieldDef[] = [
  { name: 'loanId', label: 'Loan account', type: 'select', required: true, options: () => loanOptions(isLiveLoan), span: 2, disabled: (_v, isEdit) => isEdit },
  { name: 'amount', label: 'Amount collected', type: 'number', required: true, min: 1, prefix: '৳', format: 'currency', validate: (v, all) => {
    const loan = all.loanId ? getItem('loans', all.loanId) : undefined;
    return loan && v > loan.outstanding ? 'Amount exceeds loan outstanding' : undefined;
  } },
  { name: 'date', label: 'Collection date', type: 'date', required: true, validate: (v) => (v > todayISO() ? 'Date cannot be in the future' : undefined) },
  { name: 'mode', label: 'Mode of payment', type: 'select', required: true, options: toOptions(MODES) },
  { name: 'reference', label: 'Reference / voucher', type: 'text', required: true },
  { name: 'remarks', label: 'Remarks', type: 'textarea' },
  { name: 'rmId', label: 'Collected by (RM)', type: 'select', options: rmOptions, hint: 'Defaults to the loan\'s assigned RM when blank.' },
];

export function RecoveriesTab() {
  const refs = useRefs();
  const columns: Column<Recovery>[] = [
    { key: 'date', header: 'Date', width: '7rem', align: 'right', accessor: (r) => r.date, render: (r) => formatDate(r.date) },
    { key: 'reference', header: 'Reference', width: '7rem', render: (r) => <span className="truncate">{r.reference}</span> },
    { key: 'loan', header: 'Loan / borrower', width: '11rem', accessor: (r) => refs.loanLabel(r.loanId), render: (r) => <div className="min-w-0"><div className="truncate font-medium text-navy-800">{refs.loanAccount(r.loanId)}</div><div className="truncate text-[11px] text-slate-500">{refs.loanCustomer(r.loanId)}</div></div> },
    { key: 'rm', header: 'Recovery Manager', width: '9rem', accessor: (r) => refs.rmName(r.rmId), render: (r) => <span className="line-clamp-2">{refs.rmName(r.rmId)}</span> },
    { key: 'mode', header: 'Mode', width: '6.5rem', render: (r) => <span className="truncate text-[11px]">{r.mode}</span> },
    { key: 'amount', header: 'Amount', width: '7.5rem', align: 'right', accessor: (r) => r.amount, render: (r) => <span className="font-semibold text-emerald-700">{formatBDT(r.amount)}</span> },
  ];
  const filters: FilterDef<Recovery>[] = [
    { key: 'rm', label: 'Recovery Manager', options: [...refs.rms.values()].map((r) => ({ value: r.id, label: r.name })), accessor: (r) => r.rmId },
    { key: 'mode', label: 'Mode', options: toOptions(MODES), accessor: (r) => r.mode },
  ];
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-500">Recording a collection reduces the loan&apos;s outstanding and overdue balance and updates every dashboard. Deleting a collection reverses the effect. Collections are immutable once posted (delete and re-enter to correct).</p>
      <CrudView
        collection="recoveries"
        entityLabel="Recovery"
        columns={columns}
        fields={fields}
        filters={filters}
        dateFilter={{ label: 'Collected', accessor: (r) => r.date }}
        exportName="recovery_collections"
        nameOf={(r) => `${r.reference} (${formatBDT(r.amount)})`}
        allowEdit={false}
        createLabel="Record collection"
        defaultSort={{ key: 'date', dir: 'desc' }}
        defaults={() => ({ date: todayISO(), mode: 'Cash', reference: `RCV-${Math.floor(100000 + Math.random() * 900000)}` })}
        prepare={(v) => {
          const loan = getItem('loans', String(v.loanId));
          if (!loan) throw new Error('Select a valid loan account.');
          return { ...(v as Partial<Recovery>), rmId: (v.rmId as string) || loan.rmId };
        }}
        onCreated={(r) => applyRecoveryEffect(r, 1)}
        onDeleted={(r) => applyRecoveryEffect(r, -1)}
      />
    </div>
  );
}

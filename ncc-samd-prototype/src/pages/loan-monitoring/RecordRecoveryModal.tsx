import type { Loan } from '../../types';
import { FormModal } from '../../components/modals/FormModal';
import type { FieldDef } from '../../components/forms/types';
import { createRecord } from '../../services/repository';
import { applyRecoveryEffect } from '../../services/loanOps';
import { useToast } from '../../hooks/useToast';
import { formatBDT, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';

const MODES = ['Cash', 'Cheque', 'Bank Transfer', 'Auto-debit', 'Mobile Banking'];

export function RecordRecoveryModal({ loan, onClose }: { loan: Loan | null; onClose: () => void }) {
  const toast = useToast();
  const fields: FieldDef[] = [
    { name: 'amount', label: 'Amount collected', type: 'number', required: true, min: 1, prefix: '৳', max: loan?.outstanding, hint: loan ? `Outstanding: ${formatBDT(loan.outstanding)} · Overdue: ${formatBDT(loan.overdue)}` : undefined },
    { name: 'date', label: 'Collection date', type: 'date', required: true, validate: (v) => (v > todayISO() ? 'Date cannot be in the future' : undefined) },
    { name: 'mode', label: 'Mode of payment', type: 'select', required: true, options: toOptions(MODES) },
    { name: 'reference', label: 'Reference / voucher no.', type: 'text', required: true },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];

  return (
    <FormModal
      open={!!loan}
      title="Record recovery"
      subtitle={loan ? `${loan.accountNo} · reduces outstanding & overdue` : undefined}
      fields={fields}
      defaultValues={{ date: todayISO(), mode: 'Cash', reference: `RCV-${Math.floor(100000 + Math.random() * 900000)}` }}
      submitLabel="Record collection"
      onClose={onClose}
      onSubmit={(v) => {
        if (!loan) return;
        const rec = createRecord('recoveries', { ...(v as object), loanId: loan.id, rmId: loan.rmId } as never);
        applyRecoveryEffect(rec, 1);
        toast.success('Recovery recorded', `${formatBDT(rec.amount)} applied to ${loan.accountNo}`);
        onClose();
      }}
    />
  );
}

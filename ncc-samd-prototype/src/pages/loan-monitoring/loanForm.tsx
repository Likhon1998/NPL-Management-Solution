import { useMemo } from 'react';
import type { Loan } from '../../types';
import type { FieldDef } from '../../components/forms/types';
import { FormModal } from '../../components/modals/FormModal';
import { useRefs, type Refs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { todayISO } from '../../utils/format';
import { branchOptions, customerOptions, lookupOptions, monitoringOfficerOptions, rmOptions, toOptions } from '../../utils/options';
import { calculateInstallment, INSTALLMENT_FREQUENCIES } from '../../services/business';
import { assignSubProduct, resolveSubProduct, subProductOptions, subProductsFor } from '../../utils/subProduct';
import { createRecord, updateRecord } from '../../services/repository';

export const LOAN_STATUSES = ['Active', 'Rescheduled', 'In Litigation', 'Settled', 'Written Off', 'Closed'];
const RETAIL_PRODUCTS: Record<string, Loan['retailType']> = { 'Home Loan': 'Home', 'Car Loan': 'Car', 'Personal Loan': 'Personal' };

const money = (name: string, label: string, extra: Partial<FieldDef> = {}): FieldDef => ({ name, label, type: 'number', min: 0, prefix: '৳', format: 'currency', ...extra });

/** Fields the user may type in. Everything else on a loan is derived by services/business.ts. */
export const loanFields: FieldDef[] = [
  { name: 'accountNo', label: 'Loan account no.', type: 'text', required: true, placeholder: '1001-234-56789' },
  { name: 'customerId', label: 'Borrower', type: 'select', required: true, options: customerOptions, hideInDetail: true },
  { name: 'branchId', label: 'Branch', type: 'select', required: true, options: branchOptions },
  { name: 'rmId', label: 'Recovery Manager', type: 'select', required: true, options: rmOptions },
  { name: 'relationshipOfficer', label: 'Relationship Officer (branch)', type: 'text', hint: 'Branch officer who owns the customer relationship. Defaults to the branch manager.' },
  { name: 'monitoringOfficerId', label: 'monitoring officer', type: 'select', required: true, options: monitoringOfficerOptions, hideInDetail: true },
  { name: 'product', label: 'Loan product', type: 'select', required: true, options: () => lookupOptions('Loan Product'), effects: ({ values, setValue }) => {
    const allowed = subProductsFor(String(values.product ?? ''));
    const current = String(values.subProduct ?? '');
    if (!current || (allowed.length && !allowed.includes(current))) setValue('subProduct', allowed[0] ?? '');
  } },
  { name: 'subProduct', label: 'Sub-product name', type: 'select', required: true, options: (values) => subProductOptions(String(values.product ?? '')), hint: 'CBS sub-product name used to filter loans by loan type.' },
  { name: 'status', label: 'Loan status', type: 'select', required: true, options: toOptions(LOAN_STATUSES), format: 'status' },
  { name: 'sanctionDate', label: 'Sanction date', type: 'date', required: true },
  { name: 'disbursementDate', label: 'Disbursement date', type: 'date', required: true },
  { name: 'maturityDate', label: 'Expiry date', type: 'date', required: true, validate: (v, all) => (all.disbursementDate && v <= all.disbursementDate ? 'Expiry must be after the disbursement date' : undefined) },
  money('sanctionAmount', 'Sanctioned amount', { required: true, min: 1 }),
  money('disbursementAmount', 'Disbursement amount', { required: true, min: 1 }),
  money('principalOutstanding', 'Principal outstanding', { required: true }),
  money('interest', 'Interest', { required: true, hint: 'Accrued interest due. Total outstanding = principal + interest + penal interest + charges.' }),
  money('penalInterest', 'Penal interest', { required: true }),
  money('charges', 'Charges', { required: true }),
  money('unappliedInterest', 'Unapplied interest', { required: true, hint: 'Memo balance: included in Total claim, excluded from Total outstanding.' }),
  { name: 'oldestUnpaidDueDate', label: 'Overdue since (oldest unpaid due date)', type: 'date', hint: 'DPD is calculated from this date. Leave empty for a regular account.', validate: (v) => (v && v > todayISO() ? 'Cannot be in the future' : undefined) },
  { name: 'installmentFrequency', label: 'Installment frequency', type: 'select', required: true, options: toOptions(INSTALLMENT_FREQUENCIES) },
  { name: 'interestRate', label: 'Interest rate (p.a.)', type: 'number', required: true, min: 0, max: 40, suffix: '%', format: 'percent' },
  { name: 'tenureMonths', label: 'Tenure (months)', type: 'number', required: true, min: 1, step: 1 },
  { name: 'lastPaymentDate', label: 'Last payment date', type: 'date' },
];

const EDITABLE = loanFields.map((f) => f.name);

export const loanDefaults = (): Record<string, unknown> => ({ status: 'Active', interest: 0, penalInterest: 0, charges: 0, unappliedInterest: 0, interestRate: 12, tenureMonths: 60, installmentFrequency: 'Monthly', sanctionDate: todayISO(), disbursementDate: todayISO() });

/** Convert form values into the loan payload; derived values are recalculated by the loan service hook after the write. */
export function prepareLoan(v: Record<string, unknown>, refs: Refs, existing?: Loan): Partial<Loan> {
  const picked: Record<string, unknown> = {};
  EDITABLE.forEach((k) => {
    if (v[k] !== undefined) picked[k] = v[k];
  });
  const num = (k: string) => Number(picked[k] ?? 0);
  picked.emi = calculateInstallment(num('sanctionAmount'), num('interestRate'), num('tenureMonths'), (picked.installmentFrequency as Loan['installmentFrequency']) ?? 'Monthly');
  if (!picked.oldestUnpaidDueDate) picked.oldestUnpaidDueDate = undefined;
  const cust = refs.customers.get(String(picked.customerId));
  picked.retailType = cust?.borrowerType === 'Retail' ? RETAIL_PRODUCTS[String(picked.product)] ?? cust.retailType : undefined;
  const chosen = String(picked.subProduct ?? '').trim();
  picked.subProduct = chosen || assignSubProduct(String(picked.product ?? ''), String(picked.accountNo ?? existing?.accountNo ?? ''));
  picked.subProductSource = 'CBS';
  if (!picked.relationshipOfficer) picked.relationshipOfficer = refs.branches.get(String(picked.branchId))?.manager ?? '';
  if (!existing) {
    Object.assign(picked, { installmentCredit: 0, interestSuspense: 0, peakDpd: 0, historicalClassification: 'Standard', classification: 'Standard', recoveryStatus: 'Regular Follow-up', collateralSummary: 'No collateral recorded', dpd: 0, overdue: 0, dueAmount: 0, outstanding: 0, totalClaim: 0, overdueInstallments: 0 });
  }
  return picked as Partial<Loan>;
}

interface Props {
  /** null = closed; 'new' = create; Loan = edit */
  target: Loan | 'new' | null;
  onClose: () => void;
  onSaved?: (loan: Loan) => void;
}

/** Create / edit modal for a loan account (shared by the account list and the details page). */
export function LoanFormModal({ target, onClose, onSaved }: Props) {
  const refs = useRefs();
  const toast = useToast();
  const isEdit = target !== null && target !== 'new';
  const defaults = useMemo<Record<string, unknown>>(() => (target === 'new' ? loanDefaults() : target ? { ...(target as unknown as Record<string, unknown>), subProduct: resolveSubProduct(target) } : {}), [target]);

  const submit = (values: Record<string, unknown>) => {
    try {
      if (target === 'new') {
        const rec = createRecord('loans', prepareLoan(values, refs));
        toast.success('Loan account created', rec.accountNo);
        onSaved?.(rec);
      } else if (target) {
        const rec = updateRecord('loans', target.id, prepareLoan(values, refs, target));
        if (rec) {
          toast.success('Loan account updated', `${rec.accountNo} – derived balances, DPD and classification recalculated`);
          onSaved?.(rec);
        }
      }
      onClose();
    } catch (e) {
      toast.error('Could not save', e instanceof Error ? e.message : 'Unexpected error');
    }
  };

  return (
    <FormModal
      open={target !== null}
      title={isEdit ? 'Edit loan account' : 'New loan account'}
      subtitle={isEdit ? `${(target as Loan).accountNo} · ${(target as Loan).id}` : undefined}
      fields={loanFields}
      defaultValues={defaults}
      isEdit={isEdit}
      size="lg"
      onSubmit={submit}
      onClose={onClose}
    />
  );
}

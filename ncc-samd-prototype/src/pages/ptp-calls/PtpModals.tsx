import { useState } from 'react';
import type { Ptp } from '../../types';
import { Modal } from '../../components/modals/Modal';
import { FormModal } from '../../components/modals/FormModal';
import type { FieldDef } from '../../components/forms/types';
import { Banner, KV, useAct } from '../../components/rm/ui';
import { useRefs } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { recordPtpPayment, reschedulePtp, setPtpStatus, updatePtp } from '../../services/rmOps';
import { PAYMENT_MODES, PTP_CONFIDENCE, SENTIMENTS } from '../../services/rmEngine';
import { getItem } from '../../services/storage';
import { formatBDT, formatDate, todayISO } from '../../utils/format';
import { toOptions } from '../../utils/options';

const NO_BALANCE_NOTE = 'A promise alone never changes the loan balance. Only an explicitly recorded payment does.';

/* ------------------------------ mark kept / broken / pending ------------------------------ */
export function PtpStatusModal({ ptp, status, onClose }: { ptp: Ptp | null; status: 'Kept' | 'Broken' | 'Pending'; onClose: () => void }) {
  const refs = useRefs();
  const toast = useToast();
  const today = todayISO();
  const [withPayment, setWithPayment] = useState(false);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [mode, setMode] = useState('Cash');
  const [reference, setReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState('');
  const [seen, setSeen] = useState<string | null>(null);
  const key = ptp ? `${ptp.id}:${status}` : null;
  if (ptp && seen !== key) {
    setSeen(key);
    setWithPayment(false); setAmount(String(Math.max(0, ptp.promisedAmount - ptp.paidAmount))); setDate(today); setMode(ptp.mode && PAYMENT_MODES.includes(ptp.mode) ? ptp.mode : 'Cash'); setReference(''); setRemarks(''); setError('');
  }
  if (!ptp) return null;
  const loan = refs.loans.get(ptp.loanId);
  const remaining = ptp.promisedAmount - ptp.paidAmount;
  const title = status === 'Kept' ? 'Mark promise as kept' : status === 'Broken' ? 'Mark promise as broken' : 'Set promise back to pending';
  const submit = () => {
    setError('');
    try {
      const updated = setPtpStatus(ptp.id, status, {
        remarks,
        payment: status === 'Kept' && withPayment ? { amount: Number(amount), date, mode, reference } : undefined,
      });
      if (status === 'Kept' && withPayment) toast.success(updated.status === 'Kept' ? 'Promise kept – payment recorded' : 'Payment recorded – promise partially kept', `Outstanding is now ${formatBDT(getItem('loans', ptp.loanId)?.outstanding)}`);
      else if (status === 'Kept') toast.success('Promise marked kept', 'No payment was posted – the loan balance is unchanged.');
      else toast.success(status === 'Broken' ? 'Promise marked broken' : 'Promise reopened');
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Modal
      open
      title={title}
      subtitle={`${ptp.id} · ${refs.loanAccount(ptp.loanId)} · ${refs.loanCustomer(ptp.loanId)}`}
      onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className={status === 'Broken' ? 'btn btn-danger' : 'btn btn-primary'} onClick={submit}>{status === 'Kept' ? (withPayment ? 'Record payment & mark kept' : 'Mark kept (no payment)') : status === 'Broken' ? 'Mark broken' : 'Set pending'}</button></>}
    >
      <div className="space-y-3">
        <div className="rounded-lg border border-slate-200 p-3">
          <KV label="Promised">{formatBDT(ptp.promisedAmount)} by {formatDate(ptp.promisedDate)}</KV>
          <KV label="Received so far">{formatBDT(ptp.paidAmount)}</KV>
          <KV label="Loan outstanding">{formatBDT(loan?.outstanding)}</KV>
        </div>
        {status === 'Kept' && (
          <>
            <Banner tone="info" title="Kept does not mean paid">{NO_BALANCE_NOTE} Tick the box below only if the money has actually been received and should be posted now.</Banner>
            <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
              <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300" checked={withPayment} onChange={(e) => setWithPayment(e.target.checked)} />
              <span><b>Record the payment received now</b> (simulated). This posts a recovery, reduces the loan outstanding and overdue, and updates every dashboard.</span>
            </label>
            {withPayment && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label className="label">Amount received <span className="text-red-500">*</span></label><input type="number" className="input" min={1} max={remaining} value={amount} onChange={(e) => setAmount(e.target.value)} /><p className="mt-1 text-[11px] text-slate-500">Unpaid part of the promise: {formatBDT(remaining)}</p></div>
                <div><label className="label">Payment date <span className="text-red-500">*</span></label><input type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></div>
                <div><label className="label">Mode of payment</label><select className="input" value={mode} onChange={(e) => setMode(e.target.value)}>{PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}</select></div>
                <div><label className="label">Reference / voucher no.</label><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="auto-generated if blank" /></div>
              </div>
            )}
          </>
        )}
        <div>
          <label className="label">{status === 'Broken' ? 'Reason the promise was broken' : 'Remarks'}{status === 'Broken' && <span className="text-red-500"> *</span>}</label>
          <textarea className="input" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={status === 'Broken' ? 'e.g. Borrower did not pay and is not reachable' : 'Optional note added to the RM notes'} />
        </div>
        {status === 'Broken' && <Banner tone="warning">Marking a promise broken does not change the loan balance. Repeated broken promises raise a supervisor escalation.</Banner>}
        {error && <Banner tone="danger">{error}</Banner>}
      </div>
    </Modal>
  );
}

/* ------------------------------ record payment ------------------------------ */
export function PtpPaymentModal({ ptp, onClose }: { ptp: Ptp | null; onClose: () => void }) {
  const refs = useRefs();
  const act = useAct();
  const today = todayISO();
  if (!ptp) return null;
  const remaining = ptp.promisedAmount - ptp.paidAmount;
  const fields: FieldDef[] = [
    { name: 'amount', label: 'Amount received', type: 'number', required: true, min: 1, max: remaining, prefix: '৳', hint: `Unpaid part of the promise: ${formatBDT(remaining)}` },
    { name: 'date', label: 'Payment date', type: 'date', required: true, validate: (v) => (v > today ? 'The payment date cannot be in the future' : undefined) },
    { name: 'mode', label: 'Mode of payment', type: 'select', required: true, options: toOptions(PAYMENT_MODES) },
    { name: 'reference', label: 'Reference / voucher no.', type: 'text', hint: 'Auto-generated if left blank' },
    { name: 'remarks', label: 'Remarks', type: 'textarea' },
  ];
  return (
    <FormModal
      open
      title="Record payment against promise"
      subtitle={`${ptp.id} · ${refs.loanAccount(ptp.loanId)} · simulated payment – reduces the loan outstanding`}
      fields={fields}
      defaultValues={{ amount: remaining, date: today, mode: PAYMENT_MODES.includes(ptp.mode) ? ptp.mode : 'Cash' }}
      submitLabel="Record payment"
      onClose={onClose}
      onSubmit={(v) => {
        const r = act(() => recordPtpPayment(ptp.id, { amount: Number(v.amount), date: String(v.date), mode: String(v.mode), reference: v.reference ? String(v.reference) : undefined, remarks: v.remarks ? String(v.remarks) : undefined }), 'Payment recorded', (x) => `${formatBDT(x.recovery.amount)} posted · promise is now ${x.ptp.status}`);
        if (r) onClose();
      }}
    />
  );
}

/* ------------------------------ reschedule ------------------------------ */
export function PtpRescheduleModal({ ptp, onClose }: { ptp: Ptp | null; onClose: () => void }) {
  const refs = useRefs();
  const act = useAct();
  if (!ptp) return null;
  return (
    <FormModal
      open
      title="Reschedule promise"
      subtitle={`${ptp.id} · ${refs.loanAccount(ptp.loanId)} · currently ${formatDate(ptp.promisedDate)} (rescheduled ${ptp.rescheduleCount ?? 0} time(s))`}
      fields={[
        { name: 'date', label: 'New expected date', type: 'date', required: true, validate: (v) => (v <= ptp.promisedDate ? 'Choose a date after the current expected date' : undefined) },
        { name: 'reason', label: 'Reason', type: 'textarea', required: true },
      ]}
      defaultValues={{}}
      submitLabel="Reschedule"
      onClose={onClose}
      onSubmit={(v) => { if (act(() => reschedulePtp(ptp.id, String(v.date), String(v.reason)), 'Promise rescheduled', (p) => `Now expected ${formatDate(p.promisedDate)}`)) onClose(); }}
    />
  );
}

/* ------------------------------ edit ------------------------------ */
export function PtpEditModal({ ptp, onClose }: { ptp: Ptp | null; onClose: () => void }) {
  const refs = useRefs();
  const act = useAct();
  const today = todayISO();
  if (!ptp) return null;
  const loan = refs.loans.get(ptp.loanId);
  const fields: FieldDef[] = [
    { name: 'promisedAmount', label: 'Promised amount', type: 'number', required: true, min: Math.max(1, ptp.paidAmount), max: (loan?.outstanding ?? 0) + ptp.paidAmount, prefix: '৳', hint: ptp.paidAmount ? `${formatBDT(ptp.paidAmount)} already received` : undefined },
    { name: 'promisedDate', label: 'Expected payment date', type: 'date', required: true, validate: (v) => (v < today && v !== ptp.promisedDate && (ptp.status === 'Pending' || ptp.status === 'Rescheduled') ? 'The date cannot be moved into the past' : undefined) },
    { name: 'mode', label: 'Payment mode', type: 'select', required: true, options: toOptions(PAYMENT_MODES) },
    { name: 'confidence', label: 'Confidence level', type: 'select', required: true, options: toOptions(PTP_CONFIDENCE) },
    { name: 'sentiment', label: 'Borrower sentiment', type: 'select', required: true, options: toOptions(SENTIMENTS) },
    { name: 'rmId', label: 'Recovery Manager', type: 'select', required: true, options: () => [...refs.rms.values()].filter((r) => r.status === 'Active' || r.id === ptp.rmId).map((r) => ({ value: r.id, label: r.name })) },
    { name: 'remarks', label: 'RM notes', type: 'textarea' },
  ];
  return (
    <FormModal
      open
      isEdit
      size="lg"
      title="Edit promise-to-pay"
      subtitle={`${ptp.id} · ${refs.loanAccount(ptp.loanId)} · ${refs.loanCustomer(ptp.loanId)} · editing never changes the loan balance`}
      fields={fields}
      defaultValues={{ ...ptp }}
      onClose={onClose}
      onSubmit={(v) => { if (act(() => updatePtp(ptp.id, { promisedAmount: Number(v.promisedAmount), promisedDate: String(v.promisedDate), mode: String(v.mode), confidence: v.confidence as Ptp['confidence'], sentiment: v.sentiment as Ptp['sentiment'], rmId: String(v.rmId), remarks: String(v.remarks ?? '') }), 'Promise updated')) onClose(); }}
    />
  );
}

export { NO_BALANCE_NOTE };

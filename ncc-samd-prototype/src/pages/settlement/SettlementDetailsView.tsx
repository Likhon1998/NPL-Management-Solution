import { useState } from 'react';
import { Banknote, Printer, Send, Undo2 } from 'lucide-react';
import type { Customer, Loan, Settlement } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { DetailDrawer } from '../../components/modals/DetailDrawer';
import { FormModal } from '../../components/modals/FormModal';
import { Modal } from '../../components/modals/Modal';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { useStepBack } from '../../hooks/useStepBack';
import { describeStepBack } from '../../services/workflowBack';
import { recordSettlementPayment, submitDraftSettlement } from '../../services/settlementOps';
import { formatBDT, formatDate, todayISO } from '../../utils/format';
import { useBank } from '../../theme/bankTheme';
import { toOptions } from '../../utils/options';

const MODES = ['Bank Transfer', 'Cheque', 'Cash', 'Mobile Banking'] as const;

export function SettlementSummaryContent({
  s,
  loan,
  customer,
  onPayClick,
  onPrintClick,
}: {
  s: Settlement;
  loan?: Loan;
  customer?: Customer;
  onPayClick?: () => void;
  onPrintClick: () => void;
}) {
  const toast = useToast();
  const { can } = useAuth();
  const stepBack = useStepBack();
  const canPropose = can('settlement', 'create') || can('settlement', 'edit');
  const finalAmt = s.finalSettlementAmount ?? s.settlementAmount;
  const remaining = Math.max(0, finalAmt - s.paidAmount);
  const pct = s.outstandingAtProposal ? (finalAmt / s.outstandingAtProposal) * 100 : 0;

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-navy-900">{s.id}</span>
            <StatusBadge status={s.settlementType ?? 'NPL'} />
            <StatusBadge status={s.status} />
          </div>
          <div className="mt-1 text-slate-600">
            Loan: <strong>{loan?.accountNo ?? s.loanId}</strong> · Borrower: <strong>{customer?.name ?? '—'}</strong> ({customer?.cif ?? ''})
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {s.status === 'Draft' && canPropose && (
            <button
              className="btn btn-primary px-2.5 py-1.5 text-xs"
              onClick={() => {
                try {
                  submitDraftSettlement(s.id);
                  toast.success('Proposal submitted for approval', s.id);
                } catch (e) {
                  toast.error('Submit blocked', (e as Error).message);
                }
              }}
            >
              <Send size={13} /> Submit for Approval
            </button>
          )}
          {(s.status === 'Approved' || s.status === 'Partially Paid') && onPayClick && (
            <button className="btn btn-primary px-2.5 py-1.5 text-xs" onClick={onPayClick}>
              <Banknote size={13} /> Record Simulated Payment
            </button>
          )}
          {describeStepBack('settlement', s.id) && (canPropose || can('settlement', 'approve')) && (
            <button className="btn btn-secondary px-2.5 py-1.5 text-xs" onClick={() => void stepBack('settlement', s.id, s.id)}>
              <Undo2 size={13} /> Step back one stage
            </button>
          )}
          <button className="btn btn-secondary px-2.5 py-1.5 text-xs" onClick={onPrintClick}>
            <Printer size={13} /> Printable Settlement Summary
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-900">
        <strong>Original CBS Loan Balance:</strong> {loan ? formatBDT(loan.outstanding) : formatBDT(s.outstandingAtProposal)} (Status: {loan?.status ?? 'Active'}). Creating or approving this proposal does not alter the loan balance; only recorded simulated payments update recovery data.
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          <div className="bg-slate-50 px-3 py-2 font-semibold text-navy-800">Financial & Waiver Breakdown</div>
          <div className="flex justify-between px-3 py-1.5"><span>Principal Amount</span><span>{formatBDT(s.principalAmount ?? 0)}</span></div>
          <div className="flex justify-between px-3 py-1.5"><span>Charged Interest / Waived</span><span>{formatBDT(s.chargedInterest ?? 0)} / <span className="text-emerald-700">−{formatBDT(s.waivedChargedInterest ?? 0)}</span></span></div>
          <div className="flex justify-between px-3 py-1.5"><span>Interest Suspense / Waived</span><span>{formatBDT(s.interestSuspense ?? 0)} / <span className="text-emerald-700">({formatBDT(s.waivedInterestSuspense ?? 0)})</span></span></div>
          <div className="flex justify-between px-3 py-1.5"><span>Unapplied Interest / Waived</span><span>{formatBDT(s.unappliedInterest ?? 0)} / <span className="text-emerald-700">−{formatBDT(s.waivedUnappliedInterest ?? 0)}</span></span></div>
          <div className="flex justify-between px-3 py-1.5"><span>Cost of Fund / Legal / Auction / Misc</span><span>{formatBDT((s.costOfFund ?? 0) + (s.legalCost ?? 0) + (s.auctionCost ?? 0) + (s.miscCost ?? 0))}</span></div>
          <div className="flex justify-between bg-navy-50 px-3 py-2 font-bold text-navy-900"><span>Final Settlement Amount ({pct.toFixed(1)}%)</span><span>{formatBDT(finalAmt)}</span></div>
          <div className="flex justify-between px-3 py-1.5"><span>Paid So Far / Remaining</span><span>{formatBDT(s.paidAmount)} / <strong className="text-navy-800">{formatBDT(remaining)}</strong></span></div>
        </div>

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-slate-200 p-3">
            <div><span className="text-[11px] text-slate-400">Proposed Date</span><div className="font-medium">{formatDate(s.proposedDate)}</div></div>
            <div><span className="text-[11px] text-slate-400">Start → Expiry</span><div className="font-medium">{formatDate(s.startDate)} → {formatDate(s.expiryDate)}</div></div>
            <div><span className="text-[11px] text-slate-400">Grace Period</span><div className="font-medium">{s.gracePeriodMonths ?? 0} month(s)</div></div>
            <div><span className="text-[11px] text-slate-400">Interest % / Installments</span><div className="font-medium">{s.interestRatePct ?? 0}% · {s.installmentCount ?? 1}x ({formatBDT(s.installmentAmount ?? finalAmt)})</div></div>
            <div className="col-span-2"><span className="text-[11px] text-slate-400">Collateral Description</span><div className="text-slate-700">{s.collateralDescription || '—'}</div></div>
            <div className="col-span-2"><span className="text-[11px] text-slate-400">Justification & Approval Remarks</span><div className="text-slate-700">{s.justification}{s.approvalRemarks ? ` — Approval note: ${s.approvalRemarks}` : ''}</div></div>
          </div>
        </div>
      </div>

      <div>
        <h4 className="section-title mb-2">Installment Schedule & Payment Status</h4>
        <div className="overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Due Date</th>
                <th className="px-3 py-2 text-right">Installment Amount</th>
                <th className="px-3 py-2 text-right">Paid Amount</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Paid On</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(s.installmentSchedule ?? []).map((row) => (
                <tr key={row.installmentNo}>
                  <td className="px-3 py-2 font-mono">#{row.installmentNo}</td>
                  <td className="px-3 py-2">{formatDate(row.dueDate)}</td>
                  <td className="px-3 py-2 text-right font-medium">{formatBDT(row.amount)}</td>
                  <td className="px-3 py-2 text-right text-emerald-700">{formatBDT(row.paidAmount)}</td>
                  <td className="px-3 py-2"><StatusBadge status={row.status} /></td>
                  <td className="px-3 py-2 text-slate-500">{row.paidOn ? formatDate(row.paidOn) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SettlementDetailDrawer({
  settlement,
  loan,
  customer,
  onClose,
}: {
  settlement: Settlement | null;
  loan?: Loan;
  customer?: Customer;
  onClose: () => void;
}) {
  const toast = useToast();
  const [paying, setPaying] = useState(false);
  const [printing, setPrinting] = useState(false);

  if (!settlement) return null;
  const finalAmt = settlement.finalSettlementAmount ?? settlement.settlementAmount;
  const remaining = Math.max(0, finalAmt - settlement.paidAmount);

  return (
    <>
      <DetailDrawer
        open={!!settlement}
        onClose={onClose}
        title={`Settlement ${settlement.id} (${settlement.settlementType ?? 'NPL'})`}
        subtitle={`${loan?.accountNo ?? settlement.loanId} · ${customer?.name ?? ''}`}
        width="xl"
      >
        <SettlementSummaryContent
          s={settlement}
          loan={loan}
          customer={customer}
          onPayClick={() => setPaying(true)}
          onPrintClick={() => setPrinting(true)}
        />
      </DetailDrawer>

      <FormModal
        open={paying}
        title="Record Simulated Settlement Payment"
        subtitle={`Remaining settlement balance: ${formatBDT(remaining)}`}
        size="md"
        submitLabel="Post Simulated Payment"
        fields={[
          { name: 'amount', label: 'Payment Amount (৳)', type: 'number', required: true, min: 1, max: remaining, prefix: '৳', format: 'currency' },
          { name: 'date', label: 'Payment Date', type: 'date', required: true, validate: (v) => (v > todayISO() ? 'Cannot be in the future' : undefined) },
          { name: 'mode', label: 'Payment Mode', type: 'select', required: true, options: toOptions([...MODES]) },
          { name: 'reference', label: 'Reference / Receipt #', type: 'text', required: true },
          { name: 'remarks', label: 'Remarks', type: 'textarea' },
        ]}
        defaultValues={{ amount: remaining, date: todayISO(), mode: 'Bank Transfer', reference: `SETTLE-${settlement.id}` }}
        onClose={() => setPaying(false)}
        onSubmit={(v) => {
          try {
            const res = recordSettlementPayment(
              settlement.id,
              Number(v.amount),
              String(v.date),
              v.mode as (typeof MODES)[number],
              String(v.reference),
              String(v.remarks ?? ''),
            );
            toast.success(
              res.done ? 'Settlement fully paid & loan closed' : 'Simulated payment recorded',
              `${settlement.id} · Paid ${formatBDT(res.settlement.paidAmount)} of ${formatBDT(finalAmt)}`,
            );
            setPaying(false);
          } catch (err) {
            toast.error('Payment failed', err instanceof Error ? err.message : 'Invalid payment');
          }
        }}
      />

      <PrintableSummaryModal
        open={printing}
        s={settlement}
        loan={loan}
        customer={customer}
        onClose={() => setPrinting(false)}
      />
    </>
  );
}

export function PrintableSummaryModal({
  open,
  s,
  loan,
  customer,
  onClose,
}: {
  open: boolean;
  s: Settlement | null;
  loan?: Loan;
  customer?: Customer;
  onClose: () => void;
}) {
  const bank = useBank();
  if (!open || !s) return null;
  const finalAmt = s.finalSettlementAmount ?? s.settlementAmount;
  return (
    <Modal open={open} onClose={onClose} title={`Printable Settlement Summary – ${s.id}`} size="lg">
      <div className="space-y-4 text-xs text-slate-800">
        <div className="flex items-start justify-between border-b border-slate-300 pb-3">
          <div>
            <div className="text-base font-bold text-navy-900">{bank.legal} – Special Asset Management Division </div>
            <div className="text-[11px] text-slate-500">One-Time Settlement / Compromise Summary Memorandum (Prototype Simulation)</div>
          </div>
          <button className="btn btn-primary text-xs print:hidden" onClick={() => window.print()}>
            <Printer size={14} /> Print / Save PDF
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 rounded border border-slate-200 p-3">
          <div><strong>Proposal ID:</strong> {s.id} ({s.settlementType ?? 'NPL'})</div>
          <div><strong>Workflow Status:</strong> {s.status}</div>
          <div><strong>Borrower:</strong> {customer?.name ?? '—'} ({customer?.cif ?? ''})</div>
          <div><strong>Loan Account:</strong> {loan?.accountNo ?? s.loanId}</div>
          <div><strong>Start / Expiry Date:</strong> {formatDate(s.startDate)} to {formatDate(s.expiryDate)}</div>
          <div><strong>Grace / Rate / Installments:</strong> {s.gracePeriodMonths ?? 0}m · {s.interestRatePct ?? 0}% · {s.installmentCount ?? 1} installments</div>
        </div>

        <table className="w-full border-collapse border border-slate-200 text-xs">
          <tbody>
            <tr><td className="border border-slate-200 px-3 py-1.5">Principal Amount</td><td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(s.principalAmount ?? 0)}</td></tr>
            <tr><td className="border border-slate-200 px-3 py-1.5">Charged Interest / Waived</td><td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(s.chargedInterest ?? 0)} / Waived {formatBDT(s.waivedChargedInterest ?? 0)}</td></tr>
            <tr><td className="border border-slate-200 px-3 py-1.5">Interest Suspense / Waived</td><td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(s.interestSuspense ?? 0)} / Waived {formatBDT(s.waivedInterestSuspense ?? 0)}</td></tr>
            <tr><td className="border border-slate-200 px-3 py-1.5">Unapplied Interest / Waived</td><td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(s.unappliedInterest ?? 0)} / Waived {formatBDT(s.waivedUnappliedInterest ?? 0)}</td></tr>
            <tr><td className="border border-slate-200 px-3 py-1.5">Cost of Fund + Legal + Auction + Misc</td><td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT((s.costOfFund ?? 0) + (s.legalCost ?? 0) + (s.auctionCost ?? 0) + (s.miscCost ?? 0))}</td></tr>
            <tr className="bg-slate-100 font-bold"><td className="border border-slate-200 px-3 py-2">Final Settlement Amount</td><td className="border border-slate-200 px-3 py-2 text-right">{formatBDT(finalAmt)}</td></tr>
            <tr><td className="border border-slate-200 px-3 py-1.5">Installment Amount</td><td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(s.installmentAmount ?? finalAmt)}</td></tr>
            <tr><td className="border border-slate-200 px-3 py-1.5">Paid to Date</td><td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(s.paidAmount)}</td></tr>
          </tbody>
        </table>

        <div className="rounded border border-slate-200 p-2.5 text-[11px] text-slate-600">
          <strong>Collateral:</strong> {s.collateralDescription || '—'}<br />
          <strong>Justification:</strong> {s.justification}<br />
          <strong>Note:</strong> {s.assumptionsNote ?? 'Prototype summary — original loan balance updated only via simulated payment entries.'}
        </div>
      </div>
    </Modal>
  );
}

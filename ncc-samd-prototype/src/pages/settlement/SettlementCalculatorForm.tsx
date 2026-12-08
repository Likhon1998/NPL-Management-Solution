import { useMemo, useState } from 'react';
import { AlertTriangle, Calculator, FilePlus2, Info, Save, Send } from 'lucide-react';
import type { Loan } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useToast } from '../../hooks/useToast';
import {
  calculateDetailedSettlement,
  SETTLEMENT_CALC_ASSUMPTIONS,
} from '../../services/business';
import { getParamNumber, isLiveLoan } from '../../services/derived';
import { createSettlementProposal, prefillFromLoan, type SettlementInputPayload } from '../../services/settlementOps';
import { getItem } from '../../services/storage';
import { addDays, addMonths, formatBDT, todayISO } from '../../utils/format';

interface Props {
  mode: 'create' | 'calculator';
  loans: Loan[];
  customerNameOf: (customerId: string) => string;
  existingLoanIds: Set<string>;
  onCreated?: (settlementId: string) => void;
}

export function SettlementCalculatorForm({
  mode,
  loans,
  customerNameOf,
  existingLoanIds,
  onCreated,
}: Props) {
  const toast = useToast();
  const minPct = getParamNumber('SETTLE_MIN_RECOVERY', 60);

  const eligibleLoans = useMemo(
    () => loans.filter((l) => isLiveLoan(l) || l.status === 'Written Off'),
    [loans],
  );
  const initialLoan = eligibleLoans.find((l) => !existingLoanIds.has(l.id)) ?? eligibleLoans[0];

  const buildState = (loan?: Loan): SettlementInputPayload => {
    const startDate = addDays(todayISO(), 7);
    if (!loan) {
      return {
        loanId: '',
        settlementType: 'NPL',
        principalAmount: 1_500_000,
        chargedInterest: 240_000,
        interestSuspense: 180_000,
        unappliedInterest: 95_000,
        waivedChargedInterest: 120_000,
        waivedInterestSuspense: 144_000,
        waivedUnappliedInterest: 65_000,
        penaltyWaiver: 40_000,
        costOfFund: 45_000,
        legalCost: 35_000,
        auctionCost: 0,
        miscCost: 10_000,
        startDate,
        expiryDate: addMonths(startDate, 6),
        gracePeriodMonths: 1,
        interestRatePct: 6,
        installmentCount: 6,
        collateralDescription: 'Registered equitable mortgage ',
        justification: 'Borrower compromise settlement proposal .',
      };
    }
    const pf = prefillFromLoan(loan);
    return {
      loanId: loan.id,
      ...pf,
      startDate,
      expiryDate: addMonths(startDate, 6),
      gracePeriodMonths: 1,
      interestRatePct: 6,
      installmentCount: 6,
      justification: `${pf.settlementType} compromise settlement offer under recovery guidelines.`,
    };
  };

  const [form, setForm] = useState<SettlementInputPayload>(() => buildState(initialLoan));

  const setNum = (key: keyof SettlementInputPayload, val: string) => {
    const n = Math.max(0, Number(val) || 0);
    setForm((prev) => ({ ...prev, [key]: n }));
  };

  const onSelectLoan = (loanId: string) => {
    const loan = getItem('loans', loanId);
    if (!loan) {
      setForm((prev) => ({ ...prev, loanId: '' }));
      return;
    }
    setForm(buildState(loan));
  };

  const calc = useMemo(
    () =>
      calculateDetailedSettlement({
        settlementType: form.settlementType,
        principalAmount: form.principalAmount,
        chargedInterest: form.chargedInterest,
        interestSuspense: form.interestSuspense,
        unappliedInterest: form.unappliedInterest,
        waivedChargedInterest: form.waivedChargedInterest,
        waivedInterestSuspense: form.waivedInterestSuspense,
        waivedUnappliedInterest: form.waivedUnappliedInterest,
        penaltyWaiver: form.penaltyWaiver,
        costOfFund: form.costOfFund,
        legalCost: form.legalCost,
        auctionCost: form.auctionCost,
        miscCost: form.miscCost,
        startDate: form.startDate,
        expiryDate: form.expiryDate,
        gracePeriodMonths: form.gracePeriodMonths,
        interestRatePct: form.interestRatePct,
        installmentCount: form.installmentCount,
        minRecoveryPct: minPct,
      }),
    [form, minPct],
  );

  const selectedLoan = form.loanId ? getItem('loans', form.loanId) : undefined;
  const hasOpenProposal = !!(selectedLoan && existingLoanIds.has(selectedLoan.id));

  const handleCreate = (submitMode: 'Draft' | 'Proposed') => {
    if (!form.loanId) return toast.error('Select a loan account first');
    if (hasOpenProposal) return toast.warning('Open proposal exists', `Loan ${selectedLoan?.accountNo} already has an active settlement proposal.`);
    if (!form.justification.trim()) return toast.error('Justification is required');
    try {
      const created = createSettlementProposal(form, submitMode);
      toast.success(
        submitMode === 'Draft' ? 'Settlement draft saved' : 'Settlement submitted for approval',
        `${created.id} · Final settlement ${formatBDT(created.finalSettlementAmount ?? created.settlementAmount)} (loan balance untouched)`,
      );
      onCreated?.(created.id);
    } catch (err) {
      toast.error('Cannot save settlement', err instanceof Error ? err.message : 'Validation failed');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <div className="card space-y-4 p-4 xl:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            {mode === 'create' ? <FilePlus2 size={17} className="text-navy-700" /> : <Calculator size={17} className="text-navy-700" />}
            <div>
              <h3 className="text-sm font-bold text-navy-900">
                {mode === 'create' ? 'Create Settlement Proposal (NPL / Write-Off)' : 'Interactive Settlement Calculator'}
              </h3>
              <p className="text-[11px] text-slate-500">
                Original CBS loan balance is never modified when creating or approving a proposal.
              </p>
            </div>
          </div>
          <StatusBadge status={form.settlementType} />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">Loan Account (Auto-populates loan figures & collateral)</label>
            <select className="input h-9 w-full min-w-0 truncate" value={form.loanId} onChange={(e) => onSelectLoan(e.target.value)}>
              <option value="">-- Select Loan Account --</option>
              {eligibleLoans.map((l) => {
                const name = customerNameOf(l.customerId)
                const amount = formatBDT(l.outstanding || l.principalOutstanding)
                const full = `${l.accountNo} · ${name} [${l.status} / ${l.classification} · ${amount}]${existingLoanIds.has(l.id) ? ' (Has open settlement)' : ''}`
                return (
                  <option key={l.id} value={l.id} title={full}>
                    {l.accountNo} · {name}
                    {existingLoanIds.has(l.id) ? ' — open settlement' : ''}
                  </option>
                )
              })}
            </select>
            {hasOpenProposal && (
              <p className="mt-1 text-[11px] text-amber-700">
                Note: This loan already has an open settlement proposal — calculator preview works freely, or pick another account to create a new proposal.
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Settlement Type</label>
            <select
              className="input h-9 w-full"
              value={form.settlementType}
              onChange={(e) => setForm((p) => ({ ...p, settlementType: e.target.value as 'NPL' | 'Write-Off' }))}
            >
              <option value="NPL">NPL Settlement</option>
              <option value="Write-Off">Write-Off Settlement</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Principal Amount (৳)</label>
            <input type="number" min={0} className="input h-9 w-full" value={form.principalAmount} onChange={(e) => setNum('principalAmount', e.target.value)} />
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="mb-2 text-xs font-semibold text-navy-800">Interest Components & Waiver Allocation</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">Charged Interest (৳)</label>
              <input type="number" min={0} className="input h-8 w-full" value={form.chargedInterest} onChange={(e) => setNum('chargedInterest', e.target.value)} />
              <label className="mb-1 mt-2 block text-[11px] font-medium text-emerald-700">Waived Charged Int. (৳)</label>
              <input type="number" min={0} className="input h-8 w-full" value={form.waivedChargedInterest} onChange={(e) => setNum('waivedChargedInterest', e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">Interest Suspense (৳)</label>
              <input type="number" min={0} className="input h-8 w-full" value={form.interestSuspense} onChange={(e) => setNum('interestSuspense', e.target.value)} />
              <label className="mb-1 mt-2 block text-[11px] font-medium text-emerald-700">Waived Int. Suspense (৳)</label>
              <input type="number" min={0} className="input h-8 w-full" value={form.waivedInterestSuspense} onChange={(e) => setNum('waivedInterestSuspense', e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">Unapplied Interest (৳)</label>
              <input type="number" min={0} className="input h-8 w-full" value={form.unappliedInterest} onChange={(e) => setNum('unappliedInterest', e.target.value)} />
              <label className="mb-1 mt-2 block text-[11px] font-medium text-emerald-700">Waived Unapplied Int. (৳)</label>
              <input type="number" min={0} className="input h-8 w-full" value={form.waivedUnappliedInterest} onChange={(e) => setNum('waivedUnappliedInterest', e.target.value)} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Cost of Fund (৳)</label>
            <input type="number" min={0} className="input h-8 w-full" value={form.costOfFund} onChange={(e) => setNum('costOfFund', e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Legal Cost (৳)</label>
            <input type="number" min={0} className="input h-8 w-full" value={form.legalCost} onChange={(e) => setNum('legalCost', e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Auction Cost (৳)</label>
            <input type="number" min={0} className="input h-8 w-full" value={form.auctionCost} onChange={(e) => setNum('auctionCost', e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Miscellaneous Cost (৳)</label>
            <input type="number" min={0} className="input h-8 w-full" value={form.miscCost} onChange={(e) => setNum('miscCost', e.target.value)} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Settlement Start Date</label>
            <input type="date" className="input h-8 w-full" value={form.startDate} onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))} />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Expiry Date</label>
            <input type="date" className="input h-8 w-full" value={form.expiryDate} onChange={(e) => setForm((p) => ({ ...p, expiryDate: e.target.value }))} />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Grace Period (mo)</label>
            <input type="number" min={0} max={24} className="input h-8 w-full" value={form.gracePeriodMonths} onChange={(e) => setNum('gracePeriodMonths', e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Interest % (p.a.)</label>
            <input type="number" min={0} step="0.5" className="input h-8 w-full" value={form.interestRatePct} onChange={(e) => setNum('interestRatePct', e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600">Installments</label>
            <input type="number" min={1} max={60} className="input h-8 w-full" value={form.installmentCount} onChange={(e) => setNum('installmentCount', e.target.value)} />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Collateral Description</label>
            <textarea rows={2} className="input w-full py-1.5 text-xs" value={form.collateralDescription} onChange={(e) => setForm((p) => ({ ...p, collateralDescription: e.target.value }))} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Proposal Justification / Terms</label>
            <textarea rows={2} className="input w-full py-1.5 text-xs" value={form.justification} onChange={(e) => setForm((p) => ({ ...p, justification: e.target.value }))} />
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
          <button type="button" className="btn btn-secondary text-xs" disabled={hasOpenProposal} onClick={() => handleCreate('Draft')}>
            <Save size={14} /> Save Draft
          </button>
          <button type="button" className="btn btn-primary text-xs" disabled={hasOpenProposal} onClick={() => handleCreate('Proposed')}>
            <Send size={14} /> Submit for Approval
          </button>
        </div>
      </div>

      <div className="space-y-4 xl:col-span-5">
        <div className="card space-y-3 p-4">
          <div className="flex items-center justify-between">
            <h4 className="section-title">Detailed Calculation Breakdown</h4>
            <StatusBadge status={calc.belowMinimum ? 'Warning' : 'Normal'} />
          </div>

          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
            <div className="flex justify-between px-3 py-2"><span>Principal Amount</span><span className="font-medium">{formatBDT(form.principalAmount)}</span></div>
            <div className="flex justify-between px-3 py-2"><span>Charged Interest</span><span>{formatBDT(form.chargedInterest)}</span></div>
            <div className="flex justify-between px-3 py-2 text-slate-500"><span>Interest Suspense (Memo Reserve)</span><span>{formatBDT(form.interestSuspense)}</span></div>
            <div className="flex justify-between px-3 py-2"><span>Unapplied Interest</span><span>{formatBDT(form.unappliedInterest)}</span></div>
            <div className="flex justify-between px-3 py-2"><span>Cost of Fund + Legal + Auction + Misc Costs</span><span>{formatBDT(calc.totalCosts)}</span></div>
            <div className="flex justify-between bg-slate-50 px-3 py-2 font-semibold text-navy-900"><span>Gross Recoverable Claim Base</span><span>{formatBDT(calc.grossClaimBase)}</span></div>
            <div className="flex justify-between px-3 py-2 text-emerald-700"><span>Waived Charged Interest</span><span>− {formatBDT(calc.waivedChargedInterest)}</span></div>
            <div className="flex justify-between px-3 py-2 text-emerald-700"><span>Waived Unapplied Interest</span><span>− {formatBDT(calc.waivedUnappliedInterest)}</span></div>
            <div className="flex justify-between px-3 py-2 text-emerald-700"><span>Waived Interest Suspense (Memo Release)</span><span>({formatBDT(calc.waivedInterestSuspense)})</span></div>
            <div className="flex justify-between px-3 py-2 font-medium text-emerald-800"><span>Total Allocated Interest Waiver</span><span>{formatBDT(calc.waivedInterest)}</span></div>
            <div className="flex justify-between px-3 py-2"><span>Net Cash Settlement Base</span><span className="font-semibold">{formatBDT(calc.netCashSettlementBase)}</span></div>
            <div className="flex justify-between px-3 py-2 text-slate-600"><span>Installment Finance Interest ({form.interestRatePct}% over {form.installmentCount} mo)</span><span>+ {formatBDT(calc.settlementFinanceCharge)}</span></div>
            <div className="flex justify-between bg-navy-900 px-3 py-2.5 text-sm font-bold text-white">
              <span>Final Settlement Amount</span>
              <span>{formatBDT(calc.finalSettlementAmount)}</span>
            </div>
            <div className="flex justify-between bg-sky-50 px-3 py-2 font-semibold text-navy-800">
              <span>Installment Amount ({form.installmentCount}x · Grace {form.gracePeriodMonths}m)</span>
              <span>{formatBDT(calc.installmentAmount)} / installment</span>
            </div>
          </div>

          <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${calc.belowMinimum ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
            {calc.belowMinimum ? <AlertTriangle size={14} /> : <Info size={14} />}
            <span>
              Net Recovery Ratio: <strong>{calc.recoveryPct.toFixed(1)}%</strong> (Threshold: {minPct}%).{' '}
              {calc.belowMinimum ? 'Below policy threshold — Head Office justification required.' : 'Meets minimum recovery threshold.'}
            </span>
          </div>
        </div>

        <div className="card space-y-2 p-4 text-xs">
          <h4 className="section-title flex items-center gap-1.5">
            <Info size={14} className="text-sky-700" /> Calculation Assumptions
          </h4>
          <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-slate-600">
            {SETTLEMENT_CALC_ASSUMPTIONS.map((a, i) => <li key={i}>{a}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}

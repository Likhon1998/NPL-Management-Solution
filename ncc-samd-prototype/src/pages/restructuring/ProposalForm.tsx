import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Ban, CheckCheck, FilePlus2, Send, Sparkles } from 'lucide-react';
import type { GraceInterestTreatment, ProposalType, Restructuring } from '../../types';
import { Banner, KV, Section, useAct } from '../../components/rm/ui';
import { StatusBadge } from '../../components/common/StatusBadge';
import { useCollection, useRefs } from '../../hooks/useData';
import { getParamNumber, isLiveLoan } from '../../services/derived';
import {
  evaluateProposalEligibility,
  GRACE_INTEREST_TREATMENTS,
  projectProposalFinancials,
  PROPOSAL_TYPES,
} from '../../services/restructuringEngine';
import { createProposal, updateProposal } from '../../services/restructuringOps';
import { addMonths, formatBDT, todayISO } from '../../utils/format';

interface ProposalFormProps {
  defaultType: ProposalType;
  lockType?: boolean;
  existing?: Restructuring;
  onSaved?: (rec: Restructuring) => void;
  onCancel?: () => void;
}

export function ProposalForm({ defaultType, lockType = true, existing, onSaved, onCancel }: ProposalFormProps) {
  const loans = useCollection('loans');
  const customers = useCollection('customers');
  const branches = useCollection('branches');
  const templates = useCollection('reschedule_templates');
  const refs = useRefs();
  const act = useAct();

  const liveLoans = useMemo(() => loans.filter(isLiveLoan), [loans]);
  const defaultLoan = existing ? loans.find((l) => l.id === existing.loanId) : liveLoans[0];

  const [loanId, setLoanId] = useState(existing?.loanId ?? defaultLoan?.id ?? '');
  const [templateId, setTemplateId] = useState(existing?.templateId ?? '');
  const [type, setType] = useState<ProposalType>(existing?.type ?? defaultType);
  const [requestDate, setRequestDate] = useState(existing?.requestDate ?? todayISO());
  const [adjustmentDate, setAdjustmentDate] = useState(existing?.adjustmentDate ?? todayISO());
  const [existingOutstanding, setExistingOutstanding] = useState<number>(
    existing?.existingOutstanding ?? defaultLoan?.outstanding ?? 0,
  );
  const [gracePeriodMonths, setGracePeriodMonths] = useState<number>(existing?.gracePeriodMonths ?? (defaultType === 'Restructuring' ? 6 : 3));
  const [gracePeriodExpiryDate, setGracePeriodExpiryDate] = useState<string>(
    existing?.gracePeriodExpiryDate ?? addMonths(existing?.adjustmentDate ?? todayISO(), existing?.gracePeriodMonths ?? (defaultType === 'Restructuring' ? 6 : 3)),
  );
  const [graceInterestTreatment, setGraceInterestTreatment] = useState<GraceInterestTreatment>(
    existing?.graceInterestTreatment ?? (defaultType === 'OTS / Compromise' ? 'Waived / Exempt' : 'Capitalised'),
  );
  const [newDisbursementAmount, setNewDisbursementAmount] = useState<number>(
    existing?.newDisbursementAmount ?? 0,
  );
  const [rescheduleCount, setRescheduleCount] = useState<number>(existing?.rescheduleCount ?? 1);

  const minDownPct = getParamNumber('RESTR_MIN_DOWNPAY', 10);
  const initialDownPct = existing?.downPaymentPct ?? (defaultType === 'OTS / Compromise' ? 25 : minDownPct);
  const initialDownAmt =
    existing?.downPaymentAmount ??
    Math.round(((existing?.existingOutstanding ?? defaultLoan?.outstanding ?? 0) * initialDownPct) / 100);

  const [downPaymentAmount, setDownPaymentAmount] = useState<number>(initialDownAmt);
  const [downPaymentPct, setDownPaymentPct] = useState<number>(initialDownPct);
  const [newInterestRate, setNewInterestRate] = useState<number>(
    existing?.newInterestRate ?? (defaultType === 'OTS / Compromise' ? 0 : 11),
  );
  const [newTenureMonths, setNewTenureMonths] = useState<number>(
    existing?.newTenureMonths ?? (defaultType === 'OTS / Compromise' ? 12 : defaultType === 'Restructuring' ? 60 : 48),
  );
  const [otsOfferAmount, setOtsOfferAmount] = useState<number>(
    existing?.otsOfferAmount ?? Math.round((existing?.existingOutstanding ?? defaultLoan?.outstanding ?? 0) * 0.72),
  );
  const [customEmi, setCustomEmi] = useState<string>(existing ? String(existing.newEmi) : '');
  const [proposedTerms, setProposedTerms] = useState<string>(existing?.proposedTerms ?? '');
  const [remarks, setRemarks] = useState<string>(existing?.remarks ?? existing?.reason ?? '');

  const loan = loans.find((l) => l.id === loanId);
  const customer = loan ? customers.find((c) => c.id === loan.customerId) : undefined;
  const branch = loan ? branches.find((b) => b.id === loan.branchId) : undefined;
  const matchingTemplates = useMemo(
    () => templates.filter((t) => t.status === 'Active' && t.proposalType === type),
    [templates, type],
  );

  const applyTemplate = (tplId: string) => {
    setTemplateId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setDownPaymentPct(tpl.minDownPaymentPct);
    setDownPaymentAmount(Math.round((existingOutstanding * tpl.minDownPaymentPct) / 100));
    setNewInterestRate(tpl.defaultInterestRate);
    setNewTenureMonths(tpl.defaultTenureMonths);
    setGracePeriodMonths(tpl.defaultGraceMonths);
    setGraceInterestTreatment(tpl.graceInterestTreatment);
    setCustomEmi('');
  };

  // Sync outstanding & down payment when user switches loan on new proposal
  const handleLoanChange = (newId: string) => {
    setLoanId(newId);
    const picked = loans.find((l) => l.id === newId);
    if (picked) {
      setExistingOutstanding(picked.outstanding);
      const pct = downPaymentPct || minDownPct;
      setDownPaymentAmount(Math.round((picked.outstanding * pct) / 100));
      if (type === 'OTS / Compromise') {
        setOtsOfferAmount(Math.round(picked.outstanding * 0.72));
      }
      setCustomEmi('');
    }
  };

  useEffect(() => {
    setGracePeriodExpiryDate(addMonths(adjustmentDate || todayISO(), Math.max(0, gracePeriodMonths || 0)));
  }, [adjustmentDate, gracePeriodMonths]);

  const handleDownAmountChange = (val: number) => {
    const clean = Math.max(0, Math.round(val || 0));
    setDownPaymentAmount(clean);
    if (existingOutstanding > 0) {
      setDownPaymentPct(Math.round((clean / existingOutstanding) * 1000) / 10);
    }
    setCustomEmi('');
  };

  const handleDownPctChange = (pct: number) => {
    const cleanPct = Math.max(0, Math.min(100, pct || 0));
    setDownPaymentPct(cleanPct);
    setDownPaymentAmount(Math.round((existingOutstanding * cleanPct) / 100));
    setCustomEmi('');
  };

  const proj = useMemo(
    () =>
      projectProposalFinancials({
        type,
        existingOutstanding,
        downPaymentAmount,
        newDisbursementAmount,
        gracePeriodMonths,
        graceInterestTreatment,
        interestRate: newInterestRate,
        tenureMonths: newTenureMonths,
        adjustmentDate,
        otsOfferAmount: type === 'OTS / Compromise' ? otsOfferAmount : undefined,
      }),
    [
      type,
      existingOutstanding,
      downPaymentAmount,
      newDisbursementAmount,
      gracePeriodMonths,
      graceInterestTreatment,
      newInterestRate,
      newTenureMonths,
      adjustmentDate,
      otsOfferAmount,
    ],
  );

  const elig = useMemo(
    () => evaluateProposalEligibility(loan, type, proj.downPaymentPct, newTenureMonths, rescheduleCount),
    [loan, type, proj.downPaymentPct, newTenureMonths, rescheduleCount],
  );

  const effectiveEmi = customEmi !== '' && Number(customEmi) > 0 ? Math.round(Number(customEmi)) : proj.installmentAmount;

  const submit = (submitForApproval: boolean) => {
    const payload = {
      loanId,
      templateId: templateId || undefined,
      type,
      requestDate,
      existingOutstanding,
      proposedTerms: proposedTerms.trim() || proj.recommendedTermsSummary,
      gracePeriodMonths,
      gracePeriodExpiryDate,
      graceInterestTreatment,
      newDisbursementAmount: type === 'Restructuring' ? newDisbursementAmount : 0,
      rescheduleCount,
      downPaymentAmount,
      downPaymentPct: proj.downPaymentPct,
      adjustmentDate,
      newInterestRate,
      newEmi: effectiveEmi,
      newTenureMonths,
      otsOfferAmount: type === 'OTS / Compromise' ? otsOfferAmount : undefined,
      reason: remarks.trim(),
      remarks: remarks.trim(),
      submitForApproval,
    };

    const rec = act(
      () => (existing ? updateProposal(existing.id, payload) : createProposal(payload)),
      existing
        ? 'Proposal updated (Simulated — original loan balance preserved)'
        : submitForApproval
          ? 'Proposal submitted for supervisor approval (Simulated)'
          : 'Draft proposal saved (Simulated)',
      (r) => `${r.id} · ${r.memoRef ?? ''}`,
    );
    if (rec && onSaved) onSaved(rec);
  };

  return (
    <div className="space-y-4">
      <Banner tone="warning" title="Simulated Proposal Workspace — Original Loan Balance Protected">
        Creating or submitting a {type} proposal is strictly simulated and persisted in the proposal ledger with full audit trail. Original loan account balances are never silently altered.
      </Banner>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Section
            title={existing ? `Edit ${type} Proposal — ${existing.id}` : `New ${type} Proposal`}
            subtitle="All 17 regulatory & structuring fields"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="label">Loan Account *</label>
                <select
                  className="input"
                  value={loanId}
                  disabled={!!existing}
                  onChange={(e) => handleLoanChange(e.target.value)}
                >
                  <option value="">Select a live loan account…</option>
                  {liveLoans.map((l) => (
                    <option
                      key={l.id}
                      value={l.id}
                      title={`${refs.loanLabel(l.id)} · ${l.classification} · ${l.dpd} DPD (${formatBDT(l.outstanding)})`}
                    >
                      {refs.loanLabel(l.id)} · {l.classification} · {l.dpd} DPD
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label">Proposal Type *</label>
                <select
                  className="input"
                  value={type}
                  disabled={lockType || !!existing}
                  onChange={(e) => {
                    const nextType = e.target.value as ProposalType;
                    setType(nextType);
                    setTemplateId('');
                    if (nextType !== 'Restructuring') setNewDisbursementAmount(0);
                  }}
                >
                  {PROPOSAL_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="label">Reschedule &amp; Memo Template (Module 12)</label>
                <select className="input" value={templateId} onChange={(e) => applyTemplate(e.target.value)}>
                  <option value="">Custom terms (or select a configured template to pre-fill…)</option>
                  {matchingTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} — DP {t.minDownPaymentPct}% · {t.defaultInterestRate}% p.a. · {t.defaultTenureMonths}m · Grace {t.defaultGraceMonths}m
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-slate-500">Borrower:</span>{' '}
                    <b className="text-navy-900">{customer?.name ?? '—'}</b>{' '}
                    <span className="text-slate-500">(CIF: {customer?.cif ?? '—'})</span>
                    {branch && <span className="ml-2 text-slate-500">· {branch.name}</span>}
                  </div>
                  {loan && (
                    <div className="flex items-center gap-2">
                      <StatusBadge status={loan.classification} />
                      <span className="text-slate-600">{loan.dpd} DPD · Current EMI {formatBDT(loan.emi)}</span>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="label">Existing Outstanding (BDT) *</label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  value={existingOutstanding}
                  onChange={(e) => setExistingOutstanding(Number(e.target.value))}
                />
              </div>

              <div>
                <label className="label">Request Date *</label>
                <input
                  type="date"
                  className="input"
                  value={requestDate}
                  onChange={(e) => setRequestDate(e.target.value)}
                />
              </div>

              <div>
                <label className="label">Adjustment Date *</label>
                <input
                  type="date"
                  className="input"
                  value={adjustmentDate}
                  onChange={(e) => setAdjustmentDate(e.target.value)}
                />
              </div>

              <div>
                <label className="label">Down-Payment Amount (BDT) *</label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  value={downPaymentAmount}
                  onChange={(e) => handleDownAmountChange(Number(e.target.value))}
                />
              </div>

              <div>
                <label className="label">Down-Payment Percentage (%) *</label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  max={100}
                  step="0.5"
                  value={downPaymentPct}
                  onChange={(e) => handleDownPctChange(Number(e.target.value))}
                />
              </div>

              <div>
                <label className="label">Number of Rescheduling Times *</label>
                <input
                  type="number"
                  className="input"
                  min={1}
                  max={5}
                  value={rescheduleCount}
                  onChange={(e) => setRescheduleCount(Number(e.target.value))}
                />
              </div>

              <div>
                <label className="label">Grace Period (Months)</label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  max={24}
                  value={gracePeriodMonths}
                  onChange={(e) => setGracePeriodMonths(Number(e.target.value))}
                />
              </div>

              <div>
                <label className="label">Grace Period Expiry Date</label>
                <input
                  type="date"
                  className="input"
                  value={gracePeriodExpiryDate}
                  onChange={(e) => setGracePeriodExpiryDate(e.target.value)}
                />
              </div>

              <div>
                <label className="label">Grace Period Interest Treatment *</label>
                <select
                  className="input"
                  value={graceInterestTreatment}
                  onChange={(e) => setGraceInterestTreatment(e.target.value as GraceInterestTreatment)}
                >
                  {GRACE_INTEREST_TREATMENTS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label">
                  New Disbursement Amount {type === 'Restructuring' ? '(if applicable)' : '(N/A)'}
                </label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  disabled={type !== 'Restructuring'}
                  value={type === 'Restructuring' ? newDisbursementAmount : 0}
                  onChange={(e) => setNewDisbursementAmount(Number(e.target.value))}
                />
              </div>

              <div>
                <label className="label">Interest Rate (% p.a.) *</label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  max={40}
                  step="0.25"
                  value={newInterestRate}
                  onChange={(e) => {
                    setNewInterestRate(Number(e.target.value));
                    setCustomEmi('');
                  }}
                />
              </div>

              <div>
                <label className="label">Tenure (Months) *</label>
                <input
                  type="number"
                  className="input"
                  min={1}
                  max={180}
                  value={newTenureMonths}
                  onChange={(e) => {
                    setNewTenureMonths(Number(e.target.value));
                    setCustomEmi('');
                  }}
                />
              </div>

              {type === 'OTS / Compromise' && (
                <div>
                  <label className="label">OTS Compromise Offer (BDT) *</label>
                  <input
                    type="number"
                    className="input"
                    min={0}
                    value={otsOfferAmount}
                    onChange={(e) => setOtsOfferAmount(Number(e.target.value))}
                  />
                </div>
              )}

              <div>
                <label className="label">Installment Amount (BDT)</label>
                <input
                  type="number"
                  className="input"
                  min={0}
                  value={effectiveEmi}
                  onChange={(e) => setCustomEmi(e.target.value)}
                />
                <span className="text-[10px] text-slate-400">Auto-projected: {formatBDT(proj.installmentAmount)}/mo</span>
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <div className="flex items-center justify-between">
                  <label className="label">Proposed Terms Summary *</label>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-navy-700 hover:underline"
                    onClick={() => setProposedTerms(proj.recommendedTermsSummary)}
                  >
                    <Sparkles size={11} /> Auto-fill from calculated terms
                  </button>
                </div>
                <textarea
                  rows={2}
                  className="input"
                  value={proposedTerms}
                  onChange={(e) => setProposedTerms(e.target.value)}
                  placeholder={proj.recommendedTermsSummary}
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="label">Remarks / Business Justification *</label>
                <textarea
                  rows={2}
                  className="input"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Cash-flow recovery rationale, borrower commitment, collateral coverage & branch recommendation…"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
              {onCancel && (
                <button type="button" className="btn btn-secondary" onClick={onCancel}>
                  Cancel
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!loan || !elig.eligible}
                onClick={() => submit(false)}
              >
                <FilePlus2 size={14} /> {existing ? 'Save changes (Simulated)' : 'Save Draft (Simulated)'}
              </button>
              {!existing && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!loan || !elig.eligible}
                  onClick={() => submit(true)}
                >
                  <Send size={14} /> Submit for Supervisor Approval
                </button>
              )}
            </div>
          </Section>
        </div>

        {/* Right rail: Eligibility & Simulated Projection */}
        <div className="space-y-4">
          <Section
            title="Simulated Repayment Projection"
            subtitle="Original ledger balance untouched"
            action={<StatusBadge status="Simulated" />}
          >
            <div className="divide-y divide-slate-100">
              <KV label="Existing Outstanding (Original)" value={formatBDT(proj.existingOutstanding)} />
              <KV label="Down Payment" value={`${formatBDT(proj.downPaymentAmount)} (${proj.downPaymentPct}%)`} />
              {type === 'Restructuring' && (
                <KV label="New Disbursement" value={formatBDT(proj.newDisbursementAmount)} />
              )}
              <KV label="Grace Period & Expiry" value={`${proj.gracePeriodMonths} mo · ${proj.gracePeriodExpiryDate}`} />
              <KV label="Grace Interest Estimate" value={`${formatBDT(proj.graceInterestEstimate)} (${graceInterestTreatment})`} />
              <KV label="Financed Principal" value={formatBDT(proj.financedPrincipal)} />
              <KV label="Projected Installment" value={<span className="text-base font-bold text-navy-900">{formatBDT(effectiveEmi)}</span>} />
              {type === 'OTS / Compromise' && (
                <KV label="OTS Waiver (Simulated)" value={<span className="font-semibold text-amber-700">{formatBDT(proj.otsWaiverAmount)}</span>} />
              )}
              <KV label="Total Projected Payable" value={formatBDT(proj.totalPayable)} />
            </div>
          </Section>

          <Section title="Policy & BRPD Eligibility Checks">
            <div className="space-y-2">
              {elig.checks.map((c) => (
                <div key={c.label} className="flex items-start justify-between gap-2 rounded-md border border-slate-100 bg-slate-50 px-2.5 py-2 text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-slate-700">
                    {c.ok ? (
                      <CheckCheck size={14} className="shrink-0 text-emerald-600" />
                    ) : (
                      <Ban size={14} className="shrink-0 text-red-500" />
                    )}
                    {c.label}
                  </span>
                  <span className="text-right text-[11px] text-slate-500">{c.detail}</span>
                </div>
              ))}
              {!elig.eligible && (
                <div className="flex items-center gap-1.5 rounded-md bg-red-50 px-2.5 py-2 text-[11px] text-red-700">
                  <AlertTriangle size={14} className="shrink-0" /> Adjust terms above to satisfy policy rules before saving.
                </div>
              )}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}

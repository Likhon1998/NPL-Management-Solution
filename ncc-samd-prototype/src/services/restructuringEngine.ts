/**
 * Module 11 — Rescheduling & Restructuring engine (PURE).
 *
 * SIMULATION NOTICE: Proposal projections, approvals, OTS / compromise schedules,
 * memos and simulated executions are strictly simulated and DO NOT modify original
 * loan ledger balances.
 */
import type {
  Branch,
  Customer,
  GraceInterestTreatment,
  Loan,
  ProposalType,
  RecoveryManager,
  Restructuring,
} from '../types';
import { addMonths, calcEmi, formatBDT } from '../utils/format';
import { getParamNumber, isLiveLoan } from './derived';

export const PROPOSAL_TYPES: ProposalType[] = ['Rescheduling', 'Restructuring', 'OTS / Compromise'];
export const PROPOSAL_STATUSES: Restructuring['status'][] = ['Draft', 'Under Review', 'Approved', 'Rejected', 'Implemented'];
export const GRACE_INTEREST_TREATMENTS: GraceInterestTreatment[] = [
  'Capitalised',
  'Deferred (Separate Ledger)',
  'Payable Monthly',
  'Waived / Exempt',
];

export interface EligibilityCheck {
  label: string;
  ok: boolean;
  detail: string;
}

export function evaluateProposalEligibility(
  loan: Loan | undefined,
  type: ProposalType,
  downPct: number,
  tenureMonths: number,
  rescheduleCount = 1,
): { checks: EligibilityCheck[]; eligible: boolean } {
  const maxDpd = getParamNumber('RESTR_MAX_DPD', 269);
  const minDown = getParamNumber('RESTR_MIN_DOWNPAY', 10);
  const maxTenure = getParamNumber('RESTR_MAX_TENURE', 120);
  const minOtsPct = getParamNumber('SETTLE_MIN_RECOVERY', 60);

  const checks: EligibilityCheck[] = [
    {
      label: 'Loan account is live',
      ok: !!loan && isLiveLoan(loan),
      detail: loan ? `${loan.status} (${loan.classification})` : 'Select a loan',
    },
    ...(type === 'OTS / Compromise'
      ? [
          {
            label: `Recovery ≥ ${minOtsPct}% benchmark`,
            ok: downPct >= minOtsPct || tenureMonths <= 24,
            detail: `${downPct.toFixed(1)}% upfront / ${tenureMonths} mo OTS window`,
          },
        ]
      : [
          {
            label: `DPD ≤ ${maxDpd} (or special committee review)`,
            ok: !!loan && (loan.dpd <= maxDpd || type === 'Restructuring'),
            detail: loan ? `${loan.dpd} DPD` : '—',
          },
          {
            label: `Down payment ≥ ${minDown}%`,
            ok: downPct >= minDown,
            detail: `${downPct.toFixed(1)}% proposed`,
          },
          {
            label: `Tenure ≤ ${maxTenure} months`,
            ok: tenureMonths > 0 && tenureMonths <= maxTenure,
            detail: `${tenureMonths} months`,
          },
          {
            label: 'Rescheduling cycle count (BRPD limit ≤ 3)',
            ok: rescheduleCount >= 1 && rescheduleCount <= 3,
            detail: `Attempt #${rescheduleCount}`,
          },
        ]),
  ];

  return { checks, eligible: checks.every((c) => c.ok) };
}

export interface ProposalProjectionInput {
  type: ProposalType;
  existingOutstanding: number;
  downPaymentAmount: number;
  newDisbursementAmount: number;
  gracePeriodMonths: number;
  graceInterestTreatment: GraceInterestTreatment;
  interestRate: number;
  tenureMonths: number;
  adjustmentDate: string;
  otsOfferAmount?: number;
}

export interface ProposalProjection {
  existingOutstanding: number;
  downPaymentAmount: number;
  downPaymentPct: number;
  newDisbursementAmount: number;
  gracePeriodMonths: number;
  gracePeriodExpiryDate: string;
  graceInterestEstimate: number;
  financedPrincipal: number;
  installmentAmount: number;
  totalPayable: number;
  totalInterest: number;
  otsWaiverAmount: number;
  recommendedTermsSummary: string;
}

export function projectProposalFinancials(i: ProposalProjectionInput): ProposalProjection {
  const existing = Math.max(0, Math.round(Number(i.existingOutstanding) || 0));
  const downAmt = Math.max(0, Math.min(existing, Math.round(Number(i.downPaymentAmount) || 0)));
  const downPct = existing > 0 ? Math.round((downAmt / existing) * 1000) / 10 : 0;
  const newDisb = i.type === 'Restructuring' ? Math.max(0, Math.round(Number(i.newDisbursementAmount) || 0)) : 0;
  const graceMo = Math.max(0, Math.round(Number(i.gracePeriodMonths) || 0));
  const rate = Math.max(0, Number(i.interestRate) || 0);
  const tenure = Math.max(1, Math.round(Number(i.tenureMonths) || 1));
  const adjDate = i.adjustmentDate || new Date().toISOString().slice(0, 10);
  const graceExpiry = addMonths(adjDate, graceMo);

  const baseAfterDown = Math.max(0, existing - downAmt + newDisb);
  const graceInterestEstimate =
    graceMo > 0 ? Math.round(baseAfterDown * (rate / 100) * (graceMo / 12)) : 0;

  let financedPrincipal = baseAfterDown;
  if (i.graceInterestTreatment === 'Capitalised') {
    financedPrincipal = baseAfterDown + graceInterestEstimate;
  }

  let installmentAmount = 0;
  let totalPayable = 0;
  let otsWaiverAmount = 0;

  if (i.type === 'OTS / Compromise') {
    const offer = Math.max(downAmt, Math.round(Number(i.otsOfferAmount ?? Math.round(existing * 0.7)) || 0));
    const remainingOts = Math.max(0, offer - downAmt);
    financedPrincipal = remainingOts;
    installmentAmount = tenure > 0 ? Math.round(remainingOts / tenure) : remainingOts;
    totalPayable = offer;
    otsWaiverAmount = Math.max(0, existing - offer);
  } else {
    const repayMonths = Math.max(1, tenure - (i.graceInterestTreatment === 'Payable Monthly' ? 0 : Math.min(graceMo, tenure - 1)));
    installmentAmount = calcEmi(financedPrincipal, rate, repayMonths);
    totalPayable =
      downAmt +
      installmentAmount * repayMonths +
      (i.graceInterestTreatment === 'Deferred (Separate Ledger)' ? graceInterestEstimate : 0);
  }

  const totalInterest = Math.max(0, totalPayable - downAmt - baseAfterDown);
  const recommendedTermsSummary =
    i.type === 'OTS / Compromise'
      ? `OTS compromise offer ${formatBDT(totalPayable)} (waiver ${formatBDT(otsWaiverAmount)}), down payment ${formatBDT(downAmt)} (${downPct}%), balance in ${tenure} mo @ ${formatBDT(installmentAmount)}/mo.`
      : `${i.type}: ${tenure} mo @ ${rate}% p.a., down payment ${formatBDT(downAmt)} (${downPct}%), ${graceMo} mo grace (${i.graceInterestTreatment}), EMI ${formatBDT(installmentAmount)}${newDisb > 0 ? `, new disbursement ${formatBDT(newDisb)}` : ''}.`;

  return {
    existingOutstanding: existing,
    downPaymentAmount: downAmt,
    downPaymentPct: downPct,
    newDisbursementAmount: newDisb,
    gracePeriodMonths: graceMo,
    gracePeriodExpiryDate: graceExpiry,
    graceInterestEstimate,
    financedPrincipal,
    installmentAmount,
    totalPayable,
    totalInterest,
    otsWaiverAmount,
    recommendedTermsSummary,
  };
}

export interface ProposalDashboardSummary {
  totalProposals: number;
  reschedulingCount: number;
  restructuringCount: number;
  otsCount: number;
  draftCount: number;
  underReviewCount: number;
  approvedCount: number;
  rejectedCount: number;
  simulatedImplementedCount: number;
  totalExistingExposure: number;
  totalProposedDownPayment: number;
  byType: { name: string; count: number; exposure: number; color: string }[];
  byStatus: { status: string; count: number; exposure: number }[];
}

export function summarizeProposalDashboard(proposals: Restructuring[], loans: Loan[]): ProposalDashboardSummary {
  const loanMap = new Map(loans.map((l) => [l.id, l]));
  const expOf = (r: Restructuring) => r.existingOutstanding ?? loanMap.get(r.loanId)?.outstanding ?? 0;
  const dpOf = (r: Restructuring) => r.downPaymentAmount ?? Math.round((expOf(r) * r.downPaymentPct) / 100);

  const rescheduling = proposals.filter((p) => p.type === 'Rescheduling');
  const restructuring = proposals.filter((p) => p.type === 'Restructuring');
  const ots = proposals.filter((p) => p.type === 'OTS / Compromise');

  const byType = [
    { name: 'Rescheduling', count: rescheduling.length, exposure: rescheduling.reduce((s, r) => s + expOf(r), 0), color: '#173a74' },
    { name: 'Restructuring', count: restructuring.length, exposure: restructuring.reduce((s, r) => s + expOf(r), 0), color: '#7c3aed' },
    { name: 'OTS / Compromise', count: ots.length, exposure: ots.reduce((s, r) => s + expOf(r), 0), color: '#0d9488' },
  ].filter((x) => x.count > 0);

  const byStatus = PROPOSAL_STATUSES.map((st) => {
    const mine = proposals.filter((p) => p.status === st);
    return { status: st, count: mine.length, exposure: mine.reduce((s, r) => s + expOf(r), 0) };
  });

  return {
    totalProposals: proposals.length,
    reschedulingCount: rescheduling.length,
    restructuringCount: restructuring.length,
    otsCount: ots.length,
    draftCount: proposals.filter((p) => p.status === 'Draft').length,
    underReviewCount: proposals.filter((p) => p.status === 'Under Review').length,
    approvedCount: proposals.filter((p) => p.status === 'Approved').length,
    rejectedCount: proposals.filter((p) => p.status === 'Rejected').length,
    simulatedImplementedCount: proposals.filter((p) => p.status === 'Implemented').length,
    totalExistingExposure: proposals.reduce((s, r) => s + expOf(r), 0),
    totalProposedDownPayment: proposals.reduce((s, r) => s + dpOf(r), 0),
    byType,
    byStatus,
  };
}

export interface ProposalMemoData {
  memoRef: string;
  generatedAt: string;
  proposal: Restructuring;
  loan?: Loan;
  customer?: Customer;
  branch?: Branch;
  rm?: RecoveryManager;
  existingOutstanding: number;
  downPaymentAmount: number;
  gracePeriodMonths: number;
  graceExpiryDate: string;
  graceInterestTreatment: string;
  newDisbursementAmount: number;
  rescheduleCount: number;
}

export function buildProposalMemoData(
  proposal: Restructuring,
  loans: Loan[],
  customers: Customer[],
  branches: Branch[],
  rms: RecoveryManager[],
): ProposalMemoData {
  const loan = loans.find((l) => l.id === proposal.loanId);
  const customer = loan ? customers.find((c) => c.id === loan.customerId) : undefined;
  const branch = loan ? branches.find((b) => b.id === loan.branchId) : undefined;
  const rm = loan ? rms.find((r) => r.id === loan.rmId) : undefined;
  const existingOutstanding = proposal.existingOutstanding ?? loan?.outstanding ?? 0;
  const downPaymentAmount = proposal.downPaymentAmount ?? Math.round((existingOutstanding * proposal.downPaymentPct) / 100);
  const gracePeriodMonths = proposal.gracePeriodMonths ?? 0;
  const adjDate = proposal.adjustmentDate ?? proposal.requestDate;
  const graceExpiryDate = proposal.gracePeriodExpiryDate ?? addMonths(adjDate, gracePeriodMonths);

  return {
    memoRef: proposal.memoRef ?? `NCC/REC/MEMO/${proposal.requestDate.slice(0, 4)}/${proposal.id}`,
    generatedAt: proposal.memoGeneratedAt ?? proposal.updatedAt,
    proposal,
    loan,
    customer,
    branch,
    rm,
    existingOutstanding,
    downPaymentAmount,
    gracePeriodMonths,
    graceExpiryDate,
    graceInterestTreatment: proposal.graceInterestTreatment ?? 'Capitalised',
    newDisbursementAmount: proposal.newDisbursementAmount ?? 0,
    rescheduleCount: proposal.rescheduleCount ?? 1,
  };
}

import type { Loan, Settlement, SettlementInstallment } from '../types';
import { getAll, getItem } from './storage';
import { createAuditLog, createRecord, updateRecord } from './repository';
import { applyPaymentToLoan, calculateDetailedSettlement, settleLoanPatch } from './business';
import { assertAnyModulePermission, assertModulePermission } from './auth';
import { getParamNumber } from './derived';
import { updateLoanAndRefreshRelatedData } from './loanService';
import { getActor } from './session';
import { formatBDT, todayISO } from '../utils/format';

const MODULE = 'Settlement Management';

export interface SettlementInputPayload {
  loanId: string;
  settlementType: 'NPL' | 'Write-Off';
  principalAmount: number;
  chargedInterest: number;
  interestSuspense: number;
  unappliedInterest: number;
  waivedChargedInterest: number;
  waivedInterestSuspense: number;
  waivedUnappliedInterest: number;
  penaltyWaiver: number;
  costOfFund: number;
  legalCost: number;
  auctionCost: number;
  miscCost: number;
  startDate: string;
  expiryDate: string;
  gracePeriodMonths: number;
  interestRatePct: number;
  installmentCount: number;
  collateralDescription: string;
  justification: string;
  assumptionsNote?: string;
}

export function prefillFromLoan(loan: Loan) {
  const cols = getAll('collaterals').filter((c) => c.loanId === loan.id && c.status !== 'Sold' && c.status !== 'Released');
  const legalCosts = getAll('legal_costs').filter((c) => c.loanId === loan.id).reduce((s, c) => s + (c.amount ?? 0), 0);
  const woExpenses = getAll('write_off_expenses').filter((e) => e.loanId === loan.id).reduce((s, e) => s + (e.amount ?? 0), 0);
  const hasAuction = getAll('auctions').some((a) => a.loanId === loan.id);
  const colDesc = cols.length
    ? cols.map((c) => `${c.type}: ${c.description} (MV ${formatBDT(c.marketValue)}, FSV ${formatBDT(c.forcedSaleValue)})`).join(' | ')
    : loan.collateralSummary || 'Unsecured / Personal Guarantee';

  const settlementType: 'NPL' | 'Write-Off' = loan.status === 'Written Off' ? 'Write-Off' : 'NPL';
  const defaultWaiverCharged = Math.round(loan.interest * 0.5);
  const defaultWaiverSuspense = Math.round(loan.interestSuspense * 0.8);
  const defaultWaiverUnapplied = Math.round(loan.unappliedInterest * 0.75);

  return {
    settlementType,
    principalAmount: loan.principalOutstanding,
    chargedInterest: loan.interest,
    interestSuspense: loan.interestSuspense,
    unappliedInterest: loan.unappliedInterest,
    waivedChargedInterest: defaultWaiverCharged,
    waivedInterestSuspense: defaultWaiverSuspense,
    waivedUnappliedInterest: defaultWaiverUnapplied,
    penaltyWaiver: Math.round(loan.penalInterest + loan.charges),
    costOfFund: Math.round(loan.principalOutstanding * 0.03),
    legalCost: legalCosts > 0 ? legalCosts : Math.round(loan.charges * 0.6),
    auctionCost: hasAuction ? 35_000 : 0,
    miscCost: woExpenses > 0 ? woExpenses : 10_000,
    collateralDescription: colDesc,
  };
}

function buildRecordFields(payload: SettlementInputPayload, status: Settlement['status']) {
  const minPct = getParamNumber('SETTLE_MIN_RECOVERY', 60);
  const loan = getItem('loans', payload.loanId);
  if (!loan) throw new Error('Selected loan not found');

  const calc = calculateDetailedSettlement({
    ...payload,
    minRecoveryPct: minPct,
  });

  return {
    loanId: loan.id,
    settlementType: payload.settlementType,
    outstandingAtProposal: loan.outstanding || calc.grossClaimBase,
    principalAmount: payload.principalAmount,
    chargedInterest: payload.chargedInterest,
    interestSuspense: payload.interestSuspense,
    unappliedInterest: payload.unappliedInterest,
    waivedChargedInterest: calc.waivedChargedInterest,
    waivedInterestSuspense: calc.waivedInterestSuspense,
    waivedUnappliedInterest: calc.waivedUnappliedInterest,
    waivedInterest: calc.waivedInterest,
    interestWaiver: calc.waivedChargedInterest + calc.waivedUnappliedInterest,
    penaltyWaiver: calc.penaltyWaiver,
    costOfFund: payload.costOfFund,
    legalCost: payload.legalCost,
    auctionCost: payload.auctionCost,
    miscCost: payload.miscCost,
    finalSettlementAmount: calc.finalSettlementAmount,
    settlementAmount: calc.finalSettlementAmount,
    paidAmount: 0,
    proposedDate: todayISO(),
    startDate: payload.startDate,
    expiryDate: payload.expiryDate,
    gracePeriodMonths: payload.gracePeriodMonths,
    interestRatePct: payload.interestRatePct,
    installmentCount: payload.installmentCount,
    installmentAmount: calc.installmentAmount,
    collateralDescription: payload.collateralDescription,
    assumptionsNote: payload.assumptionsNote ?? 'settlement calculation; original CBS loan balance unchanged until simulated payment is recorded.',
    installmentSchedule: calc.schedule,
    status,
    submittedAt: status === 'Proposed' ? new Date().toISOString() : undefined,
    justification: payload.justification,
  };
}

/**
 * Create a new settlement proposal (either Draft or Proposed).
 * NEVER modifies the original loan balance!
 */
export function createSettlementProposal(payload: SettlementInputPayload, mode: 'Draft' | 'Proposed'): Settlement {
  const open = getAll('settlements').some(
    (s) => s.loanId === payload.loanId && !['Rejected', 'Settled'].includes(s.status),
  );
  if (open) {
    const loan = getItem('loans', payload.loanId);
    throw new Error(`Loan ${loan?.accountNo ?? payload.loanId} already has an open settlement proposal.`);
  }
  const fields = buildRecordFields(payload, mode);
  const created = createRecord('settlements', fields, {
    action: mode === 'Draft' ? 'SAVE_DRAFT' : 'CREATE',
    description: `${payload.settlementType} settlement ${mode === 'Draft' ? 'draft saved' : 'proposal submitted'} for ${formatBDT(fields.finalSettlementAmount ?? fields.settlementAmount)} (original loan balance untouched)`,
  });
  return created;
}

export function submitDraftSettlement(id: string): Settlement | undefined {
  assertAnyModulePermission('settlement', ['create', 'edit'], 'Submit settlement');
  const s = getItem('settlements', id);
  if (!s || s.status !== 'Draft') return undefined;
  return updateRecord(
    'settlements',
    id,
    { status: 'Proposed', submittedAt: new Date().toISOString(), proposedDate: todayISO() },
    { action: 'SUBMIT', description: `Submitted draft settlement ${id} for branch/head-office approval` },
  );
}

export function advanceSettlementWorkflow(
  id: string,
  targetStatus: 'Branch Approved' | 'Approved' | 'Rejected',
  remarks?: string,
): Settlement | undefined {
  assertModulePermission('settlement', 'approve', 'Settlement approval');
  const s = getItem('settlements', id);
  if (!s) return undefined;

  if (targetStatus === 'Branch Approved' && s.status !== 'Proposed') {
    throw new Error('Only Proposed settlements can be branch-approved.');
  }
  if (targetStatus === 'Approved' && s.status !== 'Branch Approved') {
    throw new Error('Final approval requires Branch Approved status first (Proposed → Branch Approved → Approved).');
  }
  if (targetStatus === 'Rejected' && !['Proposed', 'Branch Approved'].includes(s.status)) {
    throw new Error('Only Proposed or Branch Approved settlements can be rejected.');
  }
  if (targetStatus === 'Rejected' && !remarks?.trim()) {
    throw new Error('Rejection remarks are required.');
  }

  const actor = getActor().name;
  const actionMap = {
    'Branch Approved': 'BRANCH_APPROVE',
    Approved: 'APPROVE',
    Rejected: 'REJECT',
  } as const;
  return updateRecord(
    'settlements',
    id,
    {
      status: targetStatus,
      approver: actor,
      approvalRemarks: remarks || s.approvalRemarks,
      approvedAt: targetStatus === 'Approved' ? new Date().toISOString() : s.approvedAt,
    },
    {
      action: actionMap[targetStatus],
      description: `Settlement ${id} → ${targetStatus}${remarks ? ` (${remarks})` : ''}. Original loan balance remains unchanged until payment.`,
    },
  );
}

/**
 * Separately recorded simulated payment against an approved settlement.
 * ONLY this action posts a Recovery and updates the loan recovery data / closes the loan when fully settled.
 */
export function recordSettlementPayment(
  settlementId: string,
  amount: number,
  date: string,
  mode: 'Cash' | 'Cheque' | 'Bank Transfer' | 'Mobile Banking',
  reference: string,
  remarks?: string,
): { settlement: Settlement; done: boolean } {
  assertAnyModulePermission('settlement', ['create', 'edit', 'approve'], 'Record settlement payment');
  const s = getItem('settlements', settlementId);
  if (!s) throw new Error('Settlement record not found');
  if (!['Approved', 'Partially Paid'].includes(s.status)) {
    throw new Error('Payments can only be recorded against Approved or Partially Paid settlements.');
  }
  const loan = getItem('loans', s.loanId);
  if (!loan) throw new Error('Linked loan record not found');

  const targetTotal = s.finalSettlementAmount ?? s.settlementAmount;
  const payAmt = Math.max(0, Math.min(amount, Math.max(0, targetTotal - s.paidAmount)));
  if (payAmt <= 0) throw new Error('Payment amount must be greater than zero and not exceed remaining settlement balance.');

  const rec = createRecord(
    'recoveries',
    {
      loanId: loan.id,
      rmId: loan.rmId,
      date,
      amount: payAmt,
      mode,
      reference: reference || `SETTLE-${s.id}`,
      remarks: remarks || `Simulated settlement installment against ${s.id}`,
      source: 'Settlement',
      allocation: applyPaymentToLoan(loan, payAmt, date).allocation,
    },
    {
      action: 'RECOVERY_POSTED',
      description: `Recorded simulated settlement payment ${formatBDT(payAmt)} against ${s.id} (${loan.accountNo})`,
    },
  );

  const newPaid = s.paidAmount + payAmt;
  const done = newPaid >= targetTotal - 1;

  // Allocate payment across installmentSchedule rows
  let rem = payAmt;
  const existingSchedule: SettlementInstallment[] = (s.installmentSchedule && s.installmentSchedule.length)
    ? s.installmentSchedule.map((row) => ({ ...row }))
    : [{ installmentNo: 1, dueDate: s.expiryDate ?? date, amount: targetTotal, paidAmount: s.paidAmount, status: s.paidAmount >= targetTotal ? 'Paid' : 'Pending' }];

  for (const row of existingSchedule) {
    if (rem <= 0) break;
    const needed = Math.max(0, row.amount - row.paidAmount);
    if (needed <= 0) continue;
    const take = Math.min(rem, needed);
    row.paidAmount += take;
    rem -= take;
    row.status = row.paidAmount >= row.amount - 1 ? 'Paid' : 'Partial';
    if (row.status === 'Paid') row.paidOn = date;
  }

  const updated = updateRecord(
    'settlements',
    s.id,
    {
      paidAmount: newPaid,
      status: done ? 'Settled' : 'Partially Paid',
      installmentSchedule: existingSchedule,
    },
    {
      action: done ? 'SETTLED' : 'PAYMENT',
      description: `Settlement ${s.id}: ${formatBDT(payAmt)} received (${rec.id})${done ? ' – fully settled' : ''}`,
    },
  )!;

  if (done) {
    updateLoanAndRefreshRelatedData(loan.id, settleLoanPatch(loan, date), {
      action: 'SETTLED',
      description: `Loan ${loan.accountNo} closed & settled after full simulated payment of settlement ${s.id}`,
    });
  } else {
    updateLoanAndRefreshRelatedData(loan.id, applyPaymentToLoan(loan, payAmt, date).patch, {
      action: 'RECOVERY',
      description: `Partial settlement payment ${formatBDT(payAmt)} applied to ${loan.accountNo}`,
    });
  }

  createAuditLog({
    module: MODULE,
    action: 'PAYMENT',
    entityType: 'Settlement',
    entityId: s.id,
    fieldChanged: 'paidAmount',
    oldValue: String(s.paidAmount),
    newValue: String(newPaid),
    description: `Simulated settlement payment ${formatBDT(payAmt)} recorded (Recovery ${rec.id}). Loan ${loan.accountNo} ${done ? 'settled' : 'updated'}.`,
  });

  return { settlement: updated, done };
}

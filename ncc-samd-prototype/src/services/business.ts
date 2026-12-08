/**
 * Centralized business rules (PURE functions – no LocalStorage access).
 *
 * Every module (dashboards, loan monitoring, RM performance, settlement, write-off, reports, seed data,
 * scheduler) must use these functions so that numbers are identical everywhere.
 *
 * ASSUMPTIONS: the BRD does not define the formulas below in detail. Every rule that is an
 * assumption of this prototype is listed in `ASSUMPTIONS` (shown to users under
 * Administration → Data Tools → "Business rules & assumptions").
 */
import type {
  Collateral,
  InstallmentFrequency,
  LegalCase,
  Loan,
  LoanClassification,
  PaymentAllocation,
  Ptp,
  Recovery,
  RecoveryManager,
  RecoveryStatus,
  Restructuring,
  Settlement,
  Visit,
  WriteOff,
} from '../types';
import { CLASSIFICATIONS, classifyDpd, DEFAULT_THRESHOLDS, type ClassificationThresholds } from '../utils/classification';
import { addDays, addMonths, daysBetween, formatBDTCompact, monthKey, todayISO } from '../utils/format';

/* ------------------------------------------------------------------ */
/* Documented assumptions                                              */
/* ------------------------------------------------------------------ */
export const ASSUMPTIONS: { area: string; rule: string; defined: 'BRD-unspecified (assumption)' | 'parameter' }[] = [
  { area: 'Total outstanding', rule: 'Total outstanding = principal outstanding + interest + penal interest + charges. Interest suspense and unapplied interest are NOT added (they are memo balances).', defined: 'BRD-unspecified (assumption)' },
  { area: 'Total claim', rule: 'Total claim including unapplied interest = total outstanding + unapplied interest. This is the amount claimed in court and used for settlement negotiation.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Interest suspense', rule: 'Interest suspense is the part of booked interest + penal interest that is not recognised as income on classified loans (Sub-Standard or worse). Net recognised exposure = total outstanding − interest suspense.', defined: 'BRD-unspecified (assumption)' },
  { area: 'DPD', rule: 'DPD = days between today and the due date of the OLDEST unpaid installment (0 when nothing is unpaid). For Bullet loans the expiry date is the due date.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Installment frequency', rule: 'Frequency lengths used for counting overdue installments: Monthly 30, Quarterly 91, Half-Yearly 182, Yearly 365 days. Bullet = 1 installment at expiry.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Overdue installments', rule: 'Number of overdue installments = ceil(DPD ÷ frequency days) when DPD > 0.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Overdue amount', rule: 'Overdue = min(principal + interest, overdue installments × installment amount − installment credit) + penal interest + charges. After the expiry date the entire principal + interest is overdue.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Due amount', rule: 'Due amount = overdue amount + next installment (live loans before expiry). After expiry the whole outstanding is due.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Payment waterfall', rule: 'A recovery is applied in this order: charges → penal interest → interest → principal. Interest suspense is released by the interest and penal interest actually collected. Fully covered installments move the oldest-unpaid date forward; a partial payment is carried as installment credit.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Recovery reversal', rule: 'Deleting a recovery restores the exact allocation stored on it. Assumes the latest payment is the one reversed.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Classification', rule: 'Classification follows DPD thresholds from Global Parameters (SMA 30, Sub-Standard 90, Doubtful 180, Bad/Loss 270 – sample values). Rescheduled loans are classified on their post-rescheduling DPD. Historical classification = worst classification in the last 12 months.', defined: 'parameter' },
  { area: 'Recovery rate', rule: 'Recovery rate = recovered ÷ (recovered + overdue still outstanding) for the period, i.e. share of the opening overdue that was collected.', defined: 'BRD-unspecified (assumption)' },
  { area: 'PTP kept ratio', rule: 'PTP kept ratio = (Kept + Partially Kept) ÷ closed PTPs, where closed = Kept, Partially Kept or Broken (Pending and Rescheduled promises are still open and excluded). Amount ratio = paid ÷ promised on closed PTPs.', defined: 'BRD-unspecified (assumption)' },
  { area: 'RM performance score', rule: 'Score 0-100 = 50% × min(recovery %, 100) + 20% × PTP kept ratio + 15% × visit adherence + 15% × contact ratio. Recovery % = recovered ÷ the monthly target prorated to the days of the selected period.', defined: 'BRD-unspecified (assumption)' },
  { area: 'RM contact ratio', rule: 'Contact ratio = calls that reached the borrower (Commitment, Callback Requested, Refused, Other) ÷ calls made. No Response and Wrong Number are not contacts.', defined: 'BRD-unspecified (assumption)' },
  { area: 'RM visit adherence', rule: 'Visit adherence = visits completed ÷ visits that were due by today (planned date on or before today, excluding cancelled visits).', defined: 'BRD-unspecified (assumption)' },
  { area: 'PTP conversion ratio', rule: 'PTP conversion = kept (incl. partially kept) promises ÷ all promises obtained in the period. It differs from the kept ratio, which only divides by closed promises.', defined: 'BRD-unspecified (assumption)' },
  { area: 'PTP never moves money', rule: 'Recording, editing, rescheduling or marking a promise Kept / Broken NEVER changes a loan balance. Only an explicit “Record payment” action creates a recovery (source PTP) and posts it through the payment waterfall. A promise marked Kept with no payment is reported as “kept – no payment posted”.', defined: 'BRD-unspecified (assumption)' },
  { area: 'PTP reschedule limit', rule: 'A promise can be rescheduled at most PTP_MAX_RESCHEDULES times (default 2); the original date is retained.', defined: 'parameter' },
  { area: 'Automatic allocation', rule: 'Simulated auto-allocation scores each active RM for a loan with adjustable weights (default geography 25, borrower-type experience 15, product 10, DPD-bucket experience 15, spare workload 20, recovery effectiveness 15). The highest-scoring RM is proposed; the user reviews and applies the proposals.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Visit geofence & GPS', rule: 'There is no device GPS. A check-in position is simulated near (auto), inside or outside the borrower premises; the premises are the branch location offset by up to ~600 m, stable per borrower. A check-in farther than the configured radius (default 200 m) is flagged, logged and raises a Geofence-breach escalation.', defined: 'parameter' },
  { area: 'Escalation SLA', rule: 'Escalations are auto-detected (broken-PTP streaks, no contact, missed visits, geofence breaches, overdue tasks, etc.). Resolution due-by = raised date + 1 / 2 / 4 / 7 days for Critical / High / Medium / Low. Escalating to the Recovery Head raises the level to 2.', defined: 'parameter' },
  { area: 'RM incentive (prototype)', rule: 'PROTOTYPE ASSUMPTION – rates are configurable sample values, not a bank policy. Incentive = recovery × base rate (0.5%) + NPL recovery × NPL premium (0.75%) + achievement bonus (20% of the sum when recovery ≥ 100% of target), capped per month (৳1,50,000). Workflow: Calculated → Pending Approval → Approved → Paid; approval needs the “approve” right.', defined: 'parameter' },
  { area: 'Settlement amount', rule: 'Settlement = total outstanding − interest waiver − penal/charges waiver. Waivers are capped at the interest and penal+charges balances; principal is never waived unless a manual haircut is entered. Minimum recovery % is parameter SETTLE_MIN_RECOVERY.', defined: 'parameter' },
  { area: 'Write-off recovery', rule: 'Write-off recovery = sum of collections on the loan on or after the write-off execution date. Write-off recovery rate = recovered ÷ amount written off. Recovery target benchmark defaults to 30% of written-off amount unless specified.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Restructuring (Module 11)', rule: 'Proposal submission, supervisor approval/rejection, OTS/compromise offers, memo generation and simulated implementation are strictly SIMULATED and never silently alter the original loan balance in LocalStorage. Actual cash collections must be posted separately via Recovery/Payment entry.', defined: 'BRD-unspecified (assumption)' },
  { area: 'AI BOT & repayment probability (Module 8)', rule: 'Voice BOT calls, SMS campaigns, AI-driven SMS suggestions and repayment probability scores are 100% SIMULATED using deterministic/rule-based borrower behavior indicators (DPD, PTP kept/broken history, contactability, days since last payment, legal status). No real phone call or SMS is ever dispatched.', defined: 'BRD-unspecified (assumption)' },
  { area: 'BB security valuations & insurance reminders (Module 10)', rule: 'Each BB valuation increments valuationCount, sets nextValuationDate (default +COL_VALUATION_VALIDITY months), updates present marketValue/FSV, and preserves firstMarketValue/firstValuationDate. Insurance Expiry Dashboard monitors 60-day and 90-day windows and logs simulated reminder dispatches.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Unapplied interest', rule: 'Interest accrued off-books on Doubtful / Bad-Loss accounts; seeded as a share of principal × rate × time. It is not accrued automatically by this prototype (no core-banking engine).', defined: 'BRD-unspecified (assumption)' },
  { area: 'DPD history', rule: 'Historical DPD tracking stores snapshots (date, DPD, classification, outstanding, overdue). Seed history is reconstructed by walking each loan back through its recoveries; at run-time a snapshot is added at every daily sync, payment, reclassification, manual edit and CBS import, only when something changed.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Dashboard date range', rule: 'The date range filters FLOW figures (recoveries, write-offs, activities, monthly trends). Portfolio STOCK figures (accounts, outstanding, overdue, NPL, SMA) are shown as of the range end date, read from DPD-history snapshots; with no end date they are live values.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Recovery targets', rule: 'Target for a period = sum of the active RMs\u2019 monthly targets in the selected region / branch / RM × months in the period. When product, borrower type, classification or DPD-bucket filters are active the target is prorated by the share of those RMs\u2019 portfolio that matches the filter.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Recovery priority score', rule: 'Score 0-100 = ageing (DPD ÷ 270 × 35) + exposure (log-scaled overdue, up to 25) + 8 per broken PTP in 90 days (max 16) + 10 for no contact in 30 days + 9 when forced-sale value is below outstanding (5 for a large unsecured exposure).', defined: 'BRD-unspecified (assumption)' },
  { area: 'Early-warning alerts', rule: 'Nine rules (EW-01…EW-09: approaching SMA / NPL, downgrade, broken PTP, insurance, security shortfall, no contact, large overdue, facility expiry) are evaluated after every loan change and on the daily sync. An alert whose condition clears is auto-resolved; an alert closed manually is not raised again for 30 days.', defined: 'BRD-unspecified (assumption)' },
  { area: 'CBS import', rule: 'A CBS CSV row updates the balance components (principal, interest, penal, charges, unapplied interest), the overdue-since date and last payment date of an existing account; derived values are recalculated by the loan service. Unknown accounts are created only when all new-account columns are present. Invalid rows are rejected individually; the valid rows are still applied.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Legal identification (Module 5)', rule: 'A live loan with no open case is proposed for legal action when its outstanding ≥ LEG_ACTION_MIN_OUTSTANDING and DPD ≥ LEG_ACTION_DPD, or DPD > 90 with at least LEG_ACTION_BROKEN_PTP broken promises. The result is a recommendation (Refer / Defer / Not required) – a case is created only by an explicit user action.', defined: 'parameter' },
  { area: 'Court diary & hearings', rule: 'A case\u2019s next hearing date = the earliest Scheduled hearing in its court diary. Recording a hearing outcome closes that entry and fixes the next date (replacing any other scheduled hearing); closing a case cancels its scheduled diary entries and clears the next hearing date.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Auction readiness', rule: 'The auction tracker flags an auction "Ready" only with at least two newspaper publications (one Bangla and one English), the first published ≥ 15 days before the sale date; a sale below 50% of the reserve price is refused. An auction result (Sold / Unsold / Postponed) never changes the loan balance. Sale proceeds reach the loan only through the explicit "Post proceeds" action, which creates a recovery with source "Auction / Legal".', defined: 'BRD-unspecified (assumption)' },
  { area: 'Legal costs & work orders', rule: 'Legal costs (court fee, professional fee, miscellaneous, auction-related) are recorded against the case and never touch the loan. Third-party collateral documentation work orders are paid in simulated vendor payments: advance first, a part payment must leave a balance, and the final payment clears the remainder exactly.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Certificate 33(5) / Ownership 33(7)', rule: 'These are prototype checklists with stages and pending-document lists, not a legal-process implementation. Filing dates, stages and document status are recorded by users; no statute-specific time limits are enforced.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Classified Loan (CL) reports', rule: '"CL" = Classified Loan (Sub-Standard, Doubtful, Bad/Loss). Existing CL = classified at the opening date (read from DPD history); Global CL = classified borrowers consolidated across branches. "CL Reporting" is a simulated statement, not the regulatory return format.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Report targets, variance & effectiveness', rule: 'Variance = collected − target; achievement = collected ÷ target; recovery effectiveness = collected ÷ (collected + overdue still outstanding). Report Center targets = Σ RM monthly targets in scope × months and are not shown when product / segment / size / class / DPD filters are active.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Report export formats', rule: 'Reports export as CSV (labelled "CSV (Excel)" – opens in Excel), JSON, and PDF via the browser print dialog. Native .xlsx files are not generated.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Document management & DMS', rule: 'The DMS integration is SIMULATED – nothing is sent to an external system. "DMS reference" (DMS-NCC-…) and "Synced / Pending sync" are generated locally. Local files up to 300 KB keep their content in LocalStorage (images are downscaled) for preview; larger files keep metadata only.', defined: 'BRD-unspecified (assumption)' },
  { area: 'Document expiry alerts', rule: 'A document is "Expiring soon" within DOC_EXPIRY_ALERT_DAYS of its expiry date and "Expired" after it. Valuation reports are also treated as expired after COL_VALUATION_VALIDITY months. Renewing a document raises its version number, replaces the file and/or expiry date, clears any acknowledgement and marks it "Pending sync"; the change history is kept in the audit trail.', defined: 'parameter' },
  { area: 'Interest accrual', rule: 'The prototype does not accrue interest daily. Balance components change only through recoveries, restructuring, settlement, write-off and manual edits.', defined: 'BRD-unspecified (assumption)' },
];

/* ------------------------------------------------------------------ */
/* Loan arithmetic                                                     */
/* ------------------------------------------------------------------ */
export const FREQ_DAYS: Record<InstallmentFrequency, number> = { Monthly: 30, Quarterly: 91, 'Half-Yearly': 182, Yearly: 365, Bullet: 365 };
export const FREQ_MONTHS: Record<InstallmentFrequency, number> = { Monthly: 1, Quarterly: 3, 'Half-Yearly': 6, Yearly: 12, Bullet: 12 };
export const INSTALLMENT_FREQUENCIES: InstallmentFrequency[] = ['Monthly', 'Quarterly', 'Half-Yearly', 'Yearly', 'Bullet'];

type Balances = Pick<Loan, 'principalOutstanding' | 'interest' | 'penalInterest' | 'charges'>;

export type FinancialLoan = Balances &
  Pick<Loan, 'unappliedInterest' | 'interestSuspense' | 'emi' | 'installmentFrequency' | 'oldestUnpaidDueDate' | 'installmentCredit' | 'maturityDate' | 'status'>;

const r0 = (n: number) => Math.round(n);

/** Total outstanding = principal + interest + penal interest + charges. */
export function calculateOutstanding(b: Balances): number {
  return r0(b.principalOutstanding + b.interest + b.penalInterest + b.charges);
}

/** Total claim including unapplied interest. */
export function calculateTotalClaim(b: Balances & Pick<Loan, 'unappliedInterest'>): number {
  return calculateOutstanding(b) + r0(b.unappliedInterest);
}

/** DPD from the due date of the oldest unpaid installment. */
export function calculateDPD(oldestUnpaidDueDate: string | undefined | null, asOf: string = todayISO()): number {
  if (!oldestUnpaidDueDate) return 0;
  return Math.max(0, daysBetween(oldestUnpaidDueDate, asOf));
}

export function calculateOverdueInstallments(dpd: number, freq: InstallmentFrequency): number {
  if (dpd <= 0) return 0;
  if (freq === 'Bullet') return 1;
  return Math.ceil(dpd / FREQ_DAYS[freq]);
}

export const isLiveStatus = (s: Loan['status']) => s === 'Active' || s === 'Rescheduled' || s === 'In Litigation';
const isTerminal = (s: Loan['status']) => s === 'Settled' || s === 'Closed';

/** Overdue amount (see ASSUMPTIONS). */
export function calculateOverdue(l: FinancialLoan, asOf: string = todayISO()): number {
  if (isTerminal(l.status)) return 0;
  const dpd = calculateDPD(l.oldestUnpaidDueDate, asOf);
  if (dpd <= 0) return 0;
  const outstanding = calculateOutstanding(l);
  const pi = l.principalOutstanding + l.interest;
  const n = calculateOverdueInstallments(dpd, l.installmentFrequency);
  const expired = asOf > l.maturityDate;
  const instOverdue = expired ? pi : Math.min(pi, Math.max(0, n * l.emi - l.installmentCredit));
  return Math.min(outstanding, r0(instOverdue + l.penalInterest + l.charges));
}

/** Amount payable now: overdue plus the next installment (everything after expiry). */
export function calculateDueAmount(l: FinancialLoan, asOf: string = todayISO()): number {
  if (isTerminal(l.status)) return 0;
  const outstanding = calculateOutstanding(l);
  const overdue = calculateOverdue(l, asOf);
  if (asOf > l.maturityDate) return outstanding;
  if (l.installmentFrequency === 'Bullet') return overdue;
  return Math.min(outstanding, overdue + r0(l.emi));
}

/** Installment amount for an amortising loan (annuity). Bullet loans return principal + simple interest. */
export function calculateInstallment(principal: number, annualRatePct: number, tenureMonths: number, freq: InstallmentFrequency): number {
  if (principal <= 0 || tenureMonths <= 0) return 0;
  if (freq === 'Bullet') return r0(principal * (1 + (annualRatePct / 100) * (tenureMonths / 12)));
  const step = FREQ_MONTHS[freq];
  const periods = Math.max(1, Math.round(tenureMonths / step));
  const r = (annualRatePct / 100) * (step / 12);
  if (r === 0) return r0(principal / periods);
  const f = Math.pow(1 + r, periods);
  return r0((principal * r * f) / (f - 1));
}

export function worstClassification(a: LoanClassification, b: LoanClassification): LoanClassification {
  return CLASSIFICATIONS.indexOf(a) >= CLASSIFICATIONS.indexOf(b) ? a : b;
}

export interface DerivedFinancials {
  outstanding: number;
  totalClaim: number;
  dpd: number;
  overdueInstallments: number;
  overdue: number;
  dueAmount: number;
  classification: LoanClassification;
  peakDpd: number;
  historicalClassification: LoanClassification;
}

/** Recompute every derived financial field of a loan from its balance components. */
export function deriveLoanFinancials(
  l: FinancialLoan & Pick<Loan, 'classification' | 'peakDpd' | 'historicalClassification'>,
  asOf: string = todayISO(),
  thresholds: ClassificationThresholds = DEFAULT_THRESHOLDS,
): DerivedFinancials {
  const terminal = isTerminal(l.status);
  const dpd = terminal ? 0 : calculateDPD(l.oldestUnpaidDueDate, asOf);
  const classification: LoanClassification = terminal ? 'Standard' : classifyDpd(dpd, thresholds);
  return {
    outstanding: calculateOutstanding(l),
    totalClaim: calculateTotalClaim(l),
    dpd,
    overdueInstallments: calculateOverdueInstallments(dpd, l.installmentFrequency),
    overdue: calculateOverdue(l, asOf),
    dueAmount: calculateDueAmount(l, asOf),
    classification,
    peakDpd: Math.max(l.peakDpd ?? 0, dpd),
    historicalClassification: worstClassification(l.historicalClassification ?? 'Standard', classification),
  };
}

/* ------------------------------------------------------------------ */
/* Payments (waterfall) and loan-state transitions                     */
/* ------------------------------------------------------------------ */
export interface PaymentResult {
  /** Fields to merge into the loan (balances + derived values). */
  patch: Partial<Loan>;
  allocation: PaymentAllocation;
  /** Amount actually applied (never more than the outstanding). */
  applied: number;
}

export function applyPaymentToLoan(
  l: Loan,
  amount: number,
  date: string,
  thresholds: ClassificationThresholds = DEFAULT_THRESHOLDS,
  asOf: string = todayISO(),
): PaymentResult {
  let rem = Math.min(Math.max(0, amount), calculateOutstanding(l));
  const charges = Math.min(rem, l.charges);
  rem -= charges;
  const penal = Math.min(rem, l.penalInterest);
  rem -= penal;
  const interest = Math.min(rem, l.interest);
  rem -= interest;
  const principal = Math.min(rem, l.principalOutstanding);
  rem -= principal;
  const applied = charges + penal + interest + principal;

  const next = {
    principalOutstanding: l.principalOutstanding - principal,
    interest: l.interest - interest,
    penalInterest: l.penalInterest - penal,
    charges: l.charges - charges,
    interestSuspense: Math.max(0, l.interestSuspense - interest - penal),
  };

  // Installment coverage
  const dpdBefore = calculateDPD(l.oldestUnpaidDueDate, asOf);
  let oldest = l.oldestUnpaidDueDate;
  let credit = l.installmentCredit;
  if (dpdBefore > 0 && oldest) {
    const remainingPI = next.principalOutstanding + next.interest;
    if (remainingPI <= 0) {
      oldest = undefined;
      credit = 0;
    } else if (asOf <= l.maturityDate) {
      const n = calculateOverdueInstallments(dpdBefore, l.installmentFrequency);
      const towardInstallments = interest + principal + l.installmentCredit;
      const inst = l.emi > 0 ? l.emi : Number.POSITIVE_INFINITY;
      const k = Math.min(n, Math.floor(towardInstallments / inst));
      if (k >= n) {
        oldest = undefined;
        credit = 0;
      } else {
        oldest = addDays(oldest, k * FREQ_DAYS[l.installmentFrequency]);
        credit = r0(towardInstallments - k * inst);
      }
    }
    // expired facility: the whole principal + interest is overdue and DPD keeps running until it is fully paid
  }

  const merged: Loan = { ...l, ...next, oldestUnpaidDueDate: oldest, installmentCredit: credit };
  const derived = deriveLoanFinancials(merged, asOf, thresholds);
  return {
    applied,
    allocation: { charges, penalInterest: penal, interest, principal, prev: { oldestUnpaidDueDate: l.oldestUnpaidDueDate, installmentCredit: l.installmentCredit, interestSuspense: l.interestSuspense } },
    patch: { ...next, oldestUnpaidDueDate: oldest, installmentCredit: credit, ...derived, lastPaymentDate: date > (l.lastPaymentDate ?? '') ? date : l.lastPaymentDate },
  };
}

/** Undo the balance effect of a recovery using the allocation stored on it. */
export function reversePaymentOnLoan(l: Loan, a: PaymentAllocation, thresholds: ClassificationThresholds = DEFAULT_THRESHOLDS, asOf: string = todayISO()): Partial<Loan> {
  const next = {
    principalOutstanding: l.principalOutstanding + a.principal,
    interest: l.interest + a.interest,
    penalInterest: l.penalInterest + a.penalInterest,
    charges: l.charges + a.charges,
    interestSuspense: a.prev.interestSuspense,
    oldestUnpaidDueDate: a.prev.oldestUnpaidDueDate,
    installmentCredit: a.prev.installmentCredit,
  };
  return { ...next, ...deriveLoanFinancials({ ...l, ...next }, asOf, thresholds) };
}

/** Loan fields after a restructuring / rescheduling is implemented (see ASSUMPTIONS). */
export function restructureLoanPatch(l: Loan, o: { newTenureMonths: number; newInterestRate: number }, asOf: string = todayISO(), thresholds: ClassificationThresholds = DEFAULT_THRESHOLDS): Partial<Loan> {
  const principal = l.principalOutstanding + l.interest; // interest capitalised
  const next: Partial<Loan> = {
    principalOutstanding: principal,
    interest: 0,
    penalInterest: 0,
    interestSuspense: 0,
    unappliedInterest: 0,
    oldestUnpaidDueDate: undefined,
    installmentCredit: 0,
    installmentFrequency: 'Monthly',
    tenureMonths: o.newTenureMonths,
    interestRate: o.newInterestRate,
    maturityDate: addMonths(asOf, o.newTenureMonths),
    emi: calculateInstallment(principal, o.newInterestRate, o.newTenureMonths, 'Monthly'),
    status: 'Rescheduled',
  };
  return { ...next, ...deriveLoanFinancials({ ...l, ...next } as Loan, asOf, thresholds) };
}

/** Loan fields after a full settlement (remaining balance waived). */
export function settleLoanPatch(l: Loan, asOf: string = todayISO(), thresholds: ClassificationThresholds = DEFAULT_THRESHOLDS): Partial<Loan> {
  const next: Partial<Loan> = {
    principalOutstanding: 0,
    interest: 0,
    penalInterest: 0,
    charges: 0,
    interestSuspense: 0,
    unappliedInterest: 0,
    oldestUnpaidDueDate: undefined,
    installmentCredit: 0,
    status: 'Settled',
  };
  return { ...next, ...deriveLoanFinancials({ ...l, ...next } as Loan, asOf, thresholds) };
}

/* ------------------------------------------------------------------ */
/* Recovery, PTP and RM metrics                                        */
/* ------------------------------------------------------------------ */
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);

/** Recovery rate (%) = recovered ÷ recoverable base. */
export function calculateRecoveryRate(recovered: number, recoverableBase: number): number {
  return Math.min(100, pct(recovered, recoverableBase));
}

/** Portfolio recovery rate for a period: recovered ÷ (recovered + overdue still outstanding on live loans). */
export function calculatePortfolioRecoveryRate(loans: Loan[], recoveries: Recovery[], from?: string, to?: string) {
  const recovered = recoveries.filter((r) => (!from || r.date >= from) && (!to || r.date <= to)).reduce((s, r) => s + r.amount, 0);
  const overdue = loans.filter((l) => isLiveStatus(l.status)).reduce((s, l) => s + l.overdue, 0);
  return { recovered, overdue, rate: calculateRecoveryRate(recovered, recovered + overdue) };
}

export interface PtpKeptStats {
  total: number;
  pending: number;
  closed: number;
  kept: number;
  partial: number;
  broken: number;
  rescheduled: number;
  keptRatioPct: number;
  promised: number;
  paid: number;
  amountRatioPct: number;
}

/** PTP kept ratio (count based) plus an amount based ratio. */
export function calculatePTPKeptRatio(ptps: Ptp[]): PtpKeptStats {
  // Pending and Rescheduled promises are still open (a rescheduled promise carries a new date), so they are not in the ratio.
  const closed = ptps.filter((p) => p.status === 'Kept' || p.status === 'Partially Kept' || p.status === 'Broken');
  const kept = closed.filter((p) => p.status === 'Kept').length;
  const partial = closed.filter((p) => p.status === 'Partially Kept').length;
  const promised = closed.reduce((s, p) => s + p.promisedAmount, 0);
  const paid = closed.reduce((s, p) => s + p.paidAmount, 0);
  return {
    total: ptps.length,
    pending: ptps.length - closed.length,
    closed: closed.length,
    kept,
    partial,
    broken: closed.filter((p) => p.status === 'Broken').length,
    rescheduled: ptps.filter((p) => p.status === 'Rescheduled').length,
    keptRatioPct: pct(kept + partial, closed.length),
    promised,
    paid,
    amountRatioPct: pct(paid, promised),
  };
}

export interface RmPerformance {
  rm: RecoveryManager;
  target: number;
  achieved: number;
  achievementPct: number;
  portfolio: number;
  loansCount: number;
  ptpTotal: number;
  ptpKept: number;
  ptpKeptPct: number;
  visits: number;
  recoveriesCount: number;
  /** Weighted performance score 0-100 (see ASSUMPTIONS). */
  score: number;
}

export const RM_VISIT_TARGET_PER_MONTH = 12;

/** RM performance for a YYYY-MM month key (or all time when null). */
export function calculateRMPerformance(
  rm: RecoveryManager,
  data: { loans: Loan[]; recoveries: Recovery[]; ptps: Ptp[]; visits: Visit[] },
  month: string | null,
): RmPerformance {
  const myRecoveries = data.recoveries.filter((r) => r.rmId === rm.id && (!month || monthKey(r.date) === month));
  const achieved = myRecoveries.reduce((s, r) => s + r.amount, 0);
  const myLoans = data.loans.filter((l) => l.rmId === rm.id && isLiveStatus(l.status));
  const myPtps = data.ptps.filter((p) => p.rmId === rm.id && (!month || monthKey(p.promisedDate) === month));
  const ptp = calculatePTPKeptRatio(myPtps);
  const target = rm.monthlyTarget * (month ? 1 : 6);
  const visits = data.visits.filter((v) => v.rmId === rm.id && v.status === 'Completed' && (!month || monthKey(v.visitDate) === month)).length;
  const visitTarget = RM_VISIT_TARGET_PER_MONTH * (month ? 1 : 6);
  const achievementPct = pct(achieved, target);
  const score = Math.round(0.5 * Math.min(achievementPct, 100) + 0.3 * ptp.keptRatioPct + 0.2 * Math.min(100, pct(visits, visitTarget)));
  return {
    rm,
    target,
    achieved,
    achievementPct,
    portfolio: myLoans.reduce((s, l) => s + l.outstanding, 0),
    loansCount: myLoans.length,
    ptpTotal: ptp.closed,
    ptpKept: ptp.kept + ptp.partial,
    ptpKeptPct: ptp.keptRatioPct,
    visits,
    recoveriesCount: myRecoveries.length,
    score,
  };
}

/* ------------------------------------------------------------------ */
/* Settlement and write-off                                            */
/* ------------------------------------------------------------------ */
export interface SettlementCalcInput {
  principal: number;
  interest: number;
  penalInterest: number;
  charges: number;
  /** Explicit waiver amounts (override the percentages) */
  interestWaiver?: number;
  penalWaiver?: number;
  /** Default waiver percentages when amounts are not given (assumption: 50% interest, 100% penal & charges) */
  interestWaiverPct?: number;
  penalWaiverPct?: number;
  /** When true (default) waivers cannot exceed the interest / penal+charges balances (no principal haircut). */
  capToComponents?: boolean;
  minRecoveryPct: number;
}

export interface SettlementCalcResult {
  outstanding: number;
  interestWaiver: number;
  penaltyWaiver: number;
  totalWaiver: number;
  settlementAmount: number;
  recoveryPct: number;
  belowMinimum: boolean;
}

export function calculateSettlementAmount(i: SettlementCalcInput): SettlementCalcResult {
  const outstanding = calculateOutstanding({ principalOutstanding: i.principal, interest: i.interest, penalInterest: i.penalInterest, charges: i.charges });
  const cap = i.capToComponents !== false;
  const penalBase = i.penalInterest + i.charges;
  let interestWaiver = i.interestWaiver ?? r0((i.interest * (i.interestWaiverPct ?? 50)) / 100);
  let penaltyWaiver = i.penalWaiver ?? r0((penalBase * (i.penalWaiverPct ?? 100)) / 100);
  interestWaiver = Math.max(0, cap ? Math.min(interestWaiver, i.interest) : interestWaiver);
  penaltyWaiver = Math.max(0, cap ? Math.min(penaltyWaiver, penalBase) : penaltyWaiver);
  const totalWaiver = Math.min(outstanding, interestWaiver + penaltyWaiver);
  const settlementAmount = Math.max(0, outstanding - totalWaiver);
  const recoveryPct = pct(settlementAmount, outstanding);
  return { outstanding, interestWaiver, penaltyWaiver, totalWaiver, settlementAmount, recoveryPct, belowMinimum: recoveryPct < i.minRecoveryPct };
}

export const SETTLEMENT_CALC_ASSUMPTIONS = [
  'Calculation Rule 1: Principal amount cannot be waived; waivers apply only across Charged Interest, Interest Suspense (memo reserve), Unapplied Interest, and Penal/Fee charges.',
  'Calculation Rule 2: Gross Recoverable Claim = Principal + Charged Interest + Unapplied Interest + Cost of Fund + Legal Cost + Auction Cost + Misc Cost. Interest Suspense is tracked separately as a memo reserve within booked interest so it is not double-counted.',
  'Calculation Rule 3: Net Cash Settlement Base = max(0, Gross Recoverable Claim − Waived Charged Interest − Waived Unapplied Interest − Penal/Fee Waiver).',
  'Calculation Rule 4: If Settlement Interest % > 0 and Installment Count > 1, monthly amortized installments (PMT) apply after the Grace Period; otherwise Final Settlement Amount = Net Cash Settlement Base.',
  'Balance Safety: Creating or approving a settlement proposal NEVER modifies the underlying CBS loan balance. Only a separately recorded simulated payment posts a recovery and updates loan balances.',
];

export interface DetailedSettlementInput {
  settlementType: 'NPL' | 'Write-Off';
  principalAmount: number;
  chargedInterest: number;
  interestSuspense: number;
  unappliedInterest: number;
  waivedChargedInterest: number;
  waivedInterestSuspense: number;
  waivedUnappliedInterest: number;
  penaltyWaiver?: number;
  costOfFund: number;
  legalCost: number;
  auctionCost: number;
  miscCost: number;
  startDate: string;
  expiryDate: string;
  gracePeriodMonths: number;
  interestRatePct: number;
  installmentCount: number;
  minRecoveryPct: number;
}

export interface DetailedSettlementResult {
  grossClaimBase: number;
  totalCosts: number;
  waivedChargedInterest: number;
  waivedInterestSuspense: number;
  waivedUnappliedInterest: number;
  waivedInterest: number;
  penaltyWaiver: number;
  totalWaiver: number;
  netCashSettlementBase: number;
  settlementFinanceCharge: number;
  finalSettlementAmount: number;
  installmentAmount: number;
  recoveryPct: number;
  belowMinimum: boolean;
  schedule: {
    installmentNo: number;
    dueDate: string;
    amount: number;
    paidAmount: number;
    status: 'Pending' | 'Partial' | 'Paid' | 'Overdue';
  }[];
}

export function calculateDetailedSettlement(i: DetailedSettlementInput): DetailedSettlementResult {
  const principal = Math.max(0, r0(i.principalAmount));
  const charged = Math.max(0, r0(i.chargedInterest));
  const suspense = Math.max(0, r0(i.interestSuspense));
  const unapplied = Math.max(0, r0(i.unappliedInterest));
  const costOfFund = Math.max(0, r0(i.costOfFund));
  const legalCost = Math.max(0, r0(i.legalCost));
  const auctionCost = Math.max(0, r0(i.auctionCost));
  const miscCost = Math.max(0, r0(i.miscCost));
  const totalCosts = costOfFund + legalCost + auctionCost + miscCost;

  // Cap waivers cleanly against their respective interest buckets
  const waivedChargedInterest = Math.min(charged, Math.max(0, r0(i.waivedChargedInterest)));
  const waivedInterestSuspense = Math.min(suspense, Math.max(0, r0(i.waivedInterestSuspense)));
  const waivedUnappliedInterest = Math.min(unapplied, Math.max(0, r0(i.waivedUnappliedInterest)));
  const waivedInterest = waivedChargedInterest + waivedInterestSuspense + waivedUnappliedInterest;
  const penaltyWaiver = Math.max(0, r0(i.penaltyWaiver ?? 0));

  const grossClaimBase = principal + charged + unapplied + totalCosts;
  const cashWaived = Math.min(charged + unapplied + totalCosts, waivedChargedInterest + waivedUnappliedInterest + penaltyWaiver);
  const netCashSettlementBase = Math.max(0, grossClaimBase - cashWaived);

  const count = Math.max(1, Math.round(i.installmentCount || 1));
  const rate = Math.max(0, Number(i.interestRatePct) || 0);
  const installmentAmount = count === 1
    ? netCashSettlementBase
    : calculateInstallment(netCashSettlementBase, rate, count, 'Monthly');
  const finalSettlementAmount = count === 1 ? netCashSettlementBase : r0(installmentAmount * count);
  const settlementFinanceCharge = Math.max(0, finalSettlementAmount - netCashSettlementBase);
  const totalWaiver = cashWaived + waivedInterestSuspense;
  const recoveryPct = pct(netCashSettlementBase, Math.max(1, grossClaimBase));
  const grace = Math.max(0, Math.round(i.gracePeriodMonths || 0));

  // Build transparent installment schedule starting after gracePeriodMonths
  const schedule: DetailedSettlementResult['schedule'] = [];
  let allocated = 0;
  for (let k = 1; k <= count; k++) {
    const dueDate = addMonths(i.startDate || todayISO(), grace + k - 1);
    const amt = k === count ? Math.max(0, finalSettlementAmount - allocated) : r0(installmentAmount);
    allocated += amt;
    schedule.push({
      installmentNo: k,
      dueDate,
      amount: amt,
      paidAmount: 0,
      status: 'Pending',
    });
  }

  return {
    grossClaimBase,
    totalCosts,
    waivedChargedInterest,
    waivedInterestSuspense,
    waivedUnappliedInterest,
    waivedInterest,
    penaltyWaiver,
    totalWaiver,
    netCashSettlementBase,
    settlementFinanceCharge,
    finalSettlementAmount,
    installmentAmount: r0(installmentAmount),
    recoveryPct,
    belowMinimum: recoveryPct < i.minRecoveryPct,
    schedule,
  };
}

export interface WriteOffRecoveryResult {
  writtenOffAmount: number;
  recovered: number;
  recoveryRate: number;
  remaining: number;
  recoveries: number;
  lastRecoveryDate?: string;
}

/** Collections received on a loan after its write-off was executed. */
export function calculateWriteOffRecovery(w: WriteOff, recoveries: Recovery[]): WriteOffRecoveryResult {
  const since = w.status === 'Written Off' ? w.approvalDate ?? w.proposedDate : undefined;
  const mine = since ? recoveries.filter((r) => r.loanId === w.loanId && r.date >= since) : [];
  const recovered = mine.reduce((s, r) => s + r.amount, 0);
  return {
    writtenOffAmount: w.proposedAmount,
    recovered,
    recoveryRate: calculateRecoveryRate(recovered, w.proposedAmount),
    remaining: Math.max(0, w.proposedAmount - recovered),
    recoveries: mine.length,
    lastRecoveryDate: mine.map((r) => r.date).sort().pop(),
  };
}

/* ------------------------------------------------------------------ */
/* Relationship-derived loan fields                                    */
/* ------------------------------------------------------------------ */
export function buildCollateralSummary(collaterals: Collateral[], outstanding: number): string {
  const held = collaterals.filter((c) => c.status === 'Held' || c.status === 'Under Auction');
  if (!held.length) return collaterals.length ? 'Collateral released / sold' : 'Unsecured';
  const types = [...new Set(held.map((c) => c.type))];
  const mv = held.reduce((s, c) => s + c.marketValue, 0);
  const fsv = held.reduce((s, c) => s + c.forcedSaleValue, 0);
  const cover = outstanding > 0 ? ` · FSV cover ${Math.round((fsv / outstanding) * 100)}%` : '';
  return `${held.length} item${held.length > 1 ? 's' : ''}: ${types.slice(0, 2).join(', ')}${types.length > 2 ? ` +${types.length - 2}` : ''} · MV ${formatBDTCompact(mv)} · FSV ${formatBDTCompact(fsv)}${cover}`;
}

export interface RecoveryContext {
  ptps: Pick<Ptp, 'loanId' | 'status'>[];
  legal: Pick<LegalCase, 'loanId' | 'status'>[];
  settlements: Pick<Settlement, 'loanId' | 'status'>[];
  writeOffs: Pick<WriteOff, 'loanId' | 'status'>[];
  restructurings: Pick<Restructuring, 'loanId' | 'status'>[];
}

export function deriveRecoveryStatus(loan: Pick<Loan, 'id' | 'status'>, ctx: RecoveryContext): RecoveryStatus {
  if (loan.status === 'Settled') return 'Settled';
  if (loan.status === 'Written Off') return 'Written Off';
  if (loan.status === 'Closed') return 'Closed';
  const id = loan.id;
  if (ctx.writeOffs.some((w) => w.loanId === id && ['Proposed', 'Under Review', 'Approved'].includes(w.status))) return 'Write-off Proposed';
  if (ctx.settlements.some((s) => s.loanId === id && ['Proposed', 'Branch Approved', 'Approved', 'Partially Paid'].includes(s.status))) return 'Settlement in Progress';
  if (ctx.restructurings.some((r) => r.loanId === id && ['Draft', 'Under Review', 'Approved'].includes(r.status))) return 'Restructuring in Progress';
  if (ctx.legal.some((c) => c.loanId === id && (c.status === 'Open' || c.status === 'On Hold'))) return 'Under Legal Action';
  if (loan.status === 'Rescheduled') return 'Restructured';
  if (ctx.ptps.some((p) => p.loanId === id && (p.status === 'Pending' || p.status === 'Rescheduled'))) return 'PTP Active';
  return 'Regular Follow-up';
}

/* ------------------------------------------------------------------ */
/* Whole-record computation                                            */
/* ------------------------------------------------------------------ */
export interface LoanContext extends RecoveryContext {
  collaterals: Map<string, Collateral[]>;
}

/** Fill missing numeric balance fields so records created by forms / old backups never produce NaN. */
export function normalizeLoan(l: Loan): Loan {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const principal = typeof l.principalOutstanding === 'number' ? l.principalOutstanding : n((l as { outstanding?: number }).outstanding);
  return {
    ...l,
    principalOutstanding: principal,
    interest: n(l.interest),
    penalInterest: n(l.penalInterest),
    charges: n(l.charges),
    interestSuspense: n(l.interestSuspense),
    unappliedInterest: n(l.unappliedInterest),
    installmentCredit: n(l.installmentCredit),
    emi: n(l.emi),
    installmentFrequency: l.installmentFrequency ?? 'Monthly',
    disbursementAmount: n(l.disbursementAmount) || n(l.sanctionAmount),
    disbursementDate: l.disbursementDate ?? l.sanctionDate,
    peakDpd: n(l.peakDpd),
    historicalClassification: l.historicalClassification ?? l.classification ?? 'Standard',
    collateralSummary: l.collateralSummary ?? '',
    relationshipOfficer: l.relationshipOfficer ?? '',
    monitoringOfficerId: l.monitoringOfficerId ?? '',
  };
}

/**
 * Compute the complete, consistent loan record after applying `patch` (no writes):
 * balances ? outstanding / total claim / DPD / overdue / due amount / classification,
 * automatic Closed status when nothing is outstanding, recovery status and collateral summary.
 */
export function computeLoanRecord(loan: Loan, patch: Partial<Loan>, ctx: LoanContext, asOf: string, thresholds: ClassificationThresholds = DEFAULT_THRESHOLDS): Loan {
  const working: Partial<Loan> = { ...patch };
  // Backward compatibility: callers that set `dpd` directly (without a due date) get an equivalent oldest-unpaid date.
  if ('dpd' in working && !('oldestUnpaidDueDate' in working)) {
    const d = Number(working.dpd);
    working.oldestUnpaidDueDate = d > 0 ? addDays(asOf, -d) : undefined;
  }
  let merged = normalizeLoan({ ...loan, ...working } as Loan);
  let derived = deriveLoanFinancials(merged, asOf, thresholds);
  let status = merged.status;
  if (isLiveStatus(status) && derived.outstanding <= 0) status = 'Closed';
  else if (status === 'Closed' && derived.outstanding > 0 && !('status' in working)) status = 'Active';
  merged = { ...merged, status };
  derived = deriveLoanFinancials(merged, asOf, thresholds);
  const withDerived: Loan = { ...merged, ...derived };
  return {
    ...withDerived,
    collateralSummary: buildCollateralSummary(ctx.collaterals.get(loan.id) ?? [], derived.outstanding),
    recoveryStatus: deriveRecoveryStatus(withDerived, ctx),
  };
}


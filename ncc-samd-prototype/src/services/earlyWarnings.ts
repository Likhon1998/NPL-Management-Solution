/**
 * Early Warning rule engine (PURE – no LocalStorage access, so the seed, the UI and the import can share it).
 *
 * ASSUMPTION: the BRD asks for "early warning alerts" without defining the rules. The rules below are the
 * prototype's own, explainable set (also listed under Administration → Data Tools → Business rules).
 */
import type { Collateral, DpdSnapshot, Loan, LoanClassification, Ptp, Recovery, Visit, CallLog, WarningSeverity } from '../types';
import { CLASSIFICATIONS, DEFAULT_THRESHOLDS, type ClassificationThresholds } from '../utils/classification';
import { addDays, daysBetween, formatBDTCompact } from '../utils/format';

export interface EarlyWarningRule {
  code: string;
  name: string;
  severity: WarningSeverity | 'Medium–Critical';
  description: string;
}

export const EARLY_WARNING_RULES: EarlyWarningRule[] = [
  { code: 'EW-01', name: 'Approaching SMA', severity: 'Medium', description: 'Standard account with DPD within 15 days of the SMA threshold.' },
  { code: 'EW-02', name: 'Approaching NPL', severity: 'High', description: 'SMA account with DPD within 15 days of the Sub-Standard (NPL) threshold.' },
  { code: 'EW-03', name: 'Classification downgrade', severity: 'High', description: 'Classification is worse than it was ~30 days ago (from DPD history).' },
  { code: 'EW-04', name: 'Broken promise-to-pay', severity: 'High', description: 'PTP broken in the last 30 days (Critical when two or more).' },
  { code: 'EW-05', name: 'Collateral insurance', severity: 'Medium', description: 'Insurance on held collateral expired or expires within 30 days (High when already expired).' },
  { code: 'EW-06', name: 'Security shortfall', severity: 'High', description: 'Forced-sale value of held collateral is below the outstanding balance on an account 30+ DPD.' },
  { code: 'EW-07', name: 'No recovery contact', severity: 'Medium', description: 'Account 30+ DPD with no recovery, visit, call or PTP in the last 30 days.' },
  { code: 'EW-08', name: 'Large overdue exposure', severity: 'High', description: 'Overdue amount of ৳ 1 Crore or more on an account 30+ DPD (Critical from ৳ 5 Crore).' },
  { code: 'EW-09', name: 'Facility expiry', severity: 'Medium', description: 'Facility expires within 60 days with arrears, or has expired with balance outstanding (High).' },
];

export interface WarningHit {
  ruleCode: string;
  ruleName: string;
  severity: WarningSeverity;
  message: string;
}

export interface WarningContext {
  today: string;
  thresholds?: ClassificationThresholds;
  ptps: Pick<Ptp, 'loanId' | 'status' | 'promisedDate' | 'createdAt'>[];
  collaterals: Pick<Collateral, 'loanId' | 'status' | 'forcedSaleValue' | 'insuranceExpiry' | 'type'>[];
  recoveries: Pick<Recovery, 'loanId' | 'date'>[];
  visits: Pick<Visit, 'loanId' | 'visitDate' | 'status'>[];
  calls: Pick<CallLog, 'loanId' | 'callDate'>[];
  /** DPD snapshots of the loan (any order) */
  history: Pick<DpdSnapshot, 'loanId' | 'snapshotDate' | 'classification'>[];
}

const rank = (c: LoanClassification) => CLASSIFICATIONS.indexOf(c);
const isLive = (l: Loan) => l.status === 'Active' || l.status === 'Rescheduled' || l.status === 'In Litigation';

/** Evaluate every rule for one loan. `ctx` arrays may contain other loans' records – they are filtered here. */
export function evaluateLoanWarnings(loan: Loan, ctx: WarningContext): WarningHit[] {
  if (!isLive(loan) || loan.outstanding <= 0) return [];
  const t = ctx.thresholds ?? DEFAULT_THRESHOLDS;
  const today = ctx.today;
  const d30 = addDays(today, -30);
  const hits: WarningHit[] = [];
  const add = (ruleCode: string, severity: WarningSeverity, message: string) => hits.push({ ruleCode, ruleName: EARLY_WARNING_RULES.find((r) => r.code === ruleCode)!.name, severity, message });

  // EW-01 / EW-02 – approaching a classification threshold
  if (loan.classification === 'Standard' && loan.dpd >= Math.max(1, t.sma - 15)) add('EW-01', 'Medium', `DPD ${loan.dpd}: ${t.sma - loan.dpd} day(s) before SMA (${t.sma} DPD).`);
  if (loan.classification === 'SMA' && loan.dpd >= t.subStandard - 15) add('EW-02', 'High', `DPD ${loan.dpd}: ${Math.max(0, t.subStandard - loan.dpd)} day(s) before becoming NPL (${t.subStandard} DPD).`);

  // EW-03 – downgrade versus ~30 days ago
  const past = ctx.history.filter((h) => h.loanId === loan.id && h.snapshotDate <= addDays(today, -25)).sort((a, b) => (a.snapshotDate < b.snapshotDate ? 1 : -1))[0];
  if (past && rank(loan.classification) > rank(past.classification)) add('EW-03', 'High', `Classification moved ${past.classification} → ${loan.classification} since ${past.snapshotDate}.`);

  // EW-04 – broken PTPs in the last 30 days
  const broken = ctx.ptps.filter((p) => p.loanId === loan.id && p.status === 'Broken' && p.promisedDate >= d30 && p.promisedDate <= today).length;
  if (broken > 0) add('EW-04', broken >= 2 ? 'Critical' : 'High', `${broken} promise${broken > 1 ? 's' : ''} to pay broken in the last 30 days.`);

  // EW-05 / EW-06 – collateral
  const held = ctx.collaterals.filter((c) => c.loanId === loan.id && (c.status === 'Held' || c.status === 'Under Auction'));
  const insured = held.filter((c) => c.insuranceExpiry);
  const expired = insured.filter((c) => (c.insuranceExpiry as string) < today);
  const soon = insured.filter((c) => (c.insuranceExpiry as string) >= today && (c.insuranceExpiry as string) <= addDays(today, 30));
  if (expired.length) add('EW-05', 'High', `Insurance expired on ${expired.length} collateral item(s) (${expired[0].type}, ${expired[0].insuranceExpiry}).`);
  else if (soon.length) add('EW-05', 'Medium', `Insurance on ${soon.length} collateral item(s) expires by ${soon.map((c) => c.insuranceExpiry).sort()[0]}.`);
  if (held.length && loan.dpd >= 30) {
    const fsv = held.reduce((s, c) => s + c.forcedSaleValue, 0);
    if (fsv < loan.outstanding) add('EW-06', 'High', `Forced-sale value ${formatBDTCompact(fsv)} covers only ${Math.round((fsv / loan.outstanding) * 100)}% of outstanding ${formatBDTCompact(loan.outstanding)}.`);
  }

  // EW-07 – no contact
  if (loan.dpd >= 30) {
    const touched =
      ctx.recoveries.some((r) => r.loanId === loan.id && r.date >= d30) ||
      ctx.visits.some((v) => v.loanId === loan.id && v.status === 'Completed' && v.visitDate >= d30 && v.visitDate <= today) ||
      ctx.calls.some((c) => c.loanId === loan.id && c.callDate.slice(0, 10) >= d30) ||
      ctx.ptps.some((p) => p.loanId === loan.id && p.createdAt.slice(0, 10) >= d30);
    if (!touched) add('EW-07', 'Medium', `No recovery, visit, call or PTP recorded since ${d30}.`);
  }

  // EW-08 – large overdue
  if (loan.dpd >= 30 && loan.overdue >= 1_00_00_000) add('EW-08', loan.overdue >= 5_00_00_000 ? 'Critical' : 'High', `Overdue ${formatBDTCompact(loan.overdue)} at ${loan.dpd} DPD.`);

  // EW-09 – facility expiry
  if (loan.maturityDate < today && loan.outstanding > 0) add('EW-09', 'High', `Facility expired on ${loan.maturityDate} (${daysBetween(loan.maturityDate, today)} days ago) with ${formatBDTCompact(loan.outstanding)} outstanding.`);
  else if (loan.maturityDate <= addDays(today, 60) && loan.overdue > 0) add('EW-09', 'Medium', `Facility expires ${loan.maturityDate} with ${formatBDTCompact(loan.overdue)} overdue.`);

  return hits;
}

export const SEVERITY_ORDER: Record<WarningSeverity, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };

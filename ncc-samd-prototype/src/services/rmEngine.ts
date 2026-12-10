/**
 * RM Performance & PTP engine (PURE – no LocalStorage access, so the UI, the seed and the verification scripts share it).
 *
 * Every number on the RM dashboard, the PTP dashboard and the PTP analytics is computed here from the stored records.
 * Metric definitions are listed in services/business.ts → ASSUMPTIONS.
 */
import type {
  Allocation,
  Branch,
  BorrowerSentiment,
  CallLog,
  CallOutcome,
  CallSchedule,
  Collateral,
  Customer,
  DpdSnapshot,
  EarlyWarning,
  Escalation,
  EscalationType,
  EscalationStatus,
  IncentiveConfig,
  LegalCase,
  Loan,
  Ptp,
  PtpConfidence,
  RecoveryManager,
  Recovery,
  RmTask,
  TaskCategory,
  TaskPriority,
  TaskStatus,
  User,
  Visit,
  WarningSeverity,
} from '../types';
import { addDays, addMonths, daysBetween, formatBDT, formatBDTCompact, monthKey, monthLabel } from '../utils/format';
import { AGEING_BUCKETS, ageingBucket } from '../utils/classification';
import { matchesSubProduct } from '../utils/subProduct';
import { buildSnapIndex, buildPriorityContext, calculateRecoveryPriority, snapshotAsOf } from './priority';

/** Loans still on the books for recovery (same rule as services/derived.ts, kept here so the engine stays pure). */
export const isLiveLoan = (l: Pick<Loan, 'status'>) => l.status === 'Active' || l.status === 'Rescheduled' || l.status === 'In Litigation';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */
export const PTP_CONFIDENCE: PtpConfidence[] = ['High', 'Medium', 'Low'];
export const SENTIMENTS: BorrowerSentiment[] = ['Cooperative', 'Neutral', 'Evasive', 'Hostile', 'Distressed'];
export const CALL_OUTCOMES: CallOutcome[] = ['Commitment', 'Callback Requested', 'No Response', 'Refused', 'Wrong Number', 'Other'];
/** Outcomes in which the borrower (or someone for them) was actually reached. */
export const CONTACT_OUTCOMES: ReadonlySet<string> = new Set(['Commitment', 'Callback Requested', 'Refused', 'Other']);
export const PAYMENT_MODES = ['Cash', 'Cheque', 'Bank Transfer', 'Mobile Banking'];
export const TASK_CATEGORIES: TaskCategory[] = ['Call', 'Field visit', 'PTP follow-up', 'Collateral', 'Legal follow-up', 'Documentation', 'Other'];
export const TASK_PRIORITIES: TaskPriority[] = ['Low', 'Medium', 'High', 'Critical'];
export const TASK_STATUSES: TaskStatus[] = ['Open', 'In Progress', 'Completed', 'Cancelled'];
export const PRIORITY_RANK: Record<TaskPriority, number> = { Critical: 4, High: 3, Medium: 2, Low: 1 };
export const VISIT_PURPOSES = ['Borrower meeting', 'Collateral inspection', 'Business premises verification', 'Demand notice delivery', 'Settlement negotiation', 'Residence verification'];
export const VISIT_OUTCOMES = ['Borrower met, commitment obtained', 'Borrower met, no commitment', 'Premises found operational', 'Premises found closed', 'Collateral verified', 'Notice handed over', 'Borrower unavailable', 'Borrower absconding / untraceable'];
export const CALL_PURPOSES = ['Overdue reminder', 'PTP follow-up', 'Callback requested by borrower', 'Settlement discussion', 'Verify contact details', 'Document collection', 'Pre-visit confirmation'];
export const ESCALATION_TYPES: EscalationType[] = ['Repeated broken PTP', 'Geofence breach', 'Overdue task', 'No borrower contact', 'Missed visit', 'Target shortfall', 'Borrower dispute', 'Security concern', 'Other'];
export const ESCALATION_STATUSES: EscalationStatus[] = ['Open', 'Acknowledged', 'In Progress', 'Resolved', 'Closed (No Action)'];
/** Days a supervisor has to respond, by severity. */
export const SLA_DAYS: Record<WarningSeverity, number> = { Critical: 1, High: 2, Medium: 4, Low: 7 };

const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const day = (iso: string) => iso.slice(0, 10);
const inWin = (d: string | undefined, from: string, to: string) => !!d && day(d) >= from && day(d) <= to;
const KEPT = new Set(['Kept', 'Partially Kept']);

/* ------------------------------------------------------------------ */
/* Data container                                                      */
/* ------------------------------------------------------------------ */
export interface RmData {
  rms: RecoveryManager[];
  users: User[];
  loans: Loan[];
  customers: Customer[];
  branches: Branch[];
  recoveries: Recovery[];
  ptps: Ptp[];
  calls: CallLog[];
  visits: Visit[];
  tasks: RmTask[];
  schedules: CallSchedule[];
  escalations: Escalation[];
  allocations: Allocation[];
  history: DpdSnapshot[];
  collaterals: Collateral[];
  legal: LegalCase[];
  warnings: EarlyWarning[];
}

export const isOpenTask = (t: Pick<RmTask, 'status'>) => t.status === 'Open' || t.status === 'In Progress';
export const isTaskOverdue = (t: Pick<RmTask, 'status' | 'dueDate'>, today: string) => isOpenTask(t) && t.dueDate < today;
export const isOpenPtp = (p: Pick<Ptp, 'status'>) => p.status === 'Pending' || p.status === 'Rescheduled';
export const isScheduleDue = (s: Pick<CallSchedule, 'status' | 'scheduledFor'>, today: string) => s.status === 'Scheduled' && day(s.scheduledFor) <= today;
export const isEscalationOpen = (e: Pick<Escalation, 'status'>) => e.status !== 'Resolved' && e.status !== 'Closed (No Action)';

/* ------------------------------------------------------------------ */
/* Filters and windows                                                 */
/* ------------------------------------------------------------------ */
export interface RmFilters {
  from: string;
  to: string;
  rmId: string;
  regionId: string;
  branchId: string;
  supervisorId: string;
}
export const EMPTY_RM_FILTERS: RmFilters = { from: '', to: '', rmId: '', regionId: '', branchId: '', supervisorId: '' };

/** Default window = last 3 months to today. */
export function resolveWindow(f: Pick<RmFilters, 'from' | 'to'>, today: string): { from: string; to: string } {
  const to = f.to && f.to <= today ? f.to : today;
  const from = f.from || addMonths(`${today.slice(0, 8)}01`, -2);
  return { from: from > to ? to : from, to };
}

/** Monthly target prorated by the days of each calendar month that fall inside the window. */
export function targetForWindow(monthlyTarget: number, from: string, to: string): number {
  let total = 0;
  let cur = `${from.slice(0, 8)}01`;
  while (cur <= to) {
    const next = addMonths(cur, 1);
    const dim = daysBetween(cur, next);
    const s = from > cur ? from : cur;
    const lastDay = addDays(next, -1);
    const e = to < lastDay ? to : lastDay;
    const days = daysBetween(s, e) + 1;
    if (days > 0) total += (monthlyTarget * days) / dim;
    cur = next;
  }
  return Math.round(total);
}

export function selectRms(data: Pick<RmData, 'rms'>, f: RmFilters): RecoveryManager[] {
  return data.rms.filter((r) => (!f.rmId || r.id === f.rmId) && (!f.regionId || r.regionId === f.regionId) && (!f.branchId || r.branchId === f.branchId) && (!f.supervisorId || r.supervisorId === f.supervisorId));
}

/* ------------------------------------------------------------------ */
/* RM metrics                                                          */
/* ------------------------------------------------------------------ */
export interface RmMetrics {
  rmId?: string;
  rmCount: number;
  assignedLoans: number;
  outstanding: number;
  overdue: number;
  nplAccounts: number;
  recovery: number;
  recoveryCount: number;
  target: number;
  recoveryPct: number;
  recoveryOfOverduePct: number;
  followUpsDue: number;
  followUps: { tasks: number; calls: number; ptps: number };
  ptpObtained: number;
  ptpKept: number;
  ptpBroken: number;
  ptpOpen: number;
  ptpKeptRatio: number;
  ptpConversion: number;
  ptpPromised: number;
  ptpPaid: number;
  visitsScheduled: number;
  visitsCompleted: number;
  visitsDue: number;
  visitAdherence: number;
  visitsFlagged: number;
  callsMade: number;
  callsConnected: number;
  contactRatio: number;
  tasksOpen: number;
  tasksOverdue: number;
  /** Weighted score 0-100 (see ASSUMPTIONS) */
  score: number;
}

export function computeRmMetrics(data: RmData, rms: RecoveryManager[], from: string, to: string, today: string, rmId?: string): RmMetrics {
  const ids = new Set(rms.map((r) => r.id));
  const mine = <T extends { rmId: string }>(a: T[]) => a.filter((x) => ids.has(x.rmId));

  const loans = data.loans.filter((l) => ids.has(l.rmId) && isLiveLoan(l));
  const outstanding = loans.reduce((s, l) => s + l.outstanding, 0);
  const overdue = loans.reduce((s, l) => s + l.overdue, 0);
  const nplAccounts = loans.filter((l) => l.classification === 'Sub-Standard' || l.classification === 'Doubtful' || l.classification === 'Bad/Loss').length;

  const recs = mine(data.recoveries).filter((r) => inWin(r.date, from, to));
  const recovery = recs.reduce((s, r) => s + r.amount, 0);
  const target = rms.reduce((s, r) => s + targetForWindow(r.monthlyTarget, from, to), 0);

  const tasks = mine(data.tasks);
  const tasksOpen = tasks.filter(isOpenTask).length;
  const tasksOverdue = tasks.filter((t) => isTaskOverdue(t, today)).length;
  const fuTasks = tasks.filter((t) => isOpenTask(t) && t.dueDate <= today).length;
  const fuCalls = mine(data.schedules).filter((s) => isScheduleDue(s, today)).length;
  const fuPtps = mine(data.ptps).filter((p) => isOpenPtp(p) && p.promisedDate <= today).length;

  const cohort = mine(data.ptps).filter((p) => inWin(p.createdAt, from, to));
  const kept = cohort.filter((p) => KEPT.has(p.status)).length;
  const broken = cohort.filter((p) => p.status === 'Broken').length;
  const ptpOpen = cohort.filter(isOpenPtp).length;

  const visits = mine(data.visits).filter((v) => inWin(v.visitDate, from, to) && v.status !== 'Cancelled');
  const visitsCompleted = visits.filter((v) => v.status === 'Completed').length;
  const visitsDue = visits.filter((v) => v.visitDate <= today).length;

  const calls = mine(data.calls).filter((c) => inWin(c.callDate, from, to));
  const connected = calls.filter((c) => CONTACT_OUTCOMES.has(c.outcome)).length;

  const recoveryPct = pct(recovery, target);
  const ptpKeptRatio = pct(kept, kept + broken);
  const visitAdherence = pct(visitsCompleted, visitsDue);
  const score = Math.round(0.5 * Math.min(100, recoveryPct) + 0.2 * ptpKeptRatio + 0.15 * Math.min(100, visitAdherence) + 0.15 * Math.min(100, pct(connected, calls.length)));

  return {
    rmId,
    rmCount: rms.length,
    assignedLoans: loans.length,
    outstanding,
    overdue,
    nplAccounts,
    recovery,
    recoveryCount: recs.length,
    target,
    recoveryPct,
    recoveryOfOverduePct: pct(recovery, overdue + recovery),
    followUpsDue: fuTasks + fuCalls + fuPtps,
    followUps: { tasks: fuTasks, calls: fuCalls, ptps: fuPtps },
    ptpObtained: cohort.length,
    ptpKept: kept,
    ptpBroken: broken,
    ptpOpen,
    ptpKeptRatio,
    ptpConversion: pct(kept, cohort.length),
    ptpPromised: cohort.reduce((s, p) => s + p.promisedAmount, 0),
    ptpPaid: cohort.reduce((s, p) => s + p.paidAmount, 0),
    visitsScheduled: visits.length,
    visitsCompleted,
    visitsDue,
    visitAdherence,
    visitsFlagged: visits.filter((v) => v.flagged).length,
    callsMade: calls.length,
    callsConnected: connected,
    contactRatio: pct(connected, calls.length),
    tasksOpen,
    tasksOverdue,
    score,
  };
}

export interface RmDashboard {
  window: { from: string; to: string };
  rms: RecoveryManager[];
  total: RmMetrics;
  rows: (RmMetrics & { rm: RecoveryManager })[];
  monthly: { key: string; month: string; recovered: number; target: number }[];
}

export function computeRmDashboard(data: RmData, f: RmFilters, today: string): RmDashboard {
  const window = resolveWindow(f, today);
  const rms = selectRms(data, f);
  const total = computeRmMetrics(data, rms, window.from, window.to, today);
  const rows = rms.map((rm) => ({ ...computeRmMetrics(data, [rm], window.from, window.to, today, rm.id), rm }));
  const ids = new Set(rms.map((r) => r.id));
  const first = `${window.to.slice(0, 8)}01`;
  const monthly = Array.from({ length: 6 }, (_, i) => {
    const key = monthKey(addMonths(first, -(5 - i)));
    return {
      key,
      month: monthLabel(key),
      recovered: data.recoveries.filter((r) => ids.has(r.rmId) && monthKey(r.date) === key).reduce((s, r) => s + r.amount, 0),
      target: rms.reduce((s, r) => s + r.monthlyTarget, 0),
    };
  });
  return { window, rms, total, rows, monthly };
}

/** Recovery effectiveness of one RM: recovered in the last 180 days ÷ (recovered + overdue still assigned). 0-1. */
export function effectivenessOf(data: Pick<RmData, 'loans' | 'recoveries'>, rmId: string, today: string): number {
  const from = addDays(today, -180);
  const rec = data.recoveries.filter((r) => r.rmId === rmId && r.date >= from).reduce((s, r) => s + r.amount, 0);
  const od = data.loans.filter((l) => l.rmId === rmId && isLiveLoan(l)).reduce((s, l) => s + l.overdue, 0);
  return rec + od > 0 ? rec / (rec + od) : 0;
}

/* ------------------------------------------------------------------ */
/* Account allocation (simulated automatic allocation)                 */
/* ------------------------------------------------------------------ */
export interface AllocationWeights {
  geography: number;
  borrowerType: number;
  product: number;
  dpdBucket: number;
  workload: number;
  effectiveness: number;
}
export const DEFAULT_WEIGHTS: AllocationWeights = { geography: 25, borrowerType: 15, product: 10, dpdBucket: 15, workload: 20, effectiveness: 15 };
export const WEIGHT_LABELS: Record<keyof AllocationWeights, string> = {
  geography: 'Geography (branch / region)',
  borrowerType: 'Borrower type experience',
  product: 'Product experience',
  dpdBucket: 'DPD bucket & seniority',
  workload: 'RM workload',
  effectiveness: 'Recovery effectiveness',
};

export interface AllocationScope {
  regionId: string;
  branchId: string;
  product: string;
  subProduct: string;
  borrowerType: string;
  dpdBucket: string;
  fromRmId: string;
  /** only loans whose RM is inactive / missing */
  unassignedOnly: boolean;
}
export const EMPTY_SCOPE: AllocationScope = { regionId: '', branchId: '', product: '', subProduct: '', borrowerType: '', dpdBucket: '', fromRmId: '', unassignedOnly: false };

export interface AllocationParams {
  weights: AllocationWeights;
  scope: AllocationScope;
  /** a move is proposed only when the new RM scores at least this many points better */
  margin: number;
  maxMoves: number;
}

export interface AllocationProposal {
  loanId: string;
  fromRmId: string;
  toRmId: string;
  fromScore: number;
  toScore: number;
  breakdown: { key: keyof AllocationWeights; label: string; points: number }[];
  reason: string;
}

export interface RmLoad {
  rmId: string;
  accounts: number;
  outstanding: number;
  overdue: number;
}

export interface AllocationPlan {
  proposals: AllocationProposal[];
  evaluated: number;
  kept: number;
  before: RmLoad[];
  after: RmLoad[];
}

const SENIORITY: Record<string, number> = { 'Senior Recovery Manager': 2, 'Recovery Manager': 1, 'Assistant Recovery Manager': 0 };

export function loadsOf(loans: Loan[], rms: RecoveryManager[]): RmLoad[] {
  return rms.map((r) => {
    const mine = loans.filter((l) => l.rmId === r.id && isLiveLoan(l));
    return { rmId: r.id, accounts: mine.length, outstanding: mine.reduce((s, l) => s + l.outstanding, 0), overdue: mine.reduce((s, l) => s + l.overdue, 0) };
  });
}

export function loanMatchesScope(l: Loan, s: AllocationScope, cust: Customer | undefined, branch: Branch | undefined, activeIds: Set<string>): boolean {
  if (!isLiveLoan(l)) return false;
  if (s.regionId && branch?.regionId !== s.regionId) return false;
  if (s.branchId && l.branchId !== s.branchId) return false;
  if (s.product && l.product !== s.product) return false;
  if (s.subProduct && !matchesSubProduct(l, s.subProduct)) return false;
  if (s.borrowerType && cust?.borrowerType !== s.borrowerType) return false;
  if (s.dpdBucket && ageingBucket(l.dpd) !== s.dpdBucket) return false;
  if (s.fromRmId && l.rmId !== s.fromRmId) return false;
  if (s.unassignedOnly && activeIds.has(l.rmId)) return false;
  return true;
}

export function proposeAllocations(data: Pick<RmData, 'rms' | 'loans' | 'customers' | 'branches' | 'recoveries'>, params: AllocationParams, today: string): AllocationPlan {
  const active = data.rms.filter((r) => r.status === 'Active');
  const activeIds = new Set(active.map((r) => r.id));
  const custById = new Map(data.customers.map((c) => [c.id, c]));
  const branchById = new Map(data.branches.map((b) => [b.id, b]));
  const live = data.loans.filter(isLiveLoan);
  const before = loadsOf(data.loans, data.rms);
  if (!active.length) return { proposals: [], evaluated: 0, kept: 0, before, after: before };

  // experience profile of every active RM: share of its live loans per borrower type / product / bucket
  const typeShare = new Map<string, Map<string, number>>();
  const productShare = new Map<string, Map<string, number>>();
  const bucketShare = new Map<string, Map<string, number>>();
  const bump = (m: Map<string, Map<string, number>>, rmId: string, k: string) => {
    const inner = m.get(rmId) ?? new Map<string, number>();
    inner.set(k, (inner.get(k) ?? 0) + 1);
    m.set(rmId, inner);
  };
  live.forEach((l) => {
    if (!activeIds.has(l.rmId)) return;
    bump(typeShare, l.rmId, custById.get(l.customerId)?.borrowerType ?? '');
    bump(productShare, l.rmId, l.product);
    bump(bucketShare, l.rmId, ageingBucket(l.dpd));
  });
  const share = (m: Map<string, Map<string, number>>, rmId: string, k: string) => {
    const inner = m.get(rmId);
    if (!inner) return 0;
    const total = [...inner.values()].reduce((s, n) => s + n, 0);
    return total ? (inner.get(k) ?? 0) / total : 0;
  };
  const maxShare = (m: Map<string, Map<string, number>>, k: string) => Math.max(0.0001, ...active.map((r) => share(m, r.id, k)));
  const eff = new Map(active.map((r) => [r.id, effectivenessOf(data, r.id, today)]));
  const maxEff = Math.max(0.0001, ...eff.values());

  // simulated, mutable loads (updated as proposals are made so the work spreads out)
  const load = new Map<string, { accounts: number; outstanding: number }>();
  active.forEach((r) => {
    const mine = live.filter((l) => l.rmId === r.id);
    load.set(r.id, { accounts: mine.length, outstanding: mine.reduce((s, l) => s + l.outstanding, 0) });
  });
  const avgAccounts = Math.max(1, [...load.values()].reduce((s, v) => s + v.accounts, 0) / active.length);
  const avgOutstanding = Math.max(1, [...load.values()].reduce((s, v) => s + v.outstanding, 0) / active.length);

  const w = params.weights;
  const wSum = Math.max(1, w.geography + w.borrowerType + w.product + w.dpdBucket + w.workload + w.effectiveness);

  const components = (rm: RecoveryManager, l: Loan, withLoan: boolean): Record<keyof AllocationWeights, number> => {
    const cust = custById.get(l.customerId);
    const br = branchById.get(l.branchId);
    const type = cust?.borrowerType ?? '';
    const bucket = ageingBucket(l.dpd);
    const bi = AGEING_BUCKETS.indexOf(bucket);
    const idealSeniority = bi >= 3 ? 2 : bi === 2 ? 1.5 : bi === 1 ? 1 : 0.5;
    const seniorityFit = 1 - Math.abs(idealSeniority - (SENIORITY[rm.designation] ?? 1)) / 2;
    const cur = load.get(rm.id) ?? { accounts: 0, outstanding: 0 };
    const accounts = cur.accounts + (withLoan ? 1 : 0);
    const outstanding = cur.outstanding + (withLoan ? l.outstanding : 0);
    const lf = 0.5 * (accounts / avgAccounts) + 0.5 * (outstanding / avgOutstanding);
    return {
      geography: rm.branchId === l.branchId ? 1 : rm.regionId === br?.regionId ? 0.6 : 0.1,
      borrowerType: share(typeShare, rm.id, type) / maxShare(typeShare, type),
      product: share(productShare, rm.id, l.product) / maxShare(productShare, l.product),
      dpdBucket: 0.5 * seniorityFit + 0.5 * (share(bucketShare, rm.id, bucket) / maxShare(bucketShare, bucket)),
      workload: Math.max(0, Math.min(1, 1.5 - lf)),
      effectiveness: (eff.get(rm.id) ?? 0) / maxEff,
    };
  };
  const scoreOf = (c: Record<keyof AllocationWeights, number>) => Math.round(((c.geography * w.geography + c.borrowerType * w.borrowerType + c.product * w.product + c.dpdBucket * w.dpdBucket + c.workload * w.workload + c.effectiveness * w.effectiveness) / wSum) * 100);

  const candidates = live
    .filter((l) => loanMatchesScope(l, params.scope, custById.get(l.customerId), branchById.get(l.branchId), activeIds))
    .sort((a, b) => b.overdue - a.overdue);

  const proposals: AllocationProposal[] = [];
  let kept = 0;
  for (const l of candidates) {
    if (proposals.length >= params.maxMoves) break;
    const currentActive = active.find((r) => r.id === l.rmId);
    const curScore = currentActive ? scoreOf(components(currentActive, l, false)) : 0;
    let best: { rm: RecoveryManager; c: Record<keyof AllocationWeights, number>; score: number } | undefined;
    for (const rm of active) {
      if (rm.id === l.rmId) continue;
      const c = components(rm, l, true);
      const score = scoreOf(c);
      if (!best || score > best.score) best = { rm, c, score };
    }
    if (!best) continue;
    if (currentActive && best.score - curScore < params.margin) {
      kept += 1;
      continue;
    }
    const breakdown = (Object.keys(WEIGHT_LABELS) as (keyof AllocationWeights)[]).map((key) => ({ key, label: WEIGHT_LABELS[key], points: Math.round((best!.c[key] * w[key] * 100) / wSum) }));
    const top = [...breakdown].sort((a, b) => b.points - a.points).slice(0, 2).map((b) => b.label.toLowerCase());
    proposals.push({
      loanId: l.id,
      fromRmId: l.rmId,
      toRmId: best.rm.id,
      fromScore: curScore,
      toScore: best.score,
      breakdown,
      reason: currentActive ? `Better fit (+${best.score - curScore} pts): ${top.join(' and ')}` : `Current RM is inactive or missing – best fit: ${top.join(' and ')}`,
    });
    const from = load.get(l.rmId);
    if (from) {
      from.accounts -= 1;
      from.outstanding -= l.outstanding;
    }
    const to = load.get(best.rm.id)!;
    to.accounts += 1;
    to.outstanding += l.outstanding;
  }

  // after-state = current loans with the proposals applied
  const moved = new Map(proposals.map((p) => [p.loanId, p.toRmId]));
  const afterLoans = data.loans.map((l) => (moved.has(l.id) ? { ...l, rmId: moved.get(l.id)! } : l));
  return { proposals, evaluated: candidates.length, kept, before, after: loadsOf(afterLoans, data.rms) };
}

/* ------------------------------------------------------------------ */
/* Suggested tasks (risk & DPD based)                                  */
/* ------------------------------------------------------------------ */
export interface TaskSuggestion {
  key: string;
  loanId: string;
  rmId: string;
  category: TaskCategory;
  title: string;
  description: string;
  priority: TaskPriority;
  dueDate: string;
  reason: string;
  score: number;
}

const priorityFromScore = (score: number): TaskPriority => (score >= 65 ? 'Critical' : score >= 45 ? 'High' : score >= 25 ? 'Medium' : 'Low');
const maxPriority = (a: TaskPriority, b: TaskPriority): TaskPriority => (PRIORITY_RANK[a] >= PRIORITY_RANK[b] ? a : b);
const DUE_IN: Record<TaskPriority, number> = { Critical: 1, High: 2, Medium: 5, Low: 7 };

export function suggestTasks(data: RmData, today: string): TaskSuggestion[] {
  const pc = buildPriorityContext({ ptps: data.ptps, collaterals: data.collaterals, recoveries: data.recoveries, visits: data.visits, calls: data.calls }, today);
  const activeRmIds = new Set(data.rms.filter((r) => r.status === 'Active').map((r) => r.id));
  const live = data.loans.filter((l) => isLiveLoan(l) && l.dpd > 0 && activeRmIds.has(l.rmId));
  const custById = new Map(data.customers.map((c) => [c.id, c]));
  const lastCall = new Map<string, string>();
  data.calls.forEach((c) => {
    const d = day(c.callDate);
    if (d > (lastCall.get(c.loanId) ?? '')) lastCall.set(c.loanId, d);
  });
  const lastVisit = new Map<string, string>();
  data.visits.forEach((v) => v.status === 'Completed' && v.visitDate > (lastVisit.get(v.loanId) ?? '') && lastVisit.set(v.loanId, v.visitDate));
  const ptpsByLoan = new Map<string, Ptp[]>();
  data.ptps.forEach((p) => ptpsByLoan.set(p.loanId, [...(ptpsByLoan.get(p.loanId) ?? []), p]));
  const openTasks = new Set(data.tasks.filter(isOpenTask).map((t) => `${t.loanId}|${t.category}`));
  const legalLoans = new Set(data.legal.filter((c) => c.status !== 'Closed').map((c) => c.loanId));
  const critWarn = new Map<string, string>();
  data.warnings.forEach((w) => w.severity === 'Critical' && w.status !== 'Resolved' && critWarn.set(w.loanId, w.ruleName));

  const out: TaskSuggestion[] = [];
  for (const l of live) {
    const { score, reasons } = calculateRecoveryPriority(l, pc, today);
    const base = priorityFromScore(score);
    const cust = custById.get(l.customerId)?.name ?? l.accountNo;
    const ptps = ptpsByLoan.get(l.id) ?? [];
    const taken = new Set<TaskCategory>();
    const add = (category: TaskCategory, ruleKey: string, title: string, description: string, minPriority: TaskPriority, extraReason: string) => {
      if (taken.has(category) || openTasks.has(`${l.id}|${category}`)) return;
      taken.add(category);
      const priority = maxPriority(base, minPriority);
      out.push({
        key: `${ruleKey}:${l.id}`,
        loanId: l.id,
        rmId: l.rmId,
        category,
        title,
        description,
        priority,
        dueDate: addDays(today, DUE_IN[priority]),
        reason: [extraReason, ...reasons].filter(Boolean).join(' · '),
        score,
      });
    };

    const due = ptps.filter((p) => isOpenPtp(p) && p.promisedDate <= today).sort((a, b) => (a.promisedDate < b.promisedDate ? -1 : 1))[0];
    if (due) add('PTP follow-up', 'PTP-DUE', `Confirm payment against PTP of ${formatBDT(due.promisedAmount)} (due ${due.promisedDate})`, `${cust}: the promise date has arrived. Call/visit the borrower and confirm the payment; record it against the PTP, or mark the promise broken/rescheduled.`, 'High', `PTP due ${due.promisedDate}`);
    const brokenRecent = ptps.filter((p) => p.status === 'Broken' && p.promisedDate >= addDays(today, -14));
    if (brokenRecent.length && !ptps.some(isOpenPtp)) add('PTP follow-up', 'PTP-BROKEN', 'Re-engage borrower after broken promise', `${cust} broke a promise recently and has no open PTP. Understand the reason and obtain a fresh, dated commitment.`, 'High', `${brokenRecent.length} broken PTP in 14 days`);
    if (l.dpd >= 90 && (lastVisit.get(l.id) ?? '') < addDays(today, -45)) add('Field visit', 'VISIT', `Field visit – ${cust} (${l.dpd} DPD)`, 'Verify business/residence and collateral, meet the decision maker, negotiate a repayment plan and capture GPS check-in.', 'Medium', 'no completed visit in 45 days');
    const callGap = l.dpd >= 60 ? 14 : 21;
    if ((lastCall.get(l.id) ?? '') < addDays(today, -callGap)) add('Call', 'CALL', `Follow-up call – overdue ${formatBDTCompact(l.overdue)} (${l.dpd} DPD)`, `Call ${cust}, discuss the overdue amount and obtain a payment commitment. Log the outcome in Call History.`, l.dpd >= 60 ? 'Medium' : 'Low', `no call in ${callGap}+ days`);
    const fsv = pc.fsv.get(l.id);
    if (l.dpd >= 90 && fsv !== undefined && fsv < l.outstanding) add('Collateral', 'COLL', 'Re-inspect collateral – security shortfall', `Forced-sale value (${formatBDTCompact(fsv)}) is below the outstanding (${formatBDTCompact(l.outstanding)}). Inspect and request revaluation.`, 'Medium', 'security shortfall');
    if (l.dpd >= 180 && !legalLoans.has(l.id) && l.overdue >= 10_00_000) add('Legal follow-up', 'LEGAL', 'Review for legal notice / suit filing', `Account is ${l.dpd} DPD with ${formatBDTCompact(l.overdue)} overdue and no legal case. Prepare a recommendation for the legal officer.`, 'High', 'no legal action yet');
    const cw = critWarn.get(l.id);
    if (cw) add('Other', 'EW', `Review critical early-warning: ${cw}`, 'A critical early-warning alert is active on this account. Review and acknowledge or resolve it in Loan Monitoring.', 'Critical', `critical alert – ${cw}`);
  }
  return out.sort((a, b) => PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] || b.score - a.score);
}

/* ------------------------------------------------------------------ */
/* Escalation detection                                                */
/* ------------------------------------------------------------------ */
export interface EscalationCandidate {
  autoKey: string;
  rmId: string;
  loanId?: string;
  type: EscalationType;
  severity: WarningSeverity;
  title: string;
  description: string;
}

export function detectEscalations(data: RmData, today: string): EscalationCandidate[] {
  const out: EscalationCandidate[] = [];
  const existing = new Set(data.escalations.map((e) => e.autoKey).filter(Boolean) as string[]);
  const push = (c: EscalationCandidate) => {
    if (!existing.has(c.autoKey)) {
      existing.add(c.autoKey);
      out.push(c);
    }
  };
  const loanById = new Map(data.loans.map((l) => [l.id, l]));
  const acct = (id?: string) => (id ? loanById.get(id)?.accountNo ?? id : '');
  const month = today.slice(0, 7);

  // 1. repeated broken PTPs
  const brokenBy = new Map<string, Ptp[]>();
  data.ptps.filter((p) => p.status === 'Broken' && p.promisedDate >= addDays(today, -60)).forEach((p) => brokenBy.set(p.loanId, [...(brokenBy.get(p.loanId) ?? []), p]));
  brokenBy.forEach((list, loanId) => {
    const l = loanById.get(loanId);
    if (!l || list.length < 2 || !isLiveLoan(l)) return;
    push({ autoKey: `BPTP-${loanId}-${list.length}`, rmId: l.rmId, loanId, type: 'Repeated broken PTP', severity: list.length >= 3 ? 'Critical' : 'High', title: `${list.length} broken promises on ${acct(loanId)}`, description: `The borrower has broken ${list.length} promises-to-pay in the last 60 days (${formatBDT(list.reduce((s, p) => s + p.promisedAmount, 0))} promised). Consider a field visit, legal notice or revised strategy.` });
  });

  // 2. geofence breaches in the last 30 days
  data.visits.filter((v) => v.flagged && v.status === 'Completed' && v.visitDate >= addDays(today, -30)).forEach((v) =>
    push({ autoKey: `GEO-${v.id}`, rmId: v.rmId, loanId: v.loanId, type: 'Geofence breach', severity: 'High', title: `Visit check-in outside the allowed radius – ${acct(v.loanId)}`, description: `Visit ${v.id} on ${v.visitDate} was checked in ${v.distanceM ?? '?'} m from the borrower location (allowed ${v.radiusM ?? '?'} m). Verify that the visit took place.` }),
  );

  // 3. high-priority tasks overdue by 5+ days
  data.tasks.filter((t) => isOpenTask(t) && (t.priority === 'High' || t.priority === 'Critical') && t.dueDate <= addDays(today, -5)).forEach((t) =>
    push({ autoKey: `TASK-${t.id}`, rmId: t.rmId, loanId: t.loanId, type: 'Overdue task', severity: t.priority === 'Critical' ? 'High' : 'Medium', title: `${t.priority} task overdue by ${daysBetween(t.dueDate, today)} days`, description: `"${t.title}" was due on ${t.dueDate} and is still ${t.status.toLowerCase()}.` }),
  );

  // 4. no borrower contact on 90+ DPD accounts
  const pc = buildPriorityContext({ ptps: data.ptps, collaterals: data.collaterals, recoveries: data.recoveries, visits: data.visits, calls: data.calls }, today);
  data.loans.filter((l) => isLiveLoan(l) && l.dpd >= 90 && l.overdue >= 5_00_000).forEach((l) => {
    const last = pc.lastContact.get(l.id);
    if (!last || last < addDays(today, -30)) push({ autoKey: `NOC-${l.id}-${month}`, rmId: l.rmId, loanId: l.id, type: 'No borrower contact', severity: 'High', title: `No contact for ${last ? `${daysBetween(last, today)} days` : 'a long time'} – ${acct(l.id)}`, description: `${l.dpd} DPD, ${formatBDTCompact(l.overdue)} overdue, and no call, visit, PTP or recovery in the last 30 days.` });
  });

  // 5. visits that were never completed
  data.visits.filter((v) => (v.status === 'Planned' && v.visitDate <= addDays(today, -7)) || (v.status === 'Missed' && v.visitDate >= addDays(today, -30))).forEach((v) =>
    push({ autoKey: `VIS-${v.id}`, rmId: v.rmId, loanId: v.loanId, type: 'Missed visit', severity: 'Medium', title: `${v.status === 'Missed' ? 'Missed' : 'Unreported'} visit – ${acct(v.loanId)}`, description: `Visit ${v.id} was planned for ${v.visitDate} and has ${v.status === 'Missed' ? 'been marked missed' : 'no recorded outcome'}.` }),
  );

  // 6. last completed month: achievement below 40 %
  const lastMonthStart = addMonths(`${today.slice(0, 8)}01`, -1);
  const lastMonthEnd = addDays(`${today.slice(0, 8)}01`, -1);
  data.rms.filter((r) => r.status === 'Active').forEach((rm) => {
    const rec = data.recoveries.filter((r) => r.rmId === rm.id && r.date >= lastMonthStart && r.date <= lastMonthEnd).reduce((s, r) => s + r.amount, 0);
    const pctA = pct(rec, rm.monthlyTarget);
    if (pctA < 40) push({ autoKey: `TGT-${rm.id}-${monthKey(lastMonthStart)}`, rmId: rm.id, type: 'Target shortfall', severity: 'Medium', title: `${monthLabel(monthKey(lastMonthStart))}: ${pctA.toFixed(0)}% of target`, description: `${rm.name} recovered ${formatBDT(rec)} against a monthly target of ${formatBDT(rm.monthlyTarget)}.` });
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Incentives (configurable prototype assumption)                      */
/* ------------------------------------------------------------------ */
export const DEFAULT_INCENTIVE_RATES = { baseRatePct: 0.5, nplPremiumPct: 0.75, achievementBonusPct: 20, bonusThresholdPct: 100, monthlyCap: 1_50_000 };

export interface IncentiveCalc {
  recoveryAmount: number;
  nplRecoveryAmount: number;
  target: number;
  achievementPct: number;
  baseIncentive: number;
  nplPremium: number;
  achievementBonus: number;
  grossIncentive: number;
  capApplied: boolean;
  incentiveAmount: number;
}

export function calculateIncentive(
  rm: Pick<RecoveryManager, 'id' | 'monthlyTarget'>,
  period: string,
  rates: Pick<IncentiveConfig, 'baseRatePct' | 'nplPremiumPct' | 'achievementBonusPct' | 'bonusThresholdPct' | 'monthlyCap'>,
  data: Pick<RmData, 'recoveries' | 'history' | 'loans'>,
): IncentiveCalc {
  const snaps = buildSnapIndex(data.history);
  const loanById = new Map(data.loans.map((l) => [l.id, l]));
  const recs = data.recoveries.filter((r) => r.rmId === rm.id && monthKey(r.date) === period);
  const recoveryAmount = recs.reduce((s, r) => s + r.amount, 0);
  const isNpl = (loanId: string, date: string) => {
    const snap = snapshotAsOf(snaps.get(loanId), date);
    const cls = snap?.classification ?? loanById.get(loanId)?.classification;
    return cls === 'Sub-Standard' || cls === 'Doubtful' || cls === 'Bad/Loss';
  };
  const nplRecoveryAmount = recs.filter((r) => isNpl(r.loanId, r.date)).reduce((s, r) => s + r.amount, 0);
  const achievementPct = pct(recoveryAmount, rm.monthlyTarget);
  const baseIncentive = Math.round((recoveryAmount * rates.baseRatePct) / 100);
  const nplPremium = Math.round((nplRecoveryAmount * rates.nplPremiumPct) / 100);
  const achievementBonus = achievementPct >= rates.bonusThresholdPct && recoveryAmount > 0 ? Math.round(((baseIncentive + nplPremium) * rates.achievementBonusPct) / 100) : 0;
  const gross = baseIncentive + nplPremium + achievementBonus;
  const capApplied = rates.monthlyCap > 0 && gross > rates.monthlyCap;
  return { recoveryAmount, nplRecoveryAmount, target: rm.monthlyTarget, achievementPct: round1(achievementPct), baseIncentive, nplPremium, achievementBonus, grossIncentive: gross, capApplied, incentiveAmount: capApplied ? rates.monthlyCap : gross };
}

/* ------------------------------------------------------------------ */
/* PTP analytics                                                       */
/* ------------------------------------------------------------------ */
export interface PtpFilters {
  from: string;
  to: string;
  rmId: string;
  regionId: string;
  branchId?: string;
  supervisorId?: string;
}
export const EMPTY_PTP_FILTERS: PtpFilters = { from: '', to: '', rmId: '', regionId: '', branchId: '', supervisorId: '' };

export interface PtpGroupRow {
  name: string;
  total: number;
  closed: number;
  kept: number;
  broken: number;
  keptRatio: number;
  conversion: number;
  promised: number;
  paid: number;
  realization: number;
}

function groupRow(name: string, list: Ptp[]): PtpGroupRow {
  const closed = list.filter((p) => KEPT.has(p.status) || p.status === 'Broken');
  const kept = list.filter((p) => KEPT.has(p.status)).length;
  const promised = closed.reduce((s, p) => s + p.promisedAmount, 0);
  const paid = closed.reduce((s, p) => s + p.paidAmount, 0);
  return { name, total: list.length, closed: closed.length, kept, broken: closed.length - kept, keptRatio: pct(kept, closed.length), conversion: pct(kept, list.length), promised, paid, realization: pct(paid, promised) };
}

export interface PtpAnalytics {
  window: { from: string; to: string };
  scope: Ptp[];
  kpi: PtpGroupRow & { open: number; openAmount: number; dueToday: number; overdue: number; paymentNotPosted: number };
  status: { name: string; value: number; color: string }[];
  monthly: { key: string; month: string; obtained: number; kept: number; broken: number; keptRatio: number; conversion: number }[];
  byConfidence: PtpGroupRow[];
  bySentiment: PtpGroupRow[];
  byMode: PtpGroupRow[];
  byBucket: PtpGroupRow[];
  byRm: PtpGroupRow[];
  funnel: { name: string; value: number }[];
  callOutcomes: { name: string; value: number }[];
}

export const PTP_STATUS_COLORS: Record<string, string> = { Kept: '#10b981', 'Partially Kept': '#f59e0b', Broken: '#ef4444', Pending: '#38bdf8', Rescheduled: '#8b5cf6' };

export function computePtpAnalytics(data: RmData, f: PtpFilters, today: string): PtpAnalytics {
  const window = resolveWindow(f, today);
  const rms = selectRms(data, { ...EMPTY_RM_FILTERS, rmId: f.rmId, regionId: f.regionId, branchId: f.branchId ?? '', supervisorId: f.supervisorId ?? '' });
  const ids = new Set(rms.map((r) => r.id));
  const loanById = new Map(data.loans.map((l) => [l.id, l]));
  const scope = data.ptps.filter((p) => ids.has(p.rmId) && inWin(p.createdAt, window.from, window.to));
  const all = data.ptps.filter((p) => ids.has(p.rmId));

  const kpiRow = groupRow('All', scope);
  const open = all.filter(isOpenPtp);
  const kpi = {
    ...kpiRow,
    open: open.length,
    openAmount: open.reduce((s, p) => s + p.promisedAmount - p.paidAmount, 0),
    dueToday: open.filter((p) => p.promisedDate === today).length,
    overdue: open.filter((p) => p.promisedDate < today).length,
    paymentNotPosted: all.filter((p) => p.status === 'Kept' && p.paidAmount <= 0).length,
  };

  const first = `${window.to.slice(0, 8)}01`;
  const monthly = Array.from({ length: 6 }, (_, i) => {
    const key = monthKey(addMonths(first, -(5 - i)));
    const list = all.filter((p) => monthKey(p.createdAt) === key);
    const r = groupRow(key, list);
    return { key, month: monthLabel(key), obtained: list.length, kept: r.kept, broken: r.broken, keptRatio: round1(r.keptRatio), conversion: round1(r.conversion) };
  });

  const by = (keyOf: (p: Ptp) => string | undefined, order?: string[]) => {
    const m = new Map<string, Ptp[]>();
    scope.forEach((p) => {
      const k = keyOf(p) ?? 'Not recorded';
      m.set(k, [...(m.get(k) ?? []), p]);
    });
    const names = order ? [...order.filter((o) => m.has(o)), ...[...m.keys()].filter((k) => !order.includes(k))] : [...m.keys()].sort();
    return names.map((n) => groupRow(n, m.get(n)!));
  };

  const calls = data.calls.filter((c) => ids.has(c.rmId) && inWin(c.callDate, window.from, window.to));
  const contacts = calls.filter((c) => CONTACT_OUTCOMES.has(c.outcome));
  const funnel = [
    { name: 'Calls made', value: calls.length },
    { name: 'Borrower reached', value: contacts.length },
    { name: 'Commitments on call', value: calls.filter((c) => c.outcome === 'Commitment').length },
    { name: 'PTPs recorded', value: scope.length },
    { name: 'PTPs kept / part-kept', value: kpiRow.kept },
    { name: 'PTPs with cash posted', value: scope.filter((p) => p.paidAmount > 0).length },
  ];

  const outcomes = new Map<string, number>();
  calls.forEach((c) => outcomes.set(c.outcome, (outcomes.get(c.outcome) ?? 0) + 1));

  return {
    window,
    scope,
    kpi,
    status: Object.keys(PTP_STATUS_COLORS).map((s) => ({ name: s, value: scope.filter((p) => p.status === s).length, color: PTP_STATUS_COLORS[s] })),
    monthly,
    byConfidence: by((p) => p.confidence, PTP_CONFIDENCE),
    bySentiment: by((p) => p.sentiment, SENTIMENTS),
    byMode: by((p) => p.mode, PAYMENT_MODES),
    byBucket: by((p) => (loanById.get(p.loanId) ? ageingBucket(loanById.get(p.loanId)!.dpd) : undefined), AGEING_BUCKETS),
    byRm: rms.map((r) => groupRow(r.name, scope.filter((p) => p.rmId === r.id))).filter((r) => r.total > 0),
    funnel,
    callOutcomes: CALL_OUTCOMES.map((o) => ({ name: o, value: outcomes.get(o) ?? 0 })),
  };
}

/* ------------------------------------------------------------------ */
/* Simulated GPS / geofence helpers                                    */
/* ------------------------------------------------------------------ */
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Great-circle distance in metres. */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

/** Borrower premises (simulated): the branch location nudged by up to ~600 m, stable per borrower. */
export function visitTarget(branch: { lat: number; lng: number } | undefined, customerId: string): { lat: number; lng: number } {
  const h = hashStr(customerId);
  const lat0 = branch?.lat ?? 23.7461;
  const lng0 = branch?.lng ?? 90.3742;
  return { lat: +(lat0 + ((h % 1000) / 1000 - 0.5) * 0.011).toFixed(5), lng: +(lng0 + (((h >>> 10) % 1000) / 1000 - 0.5) * 0.011).toFixed(5) };
}

/** A GPS fix `meters` away from the target in direction `bearingDeg`. */
export function fixAt(target: { lat: number; lng: number }, meters: number, bearingDeg: number): { lat: number; lng: number } {
  const b = (bearingDeg * Math.PI) / 180;
  const dLat = (meters * Math.cos(b)) / 111_320;
  const dLng = (meters * Math.sin(b)) / (111_320 * Math.cos((target.lat * Math.PI) / 180));
  return { lat: +(target.lat + dLat).toFixed(6), lng: +(target.lng + dLng).toFixed(6) };
}
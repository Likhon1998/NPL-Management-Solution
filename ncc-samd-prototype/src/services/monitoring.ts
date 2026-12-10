/**
 * Dashboard / portfolio analytics engine (PURE – receives the data, returns numbers).
 * The Head Office dashboard and the Loan Monitoring portfolio dashboard both call computeDashboard(), so
 * every KPI and chart is calculated from LocalStorage data and reacts to the same filters.
 *
 * ASSUMPTIONS (also listed under Administration → Data Tools → Business rules):
 *  - Date range filters FLOW figures (recoveries, write-offs, activities, trends). Portfolio STOCK figures
 *    (accounts, outstanding, overdue, NPL/SMA) are shown "as of" the range end date, read from DPD history
 *    snapshots; with no end date they are live values.
 *  - Targets = sum of the RMs' monthly targets in scope × months in the period. When product / borrower type /
 *    classification / DPD-bucket filters are active the target is prorated by the share of the RMs' portfolio
 *    that matches the filter.
 */
import type { AuditLog, Branch, CallLog, Collateral, Customer, DpdSnapshot, LegalCase, Loan, LoanClassification, Ptp, Recovery, RecoveryManager, Visit, WriteOff } from '../types';
import { AGEING_BUCKETS, ageingBucket, CLASSIFICATIONS, CLASSIFICATION_COLORS } from '../utils/classification';
import { addDays, addMonths, monthKey, monthLabel } from '../utils/format';
import { loanSizeBand } from '../utils/loanSize';
import { matchesSubProduct } from '../utils/subProduct';
import { getProvisionRate, isLiveLoan } from './derived';
import { buildPriorityContext, buildSnapIndex, calculateRecoveryPriority, snapshotAsOf, type PriorityContext, type PriorityResult, type SnapIndex } from './priority';

export { buildPriorityContext, buildSnapIndex, calculateRecoveryPriority, snapshotAsOf };
export type { PriorityContext, PriorityResult };

export interface PortfolioFilters {
  from: string;
  to: string;
  regionId: string;
  branchId: string;
  product: string;
  /** CBS sub-product name. Empty means all sub-products. */
  subProduct: string;
  /** Borrower segment (Corporate / SME / Retail / Cards). Comma-separated for multi-select, e.g. "Corporate,SME". */
  borrowerType: string;
  /** Loan size band (by sanctioned limit) – see utils/loanSize */
  loanSize: string;
  classification: string;
  rmId: string;
  dpdBucket: string;
}

export const EMPTY_FILTERS: PortfolioFilters = { from: '', to: '', regionId: '', branchId: '', product: '', subProduct: '', borrowerType: '', loanSize: '', classification: '', rmId: '', dpdBucket: '' };

export const hasLoanFilters = (f: PortfolioFilters) => !!(f.regionId || f.branchId || f.product || f.subProduct || f.borrowerType || f.loanSize || f.classification || f.rmId || f.dpdBucket);
export const hasAnyFilter = (f: PortfolioFilters) => hasLoanFilters(f) || !!(f.from || f.to);

/** True when filter is empty (All) or the borrower's segment is among the selected values. */
export function matchesBorrowerFilter(filter: string, actual?: string) {
  if (!filter) return true;
  const selected = filter.split(',').map((s) => s.trim()).filter(Boolean);
  if (!selected.length) return true;
  return !!actual && selected.includes(actual);
}

export function formatBorrowerFilterLabel(filter: string) {
  if (!filter) return 'All';
  return filter.split(',').map((s) => s.trim()).filter(Boolean).join(' + ') || 'All';
}

export interface MonitoringData {
  loans: Loan[];
  customers: Customer[];
  branches: Branch[];
  rms: RecoveryManager[];
  recoveries: Recovery[];
  ptps: Ptp[];
  legal: LegalCase[];
  writeOffs: WriteOff[];
  visits: Visit[];
  calls: CallLog[];
  audits: AuditLog[];
  history: DpdSnapshot[];
  collaterals: Collateral[];
  /** linked records (id → loanId) used to attribute audit entries to loans */
  linked?: Map<string, string>;
}

export interface LoanRow {
  loan: Loan;
  customerName: string;
  cif: string;
  borrowerType: string;
  regionId: string;
  dpd: number;
  classification: LoanClassification;
  outstanding: number;
  overdue: number;
  totalClaim: number;
}

const NPL: LoanClassification[] = ['Sub-Standard', 'Doubtful', 'Bad/Loss'];
const isNpl = (c: LoanClassification) => NPL.includes(c);

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */
const inRange = (d: string | undefined, from: string, to: string) => !!d && (!from || d.slice(0, 10) >= from) && (!to || d.slice(0, 10) <= to);
const monthEnd = (key: string) => addDays(addMonths(`${key}-01`, 1), -1);

function monthKeysBetween(from: string, to: string, max = 24): string[] {
  const keys: string[] = [];
  let cur = `${from.slice(0, 7)}-01`;
  const end = `${to.slice(0, 7)}-01`;
  while (cur <= end && keys.length < 60) {
    keys.push(monthKey(cur));
    cur = addMonths(cur, 1);
  }
  return keys.slice(-max);
}

interface Ctx {
  data: MonitoringData;
  f: PortfolioFilters;
  today: string;
  custById: Map<string, Customer>;
  branchById: Map<string, Branch>;
  snaps: SnapIndex;
}

function matchesDims(c: Ctx, l: Loan, withRm = true): boolean {
  const { f } = c;
  const cust = c.custById.get(l.customerId);
  const br = c.branchById.get(l.branchId);
  if (f.regionId && br?.regionId !== f.regionId) return false;
  if (f.branchId && l.branchId !== f.branchId) return false;
  if (f.product && l.product !== f.product) return false;
  if (f.subProduct && !matchesSubProduct(l, f.subProduct)) return false;
  if (!matchesBorrowerFilter(f.borrowerType, cust?.borrowerType)) return false;
  if (f.loanSize && loanSizeBand(l.sanctionAmount) !== f.loanSize) return false;
  if (withRm && f.rmId && l.rmId !== f.rmId) return false;
  return true;
}

function rowFor(c: Ctx, l: Loan, v: { dpd: number; classification: LoanClassification; outstanding: number; overdue: number; totalClaim: number }): LoanRow {
  const cust = c.custById.get(l.customerId);
  return { loan: l, customerName: cust?.name ?? '—', cif: cust?.cif ?? '', borrowerType: cust?.borrowerType ?? '', regionId: c.branchById.get(l.branchId)?.regionId ?? '', ...v };
}

/** Portfolio stock as of a date: live balances for today, DPD-history snapshots for earlier dates. Applies every filter. */
export function stockRowsAsOf(c: Ctx, asOf: string): LoanRow[] {
  const out: LoanRow[] = [];
  const live = asOf >= c.today;
  for (const l of c.data.loans) {
    if (!matchesDims(c, l)) continue;
    let row: LoanRow;
    if (live) {
      if (!isLiveLoan(l)) continue;
      row = rowFor(c, l, { dpd: l.dpd, classification: l.classification, outstanding: l.outstanding, overdue: l.overdue, totalClaim: l.totalClaim });
    } else {
      const s = snapshotAsOf(c.snaps.get(l.id), asOf);
      if (!s || s.outstanding <= 0) continue;
      row = rowFor(c, l, { dpd: s.dpd, classification: s.classification, outstanding: s.outstanding, overdue: s.overdue, totalClaim: s.outstanding + l.unappliedInterest });
    }
    if (c.f.classification && row.classification !== c.f.classification) continue;
    if (c.f.dpdBucket && ageingBucket(row.dpd) !== c.f.dpdBucket) continue;
    out.push(row);
  }
  return out;
}

/** Portfolio stock as of a date with the given filters – for reports that need the same history logic as the dashboards. */
export function stockAsOf(data: MonitoringData, f: PortfolioFilters, today: string, asOf: string): LoanRow[] {
  return stockRowsAsOf(
    { data, f, today, custById: new Map(data.customers.map((x) => [x.id, x])), branchById: new Map(data.branches.map((x) => [x.id, x])), snaps: buildSnapIndex(data.history) },
    asOf,
  );
}

/* ------------------------------------------------------------------ */
/* Recovery priority                                                   */
/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* Result types                                                        */
/* ------------------------------------------------------------------ */
export interface RmActivity {
  id: string;
  at: string;
  type: 'Recovery' | 'Visit' | 'Call';
  rmId: string;
  loanId: string;
  text: string;
  amount?: number;
}

export interface DashboardResult {
  asOf: string;
  window: { from: string; to: string; months: string[]; explicit: boolean };
  kpi: {
    accounts: number;
    outstanding: number;
    overdue: number;
    totalClaim: number;
    avgDpd: number;
    provision: number;
    recovery: number;
    recoveryCount: number;
    npl: { count: number; outstanding: number };
    sma: { count: number; outstanding: number };
    nplRatio: number;
    writtenOff: { amount: number; count: number };
    activeCases: number;
  };
  monthly: { key: string; month: string; recovered: number; target: number; achievementPct: number; count: number }[];
  trend: { key: string; month: string; sma: number; npl: number; smaOutstanding: number; nplOutstanding: number }[];
  branchPerf: { branchId: string; branch: string; recovered: number; target: number; achievementPct: number }[];
  productDist: { name: string; value: number; count: number }[];
  dpdBuckets: { bucket: string; count: number; outstanding: number }[];
  classDist: { name: string; value: number; count: number; color: string }[];
  borrowerTypeDist: { name: string; value: number; count: number }[];
  branchExposure: { branch: string; branchId: string; regular: number; classified: number; outstanding: number; count: number }[];
  topOverdue: LoanRow[];
  priority: { row: LoanRow; score: number; reasons: string[] }[];
  upcomingPtps: Ptp[];
  hearings: LegalCase[];
  rmActivities: RmActivity[];
  systemActivities: AuditLog[];
  rows: LoanRow[];
}

const shortBranch = (n: string) => n.replace(' Corporate', '').replace(' Zindabazar', '');

/* ------------------------------------------------------------------ */
/* Main entry                                                          */
/* ------------------------------------------------------------------ */
export function computeDashboard(data: MonitoringData, f: PortfolioFilters, today: string): DashboardResult {
  const c: Ctx = {
    data,
    f,
    today,
    custById: new Map(data.customers.map((x) => [x.id, x])),
    branchById: new Map(data.branches.map((x) => [x.id, x])),
    snaps: buildSnapIndex(data.history),
  };
  const explicit = !!(f.from || f.to);
  const asOf = f.to && f.to < today ? f.to : today;

  /* ---- stock (as of) ---- */
  const rows = stockRowsAsOf(c, asOf);
  const sum = (a: LoanRow[], k: 'outstanding' | 'overdue' | 'totalClaim') => a.reduce((s, r) => s + r[k], 0);
  const nplRows = rows.filter((r) => isNpl(r.classification));
  const smaRows = rows.filter((r) => r.classification === 'SMA');
  const outstanding = sum(rows, 'outstanding');

  /* ---- loans in scope for flow figures (current classification / bucket) ---- */
  const flowLoans = data.loans.filter((l) => matchesDims(c, l) && (!f.classification || l.classification === f.classification) && (!f.dpdBucket || ageingBucket(l.dpd) === f.dpdBucket));
  const flowIds = new Set(flowLoans.map((l) => l.id));
  const loanById = new Map(data.loans.map((l) => [l.id, l]));

  /* ---- period ---- */
  const winTo = f.to || today;
  const winFrom = f.from || `${addMonths(`${today.slice(0, 8)}01`, -11)}`;
  const months = monthKeysBetween(winFrom, winTo, 24);
  const periodFrom = f.from || '';
  const periodTo = f.to || '';

  /* ---- recoveries ---- */
  const recs = data.recoveries.filter((r) => flowIds.has(r.loanId));
  const kpiRecs = recs.filter((r) => inRange(r.date, periodFrom, periodTo));
  const recovery = kpiRecs.reduce((s, r) => s + r.amount, 0);

  /* ---- write-offs / legal ---- */
  const wo = data.writeOffs.filter((w) => w.status === 'Written Off' && flowIds.has(w.loanId) && inRange(w.approvalDate ?? w.proposedDate, periodFrom, periodTo));
  const cases = data.legal.filter((k) => flowIds.has(k.loanId) && (k.status === 'Open' || k.status === 'On Hold') && (!periodTo || k.filingDate <= periodTo));

  /* ---- targets ---- */
  const rmScope = (r: RecoveryManager) => (!f.regionId || r.regionId === f.regionId) && (!f.branchId || r.branchId === f.branchId) && (!f.rmId || r.id === f.rmId);
  const scopeRms = data.rms.filter((r) => r.status === 'Active' && rmScope(r));
  const filteredByLoan = !!(f.product || f.subProduct || f.borrowerType || f.loanSize || f.classification || f.dpdBucket);
  const liveLoans = data.loans.filter(isLiveLoan);
  const scopeOut = (pred: (l: Loan) => boolean) => liveLoans.filter(pred).reduce((s, l) => s + l.outstanding, 0);
  const matchOut = (pred: (l: Loan) => boolean) => liveLoans.filter((l) => pred(l) && matchesDims(c, l) && (!f.classification || l.classification === f.classification) && (!f.dpdBucket || ageingBucket(l.dpd) === f.dpdBucket)).reduce((s, l) => s + l.outstanding, 0);
  const rmIdsInScope = new Set(scopeRms.map((r) => r.id));
  const ratioAll = filteredByLoan ? (() => { const s = scopeOut((l) => rmIdsInScope.has(l.rmId)); return s ? matchOut((l) => rmIdsInScope.has(l.rmId)) / s : 0; })() : 1;
  const monthlyTarget = scopeRms.reduce((s, r) => s + r.monthlyTarget, 0) * ratioAll;

  const monthly = months.map((k) => {
    const mine = recs.filter((r) => monthKey(r.date) === k && inRange(r.date, periodFrom, periodTo));
    const recovered = mine.reduce((s, r) => s + r.amount, 0);
    return { key: k, month: monthLabel(k), recovered, target: Math.round(monthlyTarget), achievementPct: monthlyTarget ? (recovered / monthlyTarget) * 100 : 0, count: mine.length };
  });

  /* ---- NPL vs SMA trend ---- */
  const trend = months.map((k) => {
    const end = monthEnd(k);
    const rs = stockRowsAsOf(c, end >= today ? today : end);
    const sma = rs.filter((r) => r.classification === 'SMA');
    const npl = rs.filter((r) => isNpl(r.classification));
    return { key: k, month: monthLabel(k), sma: sma.length, npl: npl.length, smaOutstanding: sum(sma, 'outstanding'), nplOutstanding: sum(npl, 'outstanding') };
  });

  /* ---- branch performance ---- */
  const branchPerf = data.branches
    .filter((b) => (!f.regionId || b.regionId === f.regionId) && (!f.branchId || b.id === f.branchId))
    .map((b) => {
      const brRms = scopeRms.filter((r) => r.branchId === b.id);
      const brIds = new Set(brRms.map((r) => r.id));
      const ratio = filteredByLoan ? (() => { const s = scopeOut((l) => l.branchId === b.id && brIds.has(l.rmId)); return s ? matchOut((l) => l.branchId === b.id && brIds.has(l.rmId)) / s : 0; })() : 1;
      const target = Math.round(brRms.reduce((s, r) => s + r.monthlyTarget, 0) * ratio * months.length);
      const recovered = recs.filter((r) => loanById.get(r.loanId)?.branchId === b.id && months.includes(monthKey(r.date)) && inRange(r.date, periodFrom, periodTo)).reduce((s, r) => s + r.amount, 0);
      return { branchId: b.id, branch: shortBranch(b.name), recovered, target, achievementPct: target ? (recovered / target) * 100 : 0 };
    })
    .filter((b) => b.target > 0 || b.recovered > 0)
    .sort((a, b) => b.recovered - a.recovered);

  /* ---- distributions ---- */
  const group = <K extends string>(keyOf: (r: LoanRow) => K) => {
    const m = new Map<K, { value: number; count: number }>();
    rows.forEach((r) => {
      const cur = m.get(keyOf(r)) ?? { value: 0, count: 0 };
      cur.value += r.outstanding;
      cur.count += 1;
      m.set(keyOf(r), cur);
    });
    return [...m.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.value - a.value);
  };
  const productDist = group((r) => r.loan.product);
  const borrowerTypeDist = group((r) => r.borrowerType || 'Unknown');
  const dpdBuckets = AGEING_BUCKETS.map((b) => {
    const mine = rows.filter((r) => ageingBucket(r.dpd) === b);
    return { bucket: b, count: mine.length, outstanding: sum(mine, 'outstanding') };
  });
  const classDist = CLASSIFICATIONS.map((k) => {
    const mine = rows.filter((r) => r.classification === k);
    return { name: k, value: sum(mine, 'outstanding'), count: mine.length, color: CLASSIFICATION_COLORS[k] };
  });
  const branchExposure = data.branches
    .map((b) => {
      const mine = rows.filter((r) => r.loan.branchId === b.id);
      const cls = mine.filter((r) => isNpl(r.classification));
      return { branch: shortBranch(b.name), branchId: b.id, outstanding: sum(mine, 'outstanding'), classified: sum(cls, 'outstanding'), regular: sum(mine, 'outstanding') - sum(cls, 'outstanding'), count: mine.length };
    })
    .filter((b) => b.count > 0)
    .sort((a, b) => b.outstanding - a.outstanding);

  /* ---- tables ---- */
  const topOverdue = rows.filter((r) => r.overdue > 0).sort((a, b) => b.overdue - a.overdue).slice(0, 8);
  const pc = buildPriorityContext(data, today);
  const priority = rows
    .filter((r) => r.dpd >= 30)
    .map((r) => ({ row: r, ...calculateRecoveryPriority(r.loan, pc, today) }))
    .sort((a, b) => b.score - a.score || b.row.overdue - a.row.overdue)
    .slice(0, 8);
  const upcomingPtps = data.ptps
    .filter((p) => flowIds.has(p.loanId) && (p.status === 'Pending' || p.status === 'Rescheduled') && p.promisedDate <= addDays(today, 14))
    .sort((a, b) => (a.promisedDate < b.promisedDate ? -1 : a.promisedDate > b.promisedDate ? 1 : 0))
    .slice(0, 8);
  const hearings = data.legal
    .filter((k) => flowIds.has(k.loanId) && k.status !== 'Closed' && k.nextHearingDate && k.nextHearingDate >= today)
    .sort((a, b) => (a.nextHearingDate! < b.nextHearingDate! ? -1 : 1))
    .slice(0, 8);

  const acts: RmActivity[] = [];
  const nowIso = new Date().toISOString();
  const at = (d: string) => (d.length === 10 ? `${d}T12:00:00` : d);
  const actOk = (d: string) => inRange(d, periodFrom, periodTo) && at(d) <= nowIso.slice(0, 19) + 'Z';
  kpiRecs.forEach((r) => actOk(r.date) && acts.push({ id: r.id, at: r.createdAt || at(r.date), type: 'Recovery', rmId: r.rmId, loanId: r.loanId, text: `Collected via ${r.mode}${r.source && r.source !== 'Collection' ? ` (${r.source})` : ''}`, amount: r.amount }));
  data.visits.forEach((v) => flowIds.has(v.loanId) && v.status === 'Completed' && actOk(v.visitDate) && acts.push({ id: v.id, at: at(v.visitDate), type: 'Visit', rmId: v.rmId, loanId: v.loanId, text: `${v.purpose} – ${v.outcome}` }));
  data.calls.forEach((k) => flowIds.has(k.loanId) && actOk(k.callDate) && acts.push({ id: k.id, at: k.callDate, type: 'Call', rmId: k.rmId, loanId: k.loanId, text: `${k.direction} call · ${k.outcome}` }));
  const rmActivities = acts.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, 8);

  const linked = data.linked;
  const scoped = hasLoanFilters(f);
  const systemActivities = data.audits
    .filter((a) => {
      if (!inRange(a.timestamp, periodFrom, periodTo)) return false;
      if (a.timestamp > nowIso) return false;
      if (!scoped) return true;
      const loanId = a.entityType === 'Loan' && loanById.has(a.entityId) ? a.entityId : linked?.get(a.entityId);
      return !!loanId && flowIds.has(loanId);
    })
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
    .slice(0, 8);

  const provision = rows.reduce((s, r) => s + (r.outstanding * getProvisionRate(r.classification)) / 100, 0);
  return {
    asOf,
    window: { from: winFrom, to: winTo, months, explicit },
    kpi: {
      accounts: rows.length,
      outstanding,
      overdue: sum(rows, 'overdue'),
      totalClaim: sum(rows, 'totalClaim'),
      avgDpd: rows.length ? Math.round(rows.reduce((s, r) => s + r.dpd, 0) / rows.length) : 0,
      provision,
      recovery,
      recoveryCount: kpiRecs.length,
      npl: { count: nplRows.length, outstanding: sum(nplRows, 'outstanding') },
      sma: { count: smaRows.length, outstanding: sum(smaRows, 'outstanding') },
      nplRatio: outstanding ? (sum(nplRows, 'outstanding') / outstanding) * 100 : 0,
      writtenOff: { amount: wo.reduce((s, w) => s + w.proposedAmount, 0), count: wo.length },
      activeCases: cases.length,
    },
    monthly,
    trend,
    branchPerf,
    productDist,
    dpdBuckets,
    classDist,
    borrowerTypeDist,
    branchExposure,
    topOverdue,
    priority,
    upcomingPtps,
    hearings,
    rmActivities,
    systemActivities,
    rows,
  };
}

/** Map of record id → loan id for every record type that belongs to a loan (used to attribute audit entries). */
export function buildLinkedIndex(parts: { id: string; loanId: string }[][]): Map<string, string> {
  const m = new Map<string, string>();
  parts.forEach((a) => a.forEach((r) => m.set(r.id, r.loanId)));
  return m;
}
